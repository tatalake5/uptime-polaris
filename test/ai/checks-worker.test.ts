import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aiCheckError, matchesAiSchema, validAiSchema } from '../../shared/ai-check';
import { aiCheckResponse } from '../../shared/ai-response';
import { AiSseDecoder, AiStream } from '../../shared/ai-stream';
import { estimateAiMonthlyCost, validAiPrice } from '../../shared/ai-cost';
import { DEFAULT_AI_REQUEST, sameAiRequest } from '../../shared/ai-request';
import { parseAiModelPage } from '../../shared/ai-model-list';
import { probeAiModel } from '../../backends/worker/src/lib/ai/probe';
import { modelRequest } from '../../backends/worker/src/lib/ai/request';

const fixture = JSON.parse(readFileSync('test/ai/fixtures/checks.json', 'utf8'));
for (const row of fixture.validation) assert.equal(aiCheckError(row.request, row.protocol), row.error, row.name);
for (const row of fixture.responses) assert.equal(aiCheckResponse(200, row.body, row.protocol, row.request), row.outcome, row.name);
for (const row of fixture.streams) {
  const stream = new AiStream(row.protocol, row.request);
  for (const event of row.events) stream.event(event.event, typeof event.data === 'string' ? event.data : JSON.stringify(event.data), event.ms);
  const result = stream.result(); assert.equal(result.outcome, row.outcome, row.name);
  for (const key of ['ttftMs','tps','inputTokens','outputTokens'] as const) if (row[key] !== undefined) assert.equal(result[key], row[key], `${row.name}: ${key}`);
}
for (const row of fixture.costs) {
  const result = estimateAiMonthlyCost(row.model, row.recent);
  for (const [key, value] of Object.entries(row.expected)) {
    const actual = result[key as keyof typeof result];
    if (typeof value === 'number') assert.ok(Math.abs(Number(actual) - value) < 1e-10, `${row.name}: ${key}`); else assert.equal(actual, value, row.name);
  }
}
for (const value of [-1, 1000001, Infinity, NaN, '1', true, {}]) assert.equal(validAiPrice(value), false);
for (const value of [null, 0, 0.5, 1000000]) assert.equal(validAiPrice(value), true);
assert.equal(validAiSchema({ ...fixture.schema, $ref: '#/defs/x' }), false);
assert.equal(matchesAiSchema({ ok: true, count: 2, labels: [1] }, fixture.schema), false);
assert.equal(sameAiRequest(DEFAULT_AI_REQUEST, { expectedText: '', maxOutputTokens: 64, prompt: 'Reply OK.' }), true);
assert.equal(validAiSchema({ type: ['object'], properties: {} }), false);
assert.equal(parseAiModelPage('gemini', { models: [{ name: 'models/embedding', supportedGenerationMethods: ['embedContent'] }] })?.models[0].id, 'embedding');

