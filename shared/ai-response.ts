import { aiResponseText, classifyAiResponse, type AiProtocol, type AiProbeOutcome } from './ai-probe';
import { aiObjectValue as obj, matchesAiSchema } from './ai-check';
import type { AiRequestOptions } from './ai-request';

export const aiTokenCount = (v: unknown): number | null => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
export function aiUsage(body: unknown, protocol: AiProtocol): { inputTokens: number | null; outputTokens: number | null } {
  const root = obj(body), usage = obj(root?.[protocol === 'gemini' ? 'usageMetadata' : 'usage']);
  return { inputTokens: aiTokenCount(usage?.[protocol === 'gemini' ? 'promptTokenCount' : protocol === 'openai' ? 'prompt_tokens' : 'input_tokens']),
    outputTokens: aiTokenCount(usage?.[protocol === 'gemini' ? 'candidatesTokenCount' : protocol === 'openai' ? 'completion_tokens' : 'output_tokens']) };
}
export interface AiToolCall { name: string; arguments: unknown }
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const name = (v: unknown): string => typeof v === 'string' ? v : '';
export function aiToolCalls(body: unknown, protocol: AiProtocol): AiToolCall[] {
  const root = obj(body);
  if (protocol === 'anthropic') return list(root?.content).filter(v => obj(v)?.type === 'tool_use').map(v => ({ name: name(obj(v)?.name), arguments: obj(v)?.input }));
  if (protocol === 'gemini') return list(root?.candidates).flatMap(v => list(obj(obj(v)?.content)?.parts)).filter(v => obj(obj(v)?.functionCall)).map(v => ({ name: name(obj(obj(v)?.functionCall)?.name), arguments: obj(obj(v)?.functionCall)?.args }));
  const calls = protocol === 'openai_responses' ? list(root?.output).filter(v => obj(v)?.type === 'function_call') : list(obj(obj(list(root?.choices)[0])?.message)?.tool_calls).map(v => obj(v)?.type === 'function' ? obj(v)?.function : null);
  return calls.map(v => {
    const call = obj(v); let args: unknown;
    try { args = typeof call?.arguments === 'string' ? JSON.parse(call.arguments) : undefined; } catch {}
    return { name: typeof call?.name === 'string' ? call.name : '', arguments: args };
  });
}
export function aiContentOutcome(text: string, calls: AiToolCall[], request: AiRequestOptions): AiProbeOutcome {
  if (request.checkType === 'tool_calling') return calls.length && calls.every(call => call.name === request.tool!.name && matchesAiSchema(call.arguments, request.tool!.parameters)) ? 'ok' : 'invalid_tool_call';
  if (request.checkType === 'json_schema') {
    try { if (!matchesAiSchema(JSON.parse(text), request.jsonSchema!)) return 'schema_mismatch'; } catch { return 'schema_mismatch'; }
  } else if (!text.trim()) return 'invalid_response';
  return request.expectedText && !text.includes(request.expectedText) ? 'response_mismatch' : 'ok';
}
export function aiCheckResponse(status: number, body: unknown, protocol: AiProtocol, request: AiRequestOptions): AiProbeOutcome {
  if (status < 200 || status >= 300) return classifyAiResponse(status, body, protocol);
  if (!obj(body) || obj(body)?.error != null) return 'invalid_response';
  if (request.checkType === 'embeddings') {
    const vector = protocol === 'gemini' ? obj(obj(body)?.embedding)?.values : obj(list(obj(body)?.data)[0])?.embedding;
    return Array.isArray(vector) && vector.length > 0 && vector.every(v => typeof v === 'number' && Number.isFinite(v)) &&
      (request.embeddings?.dimensions === undefined || vector.length === request.embeddings.dimensions) ? 'ok' : 'invalid_embedding';
  }
  if ((!request.checkType || request.checkType === 'chat') && classifyAiResponse(status, body, protocol) !== 'ok') return 'invalid_response';
  return aiContentOutcome(aiResponseText(body, protocol), aiToolCalls(body, protocol), request);
}
