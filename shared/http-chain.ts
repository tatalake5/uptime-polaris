import { probeSourceOptionsError, type CheckNode, type MultiProbeOptions } from './monitor-consensus';
import { MONITOR_ALERT_FIELDS, type MonitorAlertOptions } from './monitor-alerts';
import { hasNonCanonicalHttpIPv4, isMonitorHostname } from './monitor-hostname';

export const HTTP_CHAIN_LIMITS = { steps: 5, responseBytes: 1048576, valueBytes: 16384, urlBytes: 8192, optionsBytes: 64000, redirects: 3 } as const;
export interface HttpChainExtract { name: string; source: 'json' | 'header'; path: string; secret?: boolean }
export interface HttpChainStep {
  name?: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  url: string;
  headers?: Record<string, string>;
  body?: string;
  expected_status?: number | string;
  keyword?: string;
  extract?: HttpChainExtract[];
}
export interface HttpChainOptions extends MonitorAlertOptions, MultiProbeOptions {
  steps: HttpChainStep[];
  stepTimeoutMs?: number;
  maxLatencyMs?: number;
  check_source?: CheckNode;
  notificationEnabled?: boolean;
  notificationChannelIds?: string[];
}
export interface HttpChainStepResult { index: number; name: string; ok: boolean; statusCode: number; latencyMs: number; message: string }

const variablePattern = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const headerPattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const forbiddenHeaders = /^(host|connection|content-length|transfer-encoding|upgrade|trailer|te|proxy-authorization|proxy-connection|expect)$/i;
const unsafeNames = new Set(['__proto__', 'prototype', 'constructor']);
const encoder = new TextEncoder();
const bytes = (value: string) => encoder.encode(value).length;
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): value is string => typeof value === 'string' && bytes(value) <= max;
const known = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key));
const variable = (value: unknown): value is string => typeof value === 'string' && variablePattern.test(value) && !/[\r\n]/.test(value) && !unsafeNames.has(value);

export function chainTemplateVariables(template: string): string[] | null {
  const names: string[] = [];
  const rest = template.replace(/\{\{([^{}]*)\}\}/g, (_, name: string) => { names.push(name); return ''; });
  return rest.includes('{{') || rest.includes('}}') || names.some(name => !variable(name)) ? null : names;
}

export function interpolateChainTemplate(template: string, values: ReadonlyMap<string, string>): string {
  const names = chainTemplateVariables(template);
  if (!names || names.some(name => !values.has(name))) throw new Error('undefined variable');
  return template.replace(/\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}/g, (_, name: string) => values.get(name)!);
}

