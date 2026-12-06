import { DEFAULT_AI_REQUEST, mergeAiBody } from '../../../../../shared/ai-request';
import type { AiProbeConfig } from './probe';

export function modelRequest(config: AiProbeConfig): { path: string; body: Record<string, unknown>; sse?: boolean } {
  const options = config.request ?? DEFAULT_AI_REQUEST;
  const { prompt, maxOutputTokens, stream = false, checkType = 'chat' } = options;
  if (checkType === 'embeddings') {
    const dimensions = options.embeddings?.dimensions;
    return config.protocol === 'gemini'
      ? { path: `models/${encodeURIComponent(config.model)}:embedContent`, body: { model: `models/${config.model}`, content: { parts: [{ text: prompt }] }, ...(dimensions === undefined ? {} : { outputDimensionality: dimensions }) } }
      : { path: 'embeddings', body: { model: config.model, input: prompt, encoding_format: 'float', ...(dimensions === undefined ? {} : { dimensions }) } };
  }
  const messages = [{ role: 'user', content: prompt }];
  let path: string, defaults: Record<string, unknown>, controlled: Record<string, unknown>;
  switch (config.protocol) {
    case 'openai_responses': path = 'responses'; defaults = { input: prompt }; controlled = { model: config.model, max_output_tokens: maxOutputTokens, stream, store: false }; break;
    case 'anthropic': path = 'messages'; defaults = { messages }; controlled = { model: config.model, max_tokens: maxOutputTokens, stream }; break;
    case 'gemini': path = `models/${encodeURIComponent(config.model)}:${stream ? 'streamGenerateContent' : 'generateContent'}`; defaults = { contents: [{ role: 'user', parts: [{ text: prompt }] }] }; controlled = { generationConfig: { maxOutputTokens } }; break;
    default: path = 'chat/completions'; defaults = { messages }; controlled = { model: config.model, max_tokens: maxOutputTokens, stream, ...(stream ? { stream_options: { include_usage: true } } : {}) };
  }
  const payload = mergeAiBody(mergeAiBody(defaults, options.body ?? {}), controlled);
  if (config.protocol === 'openai' && Object.hasOwn(options.body ?? {}, 'max_completion_tokens')) { delete payload.max_tokens; payload.max_completion_tokens = maxOutputTokens; }
  if (checkType === 'tool_calling') {
    const tool = options.tool!, base = { name: tool.name, ...(tool.description ? { description: tool.description } : {}) };
    switch (config.protocol) {
      case 'openai': payload.tools = [{ type: 'function', function: { ...base, parameters: tool.parameters, strict: false } }]; payload.tool_choice = { type: 'function', function: { name: tool.name } }; break;
      case 'openai_responses': payload.tools = [{ type: 'function', ...base, parameters: tool.parameters, strict: false }]; payload.tool_choice = { type: 'function', name: tool.name }; break;
      case 'anthropic': payload.tools = [{ ...base, input_schema: tool.parameters }]; payload.tool_choice = { type: 'tool', name: tool.name }; break;
      case 'gemini': payload.tools = [{ functionDeclarations: [{ ...base, parametersJsonSchema: tool.parameters }] }]; payload.toolConfig = { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [tool.name] } }; break;
    }
  }
  if (checkType === 'json_schema') {
    const format = { type: 'json_schema', name: 'polaris_check', schema: options.jsonSchema, strict: false };
    switch (config.protocol) {
      case 'openai': payload.response_format = { type: 'json_schema', json_schema: { name: format.name, schema: format.schema, strict: false } }; break;
      case 'openai_responses': payload.text = { format }; break;
      case 'anthropic': payload.output_config = { format: { type: 'json_schema', schema: options.jsonSchema } }; break;
      case 'gemini': payload.generationConfig = { ...payload.generationConfig as object, responseMimeType: 'application/json', responseJsonSchema: options.jsonSchema }; break;
    }
  }
  return { path, body: payload, sse: config.protocol === 'gemini' && stream };
}
