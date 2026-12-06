import type { AiProtocol, AiProbeOutcome } from './ai-probe';
import { aiObjectValue as obj, aiPerformance } from './ai-check';
import { aiContentOutcome, aiTokenCount, aiUsage, type AiToolCall } from './ai-response';
import type { AiRequestOptions } from './ai-request';

export class AiStream {
  text = '';
  done = false;
  failed = false;
  firstMs: number | null = null;
  endMs = 0;
  inputTokens: number | null = null;
  outputTokens: number | null = null;
  private finished = false;
  private calls = new Map<string, { name: string; json: string; value?: unknown }>();
  constructor(readonly protocol: AiProtocol, readonly request: AiRequestOptions) {}
  event(event: string, data: string, ms: number): void {
    if (this.done || this.failed) return;
    if (data === '[DONE]') { this.done = this.protocol === 'openai' && this.finished; this.failed = !this.done; this.endMs = ms; return; }
    let v: Record<string, unknown> | undefined;
    try { v = obj(JSON.parse(data)); } catch { this.failed = true; return; }
    if (!v || v.error != null || event === 'error' || v.type === 'error') { this.failed = true; return; }
    const usage = aiUsage(v, this.protocol);
    this.inputTokens = usage.inputTokens ?? this.inputTokens;
    this.outputTokens = usage.outputTokens ?? this.outputTokens;
    const content = (text: unknown) => { if (typeof text === 'string' && text.length) { this.text += text; this.firstMs ??= ms; } };
    const call = (id: string, name: unknown, json: unknown, value?: unknown) => {
      const c = this.calls.get(id) ?? { name: '', json: '' };
      if (typeof name === 'string') c.name += name;
      if (typeof json === 'string') c.json += json;
      if (value !== undefined) c.value = value;
      this.calls.set(id, c);
      if (c.name || c.json) this.firstMs ??= ms;
    };
    const type = typeof v.type === 'string' ? v.type : event;
    if (this.protocol === 'openai') {
      const choice = Array.isArray(v.choices) ? obj(v.choices[0]) : undefined;
      const delta = obj(choice?.delta);
      content(delta?.content);
      if (Array.isArray(delta?.tool_calls)) for (const raw of delta.tool_calls) {
        const c = obj(raw), f = obj(c?.function);
        if (aiTokenCount(c?.index) === null) { this.failed = true; return; }
        call(String(c!.index), f?.name, f?.arguments);
      }
      if (choice?.finish_reason != null) this.finished = typeof choice.finish_reason === 'string' && ['stop', 'length', 'tool_calls'].includes(choice.finish_reason);
    } else if (this.protocol === 'openai_responses') {
      if (type === 'response.output_text.delta') content(v.delta);
      if (type === 'response.output_item.added' && obj(v.item)?.type === 'function_call' || type === 'response.function_call_arguments.delta') {
        if (aiTokenCount(v.output_index) === null) { this.failed = true; return; }
        if (type === 'response.output_item.added') call(String(v.output_index), obj(v.item)?.name, obj(v.item)?.arguments);
        else call(String(v.output_index), undefined, v.delta);
      }
      if (type === 'response.completed') {
        const response = obj(v.response), u = aiUsage(response, this.protocol);
        this.inputTokens = u.inputTokens ?? this.inputTokens; this.outputTokens = u.outputTokens ?? this.outputTokens;
        this.done = response?.status === 'completed'; this.failed = !this.done;
      }
      if (['response.failed', 'response.incomplete'].includes(type)) this.failed = true;
    } else if (this.protocol === 'anthropic') {
      if (type === 'message_start') { const u = aiUsage(v.message, this.protocol); this.inputTokens = u.inputTokens; this.outputTokens = u.outputTokens; }
      if (type === 'content_block_start') {
        const block = obj(v.content_block);
        if (block?.type === 'text') content(block.text);
        if (block?.type === 'tool_use') {
          if (aiTokenCount(v.index) === null) { this.failed = true; return; }
          call(String(v.index), block.name, '', block.input);
        }
      }
      if (type === 'content_block_delta') {
        const delta = obj(v.delta);
        if (delta?.type === 'text_delta') content(delta.text);
        if (delta?.type === 'input_json_delta') {
          if (aiTokenCount(v.index) === null) { this.failed = true; return; }
          call(String(v.index), undefined, delta.partial_json);
        }
      }
      if (type === 'message_delta') { const reason = obj(v.delta)?.stop_reason; this.finished = typeof reason === 'string' && ['end_turn', 'max_tokens', 'stop_sequence', 'tool_use'].includes(reason); }
      if (type === 'message_stop') { this.done = this.finished; this.failed = !this.done; }
    } else {
      const candidate = Array.isArray(v.candidates) ? obj(v.candidates[0]) : undefined;
      const parts = obj(candidate?.content)?.parts;
      if (Array.isArray(parts)) for (const [index, raw] of parts.entries()) {
        const part = obj(raw); if (part?.thought === true) continue;
        content(part?.text);
        const f = obj(part?.functionCall); if (f) call(String(this.calls.size) + ':' + index, f.name, '', f.args);
      }
      if (typeof candidate?.finishReason === 'string' && candidate.finishReason) { this.done = ['STOP', 'MAX_TOKENS'].includes(candidate.finishReason); this.failed = !this.done; }
    }
    if (this.done) this.endMs = ms;
  }
  result(): { outcome: AiProbeOutcome } & ReturnType<typeof aiPerformance> {
    const calls: AiToolCall[] = [...this.calls.values()].map(c => { let args = c.value; if (c.json) { try { args = JSON.parse(c.json); } catch { args = undefined; } } return { name: c.name, arguments: args }; });
    const valid = this.done && !this.failed && this.firstMs !== null && (this.request.checkType === 'tool_calling' ? calls.length > 0 : Boolean(this.text.trim()));
    return { ...aiPerformance({ checkType: this.request.checkType, stream: true, ttftMs: this.firstMs, inputTokens: this.inputTokens, outputTokens: this.outputTokens,
      tps: valid && this.outputTokens !== null && this.endMs > this.firstMs! ? this.outputTokens * 1000 / (this.endMs - this.firstMs!) : null }),
      outcome: valid ? aiContentOutcome(this.text, calls, this.request) : 'stream_interrupted' };
  }
}

export class AiSseDecoder {
  private line = '';
  private data: string[] = [];
  private event = '';
  private cr = false;
  constructor(private emit: (event: string, data: string) => void) {}
  push(text: string): void {
    for (const ch of text) {
      if (ch === '\n' && this.cr) { this.cr = false; continue; }
      this.cr = ch === '\r';
      if (ch !== '\r' && ch !== '\n') { this.line += ch; continue; }
      if (!this.line) { if (this.data.length) this.emit(this.event, this.data.join('\n')); this.event = ''; this.data = []; }
      else {
        const index = this.line.indexOf(':'), key = index < 0 ? this.line : this.line.slice(0, index);
        let value = index < 0 ? '' : this.line.slice(index + 1); if (value.startsWith(' ')) value = value.slice(1);
        if (key === 'data') this.data.push(value); if (key === 'event') this.event = value;
      }
      this.line = '';
    }
  }
}