export function chainUrl(value: string): URL | null {
  if (!value || bytes(value) > HTTP_CHAIN_LIMITS.urlBytes || /[^\x21-\x7e]|[\\{}#]/.test(value) || /%(?![\da-f]{2})/i.test(value) || !/^https?:\/\//.test(value)) return null;
  try {
    const url = new URL(value);
    const authority = value.slice(value.indexOf('//') + 2).split(/[/?]/)[0];
    if (authority.includes('@') || authority.endsWith(':') || url.username || url.password || hasNonCanonicalHttpIPv4(value) || !isMonitorHostname(url.hostname.replace(/^\[|\]$/g, '')) || url.port === '0') return null;
    const rawHost = authority.startsWith('[') ? authority.slice(0, authority.indexOf(']') + 1) : authority.split(':')[0];
    if (rawHost.includes('%') || !rawHost.startsWith('[') && rawHost.toLowerCase().replace(/\.$/, '') !== url.hostname.toLowerCase().replace(/\.$/, '')) return null;
    return url;
  } catch { return null; }
}

export function chainHeadersValid(headers: unknown): headers is Record<string, string> {
  if (!record(headers) || Object.keys(headers).length > 100) return false;
  const seen = new Set<string>();
  for (const [name, value] of Object.entries(headers)) {
    if (name.length > 128 || !headerPattern.test(name) || /[\r\n]/.test(name) || forbiddenHeaders.test(name) || seen.has(name.toLowerCase()) || !text(value, 16384) || /[^\x20-\x7e]/.test(value)) return false;
    seen.add(name.toLowerCase());
  }
  return true;
}

export function chainExpectedStatus(value: unknown = '200-299'): [number, number] | null {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 100 && value <= 599 ? [value, value] : null;
  if (typeof value !== 'string' || value.trim() !== value) return null;
  if (/^[1-5]xx$/.test(value)) return [Number(value[0]) * 100, Number(value[0]) * 100 + 99];
  const match = /^([1-5]\d{2})(?:-([1-5]\d{2}))?$/.exec(value);
  return match && Number(match[2] ?? match[1]) >= Number(match[1]) ? [Number(match[1]), Number(match[2] ?? match[1])] : null;
}

export function chainJsonPath(path: string): string[] | null {
  if (!path || path.length > 256 || /[\r\n]/.test(path)) return null;
  const parts = path.split('.');
  return parts.length <= 32 && parts.every(part => /^(?:[A-Za-z_][A-Za-z0-9_-]*|0|[1-9]\d*)$/.test(part) && !unsafeNames.has(part)) ? parts : null;
}

export function extractChainJson(root: unknown, path: string): string | null {
  const parts = chainJsonPath(path);
  if (!parts) return null;
  let value = root;
  for (const part of parts) {
    if (Array.isArray(value)) {
      if (!/^(0|[1-9]\d*)$/.test(part) || Number(part) >= value.length) return null;
      value = value[Number(part)];
    } else if (record(value) && Object.hasOwn(value, part)) value = value[part];
    else return null;
  }
  const result = typeof value === 'string' ? value : typeof value === 'boolean' ? String(value)
    : typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : null;
  return result !== null && bytes(result) <= HTTP_CHAIN_LIMITS.valueBytes ? result : null;
}

export function httpChainOptionsError(options: Record<string, unknown>, local: 'server' | 'worker'): string | null {
  const sourceError = probeSourceOptionsError('http_chain', options, local);
  if (sourceError) return sourceError === 'check_source_invalid' ? 'http_chain_source_unsupported' : sourceError;
  if (!known(options, ['steps', 'stepTimeoutMs', 'maxLatencyMs', 'check_source', 'check_sources', 'check_consensus', 'notificationEnabled', 'notificationChannelIds', ...MONITOR_ALERT_FIELDS])) return 'http_chain_options_invalid';
  if (options.stepTimeoutMs !== undefined && (!Number.isInteger(options.stepTimeoutMs) || Number(options.stepTimeoutMs) < 100 || Number(options.stepTimeoutMs) > 60000)) return 'http_chain_step_timeout_invalid';
  if (options.maxLatencyMs !== undefined && (typeof options.maxLatencyMs !== 'number' || !Number.isFinite(options.maxLatencyMs) || options.maxLatencyMs <= 0 || options.maxLatencyMs > 120000)) return 'http_chain_max_latency_invalid';
  if (!Array.isArray(options.steps) || options.steps.length < 2 || options.steps.length > 5) return 'http_chain_steps_invalid';
  const defined = new Set<string>();
  for (const step of options.steps) {
    if (!record(step) || !known(step, ['name', 'method', 'url', 'headers', 'body', 'expected_status', 'keyword', 'extract'])) return 'http_chain_step_invalid';
    if (step.name !== undefined && (!text(step.name, 80) || !step.name.length || step.name.trim() !== step.name || /[\x00-\x1f\x7f{}]/.test(step.name))) return 'http_chain_name_invalid';
    if (typeof step.method !== 'string' || !['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(step.method)) return 'http_chain_method_invalid';
    if (!text(step.url, HTTP_CHAIN_LIMITS.urlBytes) || !step.url) return 'http_chain_url_invalid';
    if (step.headers !== undefined && !chainHeadersValid(step.headers)) return 'http_chain_headers_invalid';
    if (step.body !== undefined && (!text(step.body, 16384) || step.method === 'GET' || step.method === 'HEAD')) return 'http_chain_body_invalid';
    if (!chainExpectedStatus(step.expected_status)) return 'http_chain_expected_status_invalid';
    if (step.keyword !== undefined && (!text(step.keyword, 4096) || /\{\{|\}\}/.test(step.keyword))) return 'http_chain_keyword_invalid';
    for (const template of [step.url, ...Object.values(step.headers ?? {}), ...(step.body === undefined ? [] : [step.body])] as string[]) {
      const names = chainTemplateVariables(template);
      if (!names) return 'http_chain_template_invalid';
      if (names.some(name => !defined.has(name))) return 'http_chain_variable_undefined';
    }
    const sample = step.url.replace(/^\{\{[A-Za-z_][A-Za-z0-9_]*\}\}/, 'https://example.com').replace(/\{\{[A-Za-z_][A-Za-z0-9_]*\}\}/g, 'polaris');
    if (!chainUrl(sample)) return 'http_chain_url_invalid';
    if (step.extract !== undefined && (!Array.isArray(step.extract) || step.extract.length > 20)) return 'http_chain_extract_invalid';
    for (const rule of (step.extract ?? []) as unknown[]) {
      if (!record(rule) || !known(rule, ['name', 'source', 'path', 'secret']) || typeof rule.source !== 'string' || !['json', 'header'].includes(rule.source) || rule.secret !== undefined && typeof rule.secret !== 'boolean') return 'http_chain_extract_invalid';
      if (!variable(rule.name)) return 'http_chain_variable_invalid';
      if (defined.has(rule.name)) return 'http_chain_variable_duplicate';
      if (typeof rule.path !== 'string' || (rule.source === 'json' ? !chainJsonPath(rule.path) : rule.path.length > 128 || /[\r\n]/.test(rule.path) || !headerPattern.test(rule.path))) return 'http_chain_extract_path_invalid';
      defined.add(rule.name);
    }
  }
  return null;
}

export function httpChainFieldsError(fields: Record<string, unknown>, firstUrl: string): string | null {
  if (fields.target !== undefined && fields.target !== firstUrl) return 'http_chain_target_invalid';
  if (['check_ssl', 'check_domain', 'check_dns'].some(key => fields[key] !== undefined && fields[key] !== false && fields[key] !== 0)) return 'http_chain_addons_unsupported';
  if (fields.method !== undefined && fields.method !== 'GET' || fields.expected_status !== undefined && fields.expected_status !== '200-299' || fields.keyword !== undefined && fields.keyword !== null) return 'http_chain_transport_invalid';
  return null;
}

export class ChainRedactor {
  private readonly values = new Set<string>();
  add(value: string): void {
    if (!value) return;
    this.values.add(value);
    this.values.add(encodeURIComponent(value));
    this.values.add(JSON.stringify(value).slice(1, -1));
  }
  headers(headers: Iterable<[string, string]>): void {
    for (const [name, value] of headers) {
      if (!/authorization|cookie|api[-_]?key|token|secret/i.test(name)) continue;
      this.add(value);
      if (/authorization/i.test(name)) this.add(value.trim().replace(/^\S+\s+/, ''));
      if (/cookie/i.test(name)) for (const part of value.split(/[;,]/)) {
        const i = part.indexOf('=');
        if (i >= 0) { const cookie = part.slice(i + 1).trim(); this.add(cookie); this.add(cookie.replace(/^"|"$/g, '')); }
      }
    }
  }
  redact(value: string): string {
    const escaped = [...this.values].filter(secret => value.includes(secret)).sort((a, b) => b.length - a.length).map(secret => secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return escaped.length ? value.replace(new RegExp(escaped.join('|'), 'g'), '[REDACTED]') : value;
  }
}
