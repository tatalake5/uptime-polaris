import { aiCheckError, validAiSchema, type AiCheckType, type AiJsonSchema } from '../../../../shared/ai-check';
import { validAiPrice } from '../../../../shared/ai-cost';
import type { AiProtocol } from '../../../../shared/ai-probe';
import { parseAiBody, type AiRequestOptions } from '../../../../shared/ai-request';

export const EXAMPLE_TOOL_NAME = 'get_weather';
export const EXAMPLE_TOOL_DESCRIPTION = 'Get current weather for a city';

export const EXAMPLE_TOOL_PARAMETERS: AiJsonSchema = {
  type: 'object',
  properties: {
    city: { type: 'string', description: 'City name' },
    unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
  },
  required: ['city'],
  additionalProperties: false,
};

export const EXAMPLE_JSON_SCHEMA: AiJsonSchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['ok'] },
    summary: { type: 'string' },
  },
  required: ['status'],
  additionalProperties: false,
};

export function supportsEmbeddings(protocol: AiProtocol): boolean {
  return protocol === 'openai' || protocol === 'gemini';
}

export function parseAiSchemaJson(text: string): AiJsonSchema | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return validAiSchema(parsed) && parsed.type === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function parsePriceInput(raw: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  const parsed = Number(trimmed);
  if (!validAiPrice(parsed)) return { ok: false };
  return { ok: true, value: parsed };
}

export interface AiModelRequestDraft {
  checkType: AiCheckType;
  stream: boolean;
  prompt: string;
  maxOutputTokens: string;
  expectedText: string;
  customBody: string;
  dimensions: string;
  toolName: string;
  toolDescription: string;
  toolParameters: string;
  jsonSchema: string;
}

export function buildAiModelRequest(
  draft: AiModelRequestDraft,
  protocol: AiProtocol,
): { ok: true; request: AiRequestOptions } | { ok: false; errorKey: string } {
  const maxOutputTokens = Number(draft.maxOutputTokens);
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 4096) {
    return { ok: false, errorKey: 'errors.invalid_ai_request' };
  }

  let request: AiRequestOptions;

  if (draft.checkType === 'embeddings') {
    if (!supportsEmbeddings(protocol)) {
      return { ok: false, errorKey: 'errors.unsupported_ai_check' };
    }
    const dimText = draft.dimensions.trim();
    let embeddings: { dimensions?: number } | undefined;
    if (dimText) {
      const dims = Number(dimText);
      if (!Number.isInteger(dims) || dims < 1 || dims > 65536) {
        return { ok: false, errorKey: 'errors.invalid_ai_embeddings' };
      }
      embeddings = { dimensions: dims };
    }
    request = {
      prompt: draft.prompt,
      maxOutputTokens,
      expectedText: '',
      checkType: 'embeddings',
      ...(embeddings ? { embeddings } : {}),
    };
  } else if (draft.checkType === 'tool_calling') {
    const name = draft.toolName.trim();
    const description = draft.toolDescription.trim();
    const parameters = parseAiSchemaJson(draft.toolParameters);
    if (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(name) || !parameters) {
      return { ok: false, errorKey: 'errors.invalid_ai_tool' };
    }
    request = {
      prompt: draft.prompt,
      maxOutputTokens,
      expectedText: '',
      checkType: 'tool_calling',
      ...(draft.stream ? { stream: true } : {}),
      tool: {
        name,
        ...(description ? { description } : {}),
        parameters,
      },
    };
  } else if (draft.checkType === 'json_schema') {
    const jsonSchema = parseAiSchemaJson(draft.jsonSchema);
    if (!jsonSchema) {
      return { ok: false, errorKey: 'errors.invalid_ai_json_schema' };
    }
    request = {
      prompt: draft.prompt,
      maxOutputTokens,
      expectedText: draft.expectedText,
      checkType: 'json_schema',
      ...(draft.stream ? { stream: true } : {}),
      jsonSchema,
    };
  } else {
    let body: Record<string, unknown> | null = null;
    try {
      body = parseAiBody(JSON.parse(draft.customBody));
    } catch {
      body = null;
    }
    if (!body) {
      return { ok: false, errorKey: 'invalidJsonObject' };
    }
    request = {
      prompt: draft.prompt,
      maxOutputTokens,
      expectedText: draft.expectedText,
      ...(draft.stream ? { stream: true } : {}),
      ...(Object.keys(body).length ? { body } : {}),
    };
  }

  const checkErr = aiCheckError(request as unknown as Record<string, unknown>, protocol);
  if (checkErr) {
    return { ok: false, errorKey: `errors.${checkErr}` };
  }
  return { ok: true, request };
}

export function formatMonthlyCostUsd(amount: number | null | undefined): string | null {
  if (amount == null || !Number.isFinite(amount) || amount < 0) return null;
  if (amount === 0) return '$0.00';
  if (amount < 0.0001) return '<$0.0001';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  if (amount < 100) return `$${amount.toFixed(2)}`;
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}
