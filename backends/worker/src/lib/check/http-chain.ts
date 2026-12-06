import { ChainRedactor, HTTP_CHAIN_LIMITS, chainExpectedStatus, chainHeadersValid, chainUrl, extractChainJson, httpChainOptionsError, interpolateChainTemplate, type HttpChainOptions, type HttpChainStepResult } from '../../../../../shared/http-chain';
import { DOWN, UP, WARN, parseOptions, type Monitor } from '../../types';
import { budgetedFetch, ExternalBudgetExceeded, ExternalRequestBudget } from '../http/request-budget';
import { publicSubscriptionAddress } from '../subscriptions/egress';
import { readSubscriptionJson } from '../../../../../shared/subscription-fetch';
import type { CheckResult } from './types';

class ChainFailure extends Error {}

export async function validateChainDestination(url: URL, signal: AbortSignal, budget: ExternalRequestBudget): Promise<void> {
  if (!chainUrl(url.href)) throw new ChainFailure('destination blocked');
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (/^[\d.]+$/.test(host) || host.includes(':')) {
    if (!publicSubscriptionAddress(host)) throw new ChainFailure('destination blocked');
    return;
  }
  if (!host.includes('.') || /(^|\.)(localhost|local|internal|home|arpa|invalid|test|example)$/.test(host)) throw new ChainFailure('destination blocked');
  let addresses = 0;
  for (const type of ['A', 'AAAA']) {
    signal.throwIfAborted();
    budget.reserve();
    const resolver = new URL('https://cloudflare-dns.com/dns-query');
    resolver.searchParams.set('name', host);
    resolver.searchParams.set('type', type);
    const response = await fetch(resolver, { headers: { accept: 'application/dns-json' }, redirect: 'manual', signal });
    if (!response.ok) { await response.body?.cancel(); throw new ChainFailure('destination unavailable'); }
    const value = (await readSubscriptionJson(response, 65536)).value as { Status?: number; Answer?: { type: number; data: string }[] };
    if (!value || value.Status !== 0 || value.Answer !== undefined && !Array.isArray(value.Answer)) throw new ChainFailure('destination unavailable');
    for (const answer of value.Answer ?? []) if (answer && [1, 28].includes(answer.type)) {
      if (typeof answer.data !== 'string' || !publicSubscriptionAddress(answer.data)) throw new ChainFailure('destination blocked');
      addresses++;
    }
  }
  if (!addresses) throw new ChainFailure('destination unavailable');
}

async function readChainBody(response: Response, signal: AbortSignal): Promise<string> {
  if (!response.body) return '';
  if (Number(response.headers.get('content-length')) > HTTP_CHAIN_LIMITS.responseBytes) {
    await response.body.cancel();
    throw new ChainFailure('response body too large');
  }
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder();
  let size = 0, result = '';
  try {
    for (;;) {
      signal.throwIfAborted();
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > HTTP_CHAIN_LIMITS.responseBytes) throw new ChainFailure('response body too large');
      result += decoder.decode(next.value, { stream: true });
    }
    signal.throwIfAborted();
    return result + decoder.decode();
  } finally { signal.removeEventListener('abort', cancel); await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export async function checkHttpChain(monitor: Monitor, budget = new ExternalRequestBudget()): Promise<CheckResult> {
  const options = parseOptions<HttpChainOptions>(monitor.options_json);
  const steps: HttpChainStepResult[] = [];
  const result: CheckResult = { status: UP, latencyMs: 0, statusCode: 0, message: '', steps };
  if (httpChainOptionsError(options as unknown as Record<string, unknown>, 'worker')) return { ...result, status: DOWN, message: 'invalid HTTP chain configuration' };
  const values = new Map<string, string>();
  const redactor = new ChainRedactor();
  for (const step of options.steps) redactor.headers(Object.entries(step.headers ?? {}));
  const deadline = Date.now() + monitor.timeout_ms;
  for (const [index, step] of options.steps.entries()) {
    const started = Date.now();
    const summary: HttpChainStepResult = { index: index + 1, name: step.name ?? '', ok: false, statusCode: 0, latencyMs: 0, message: '' };
    const controller = new AbortController();
    const timeout = Math.min(options.stepTimeoutMs ?? 10000, deadline - started);
    const timer = setTimeout(() => controller.abort(), Math.max(1, timeout));
    let abortListener: () => void = () => {};
    const aborted = new Promise<never>((_, reject) => {
      abortListener = () => reject(new ChainFailure('request timed out'));
      controller.signal.addEventListener('abort', abortListener, { once: true });
    });
    try {
      if (timeout <= 0) throw new ChainFailure('request timed out');
      await Promise.race([aborted, (async () => {
        const target = interpolateChainTemplate(step.url, values);
        const url = chainUrl(target);
        if (!url) throw new ChainFailure('destination blocked');
        const headers = Object.fromEntries(Object.entries(step.headers ?? {}).map(([name, value]) => [name, interpolateChainTemplate(value, values)]));
        redactor.headers(Object.entries(headers));
        if (!chainHeadersValid(headers)) throw new ChainFailure('invalid request headers');
        const body = step.body === undefined ? undefined : interpolateChainTemplate(step.body, values);
        if (body !== undefined && new TextEncoder().encode(body).length > 16384) throw new ChainFailure('request body too large');
        const response = await budgetedFetch(url, { method: step.method, headers, body: body || undefined, signal: controller.signal }, budget, {
          validateUrl: async next => { controller.signal.throwIfAborted(); await validateChainDestination(next, controller.signal, budget); controller.signal.throwIfAborted(); },
          response: response => redactor.headers(response.headers),
        });
        try {
          controller.signal.throwIfAborted();
          summary.statusCode = response.status;
          const [low, high] = chainExpectedStatus(step.expected_status)!;
          if (response.status < low || response.status > high) throw new ChainFailure(`unexpected HTTP status ${response.status}`);
          const content = await readChainBody(response, controller.signal);
          if (step.keyword && !content.includes(step.keyword)) throw new ChainFailure('response keyword missing');
          let parsed: unknown;
          if (step.extract?.some(rule => rule.source === 'json')) {
            try { parsed = JSON.parse(content); } catch { throw new ChainFailure('response is not JSON'); }
          }
          for (const rule of step.extract ?? []) {
            const value = rule.source === 'json' ? extractChainJson(parsed, rule.path) : response.headers.get(rule.path);
            if (value === null || new TextEncoder().encode(value).length > HTTP_CHAIN_LIMITS.valueBytes) throw new ChainFailure('variable extraction failed');
            redactor.add(value);
            values.set(rule.name, value);
          }
          controller.signal.throwIfAborted();
        } finally { await response.body?.cancel().catch(() => {}); }
      })()]);
      summary.ok = true;
    } catch (error) {
      if (error instanceof ExternalBudgetExceeded) throw error;
      summary.message = controller.signal.aborted ? 'request timed out' : error instanceof ChainFailure ? error.message : 'request failed';
      result.status = DOWN;
      result.message = `step ${index + 1}: ${summary.message}`;
    } finally {
      controller.abort();
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', abortListener);
      summary.latencyMs = Date.now() - started;
      result.latencyMs += summary.latencyMs;
      result.statusCode = summary.statusCode;
      steps.push(summary);
    }
    if (!summary.ok) break;
  }
  if (result.status === UP && options.maxLatencyMs !== undefined && result.latencyMs > options.maxLatencyMs) {
    result.status = WARN;
    result.message = 'response exceeded latency threshold';
  }
  result.message = redactor.redact(result.message);
  for (const step of steps) { step.name = redactor.redact(step.name); step.message = redactor.redact(step.message); }
  return result;
}
