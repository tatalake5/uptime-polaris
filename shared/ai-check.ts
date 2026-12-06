import type { AiProtocol } from './ai-probe';

export const AI_CHECK_TYPES = ['chat', 'embeddings', 'tool_calling', 'json_schema'] as const;
export type AiCheckType = typeof AI_CHECK_TYPES[number];
export type AiCheckError = 'invalid_ai_check_type' | 'invalid_ai_stream' | 'invalid_ai_embeddings' | 'invalid_ai_tool' | 'invalid_ai_json_schema' | 'unsupported_ai_check' | 'invalid_ai_check_combination';
export interface AiJsonSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
  properties?: Record<string, AiJsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: AiJsonSchema;
  enum?: (string | number | boolean | null)[];
  title?: string;
  description?: string;
}
export interface AiCheckOptions {
  checkType?: AiCheckType;
  stream?: boolean;
  embeddings?: { dimensions?: number };
  tool?: { name: string; description?: string; parameters: AiJsonSchema };
  jsonSchema?: AiJsonSchema;
}
export interface AiPerformance {
  ttftMs?: number | null;
  tps?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  checkType?: AiCheckType;
  stream?: boolean;
}
export const aiObjectValue = (v: unknown): Record<string, unknown> | undefined => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const keysOnly = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every(key => keys.includes(key));

export function validAiSchema(value: unknown, depth = 0): value is AiJsonSchema {
  const s = aiObjectValue(value);
  if (!s || depth > 8 || depth === 0 && new TextEncoder().encode(JSON.stringify(s)).byteLength > 16384 || !keysOnly(s, ['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'title', 'description']) ||
      typeof s.type !== 'string' || !['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'].includes(s.type)) return false;
  for (const key of ['title', 'description']) if (s[key] !== undefined && (typeof s[key] !== 'string' || [...s[key] as string].length > 1000)) return false;
  if (s.type === 'object') {
    const props = aiObjectValue(s.properties);
    if (!props || Object.keys(props).length > 64 || !Object.entries(props).every(([key, child]) => key.length > 0 && [...key].length <= 100 && validAiSchema(child, depth + 1))) return false;
    if (s.required !== undefined && (!Array.isArray(s.required) || new Set(s.required).size !== s.required.length || !s.required.every(key => typeof key === 'string' && Object.hasOwn(props, key)))) return false;
    if (s.additionalProperties !== undefined && typeof s.additionalProperties !== 'boolean') return false;
  } else if (['properties', 'required', 'additionalProperties'].some(key => Object.hasOwn(s, key))) return false;
  if (s.type === 'array' ? !validAiSchema(s.items, depth + 1) : Object.hasOwn(s, 'items')) return false;
  if (s.enum !== undefined && (!Array.isArray(s.enum) || !s.enum.length || s.enum.length > 64 || s.enum.some(v => !['string', 'number', 'boolean'].includes(typeof v) && v !== null || !matchesAiSchema(v, { type: s.type } as AiJsonSchema)))) return false;
  return true;
}

export function matchesAiSchema(value: unknown, schema: AiJsonSchema): boolean {
  if (schema.enum && !schema.enum.some(item => item === value)) return false;
  switch (schema.type) {
    case 'object': {
      const obj = aiObjectValue(value);
      if (!obj || (schema.required ?? []).some(key => !Object.hasOwn(obj, key))) return false;
      return Object.entries(obj).every(([key, child]) => Object.hasOwn(schema.properties ?? {}, key)
        ? matchesAiSchema(child, schema.properties![key]) : schema.additionalProperties !== false);
    }
    case 'array': return Array.isArray(value) && value.every(item => schema.items && matchesAiSchema(item, schema.items));
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'integer': return typeof value === 'number' && Number.isSafeInteger(value);
    case 'null': return value === null;
    default: return typeof value === schema.type;
  }
}

export function aiCheckError(value: Record<string, unknown>, protocol?: AiProtocol): AiCheckError | null {
  const type = value.checkType ?? 'chat';
  if (value.checkType === null || !AI_CHECK_TYPES.includes(type as AiCheckType)) return 'invalid_ai_check_type';
  if (value.stream !== undefined && typeof value.stream !== 'boolean') return 'invalid_ai_stream';
  if (value.embeddings !== undefined) {
    const e = aiObjectValue(value.embeddings);
    if (!e || !keysOnly(e, ['dimensions']) || e.dimensions !== undefined && (!Number.isInteger(e.dimensions) || Number(e.dimensions) < 1 || Number(e.dimensions) > 65536)) return 'invalid_ai_embeddings';
  }
  if (value.tool !== undefined) {
    const t = aiObjectValue(value.tool);
    if (!t || !keysOnly(t, ['name', 'description', 'parameters']) || typeof t.name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(t.name) ||
        t.description !== undefined && (typeof t.description !== 'string' || [...t.description].length > 1000) || !validAiSchema(t.parameters) || t.parameters.type !== 'object') return 'invalid_ai_tool';
  }
  if (value.jsonSchema !== undefined && (!validAiSchema(value.jsonSchema) || value.jsonSchema.type !== 'object')) return 'invalid_ai_json_schema';
  if (type === 'tool_calling' && value.tool === undefined) return 'invalid_ai_tool';
  if (type === 'json_schema' && value.jsonSchema === undefined) return 'invalid_ai_json_schema';
  const expected = typeof value.expectedText === 'string' && value.expectedText.length > 0;
  if (type !== 'embeddings' && value.embeddings !== undefined || type !== 'tool_calling' && value.tool !== undefined || type !== 'json_schema' && value.jsonSchema !== undefined ||
      type === 'embeddings' && (value.stream === true || expected) || type === 'tool_calling' && expected) return 'invalid_ai_check_combination';
  if (type === 'embeddings' && protocol && !['openai', 'gemini'].includes(protocol)) return 'unsupported_ai_check';
  if (type !== 'chat' && Object.keys(aiObjectValue(value.body) ?? {}).length) return 'invalid_ai_check_combination';
  return null;
}

export function aiPerformance(value: AiPerformance): Required<AiPerformance> {
  return { ttftMs: value.ttftMs ?? null, tps: value.tps ?? null, inputTokens: value.inputTokens ?? null, outputTokens: value.outputTokens ?? null,
    checkType: value.checkType ?? 'chat', stream: value.stream ?? false };
}