const original = globalThis.fetch, originalNow = Date.now;
const config = { protocol: 'openai' as const, baseUrl: 'https://provider.example/v1', apiKey: 'fixture-check-key', model: 'model', timeoutMs: 1000 };
try {
  for (const row of fixture.streams) {
    let ms = 0, cancelled = false;
    Date.now = () => ms;
    const encoded = row.events.flatMap((event: any) => {
      const data = typeof event.data === 'string' ? event.data : JSON.stringify(event.data);
      const bytes = new TextEncoder().encode(`: heartbeat\r\nevent: ${event.event}\r\ndata: ${data}\r\n\r\n`);
      return Array.from(bytes, byte => ({ ms: event.ms, bytes: Uint8Array.of(byte) }));
    });
    globalThis.fetch = async (url, init) => {
      const request = JSON.parse(String(init?.body));
      assert.equal(row.protocol === 'gemini' ? new URL(String(url)).searchParams.get('alt') : request.stream, row.protocol === 'gemini' ? 'sse' : true);
      if (row.protocol === 'openai') assert.equal(request.stream_options.include_usage, true);
      return new Response(new ReadableStream({ pull(controller) { const chunk = encoded.shift(); if (chunk) { ms = chunk.ms; controller.enqueue(chunk.bytes); } else controller.close(); }, cancel() { cancelled = true; } }), { headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
    };
    const result = await probeAiModel({ ...config, protocol: row.protocol, request: row.request });
    assert.equal(result.outcome, row.outcome, row.name);
    if (row.ttftMs !== undefined) { assert.equal(result.ttftMs, row.ttftMs, row.name); assert.equal(result.tps, row.tps, row.name); assert.equal(result.latencyMs, row.events.at(-1).ms); }
    assert.doesNotMatch(JSON.stringify(result), /fixture-check-key|private-upstream|report_status/);
    if (row.outcome === 'ok') assert.equal(cancelled, true);
  }
  Date.now = originalNow;
  for (const row of fixture.responses) {
    globalThis.fetch = async () => Response.json(row.body);
    const result = await probeAiModel({ ...config, protocol: row.protocol, request: row.request });
    assert.equal(result.outcome, row.outcome, row.name); assert.equal(result.inputTokens, 12);
    assert.equal(result.outputTokens, row.request.checkType === 'embeddings' ? 0 : 8);
    assert.equal(result.ttftMs, null); assert.equal(result.tps, null);
    const built = modelRequest({ ...config, protocol: row.protocol, request: row.request });
    if (row.request.checkType === 'embeddings') assert.equal(built.path, row.protocol === 'gemini' ? 'models/model:embedContent' : 'embeddings');
    if (row.request.checkType === 'tool_calling') assert.ok(built.body.tools);
    if (row.request.checkType === 'json_schema') assert.ok(built.body.response_format || built.body.text || built.body.output_config || (built.body.generationConfig as any)?.responseJsonSchema);
  }
  globalThis.fetch = async () => { throw new Error('invalid config must not fetch'); };
  for (const row of fixture.validation) assert.equal((await probeAiModel({ ...config, protocol: row.protocol, request: row.request })).outcome, 'invalid_config', row.name);
  const streamRequest = { ...DEFAULT_AI_REQUEST, stream: true };
  for (const body of ['', 'data: [DONE]\n\n', 'data: {broken}\n\n', 'data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: ' + 'x'.repeat(2*1024*1024)]) {
    globalThis.fetch = async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
    assert.equal((await probeAiModel({ ...config, request: streamRequest })).outcome, 'stream_interrupted');
  }
  globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { c.error(new Error('connection reset')); } }), { headers: { 'content-type': 'text/event-stream' } });
  assert.equal((await probeAiModel({ ...config, request: streamRequest })).outcome, 'stream_interrupted');
  globalThis.fetch = async (_url, init) => new Response(new ReadableStream({ start(c) {
    c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"OK"}}]}\n\n'));
    init!.signal!.addEventListener('abort', () => c.error(new DOMException('deadline', 'TimeoutError')), { once: true });
  } }), { headers: { 'content-type': 'text/event-stream' } });
  const keepAlive = setTimeout(() => {}, 1000);
  try { const timed = await probeAiModel({ ...config, timeoutMs: 15, request: streamRequest }); assert.equal(timed.outcome, 'stream_interrupted'); assert.ok(timed.ttftMs !== null); assert.equal(timed.tps, null); }
  finally { clearTimeout(keepAlive); }
  globalThis.fetch = async () => Response.json({ error: 'private' }, { status: 401 });
  assert.equal((await probeAiModel({ ...config, request: streamRequest })).outcome, 'authentication_failed');
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: 'OK' } }] });
  assert.equal((await probeAiModel({ ...config, request: streamRequest })).outcome, 'stream_interrupted');
  const emitted: unknown[] = [], decoder = new AiSseDecoder((event, data) => emitted.push({event,data}));
  for (const ch of ': comment\revent: delta\rdata: first\rdata: second\r\rdata: unfinished') decoder.push(ch);
  assert.deepEqual(emitted, [{ event: 'delta', data: 'first\nsecond' }]);
} finally { globalThis.fetch = original; Date.now = originalNow; }
console.log(`PASS AI checks: ${fixture.responses.length} responses, ${fixture.streams.length} streams, ${fixture.validation.length} validation cases and costs`);
