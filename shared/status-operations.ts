export const INCIDENT_STATUSES = ['investigating', 'identified', 'monitoring', 'resolved'] as const;
export const INCIDENT_IMPACTS = ['none', 'minor', 'major', 'critical'] as const;
export type IncidentStatus = typeof INCIDENT_STATUSES[number];
export type IncidentImpact = typeof INCIDENT_IMPACTS[number];
export interface IncidentUpdate { id: string; incident_id: string; status: IncidentStatus; message: string; created_at: number }
export interface Incident {
  id: string; title: string; status: IncidentStatus; impact: IncidentImpact; is_public: boolean; monitor_ids: string[];
  created_at: number; updated_at: number; resolved_at: number | null; updates: IncidentUpdate[];
}
export interface IncidentInput { title?: string; status?: IncidentStatus; impact?: IncidentImpact; is_public?: boolean; monitor_ids?: string[]; message?: string }
export type IncidentMode = 'create' | 'patch' | 'update';
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const xmlChar = (n: number) => n === 9 || n === 10 || n === 13 || n >= 32 && n <= 0xd7ff || n >= 0xe000 && n <= 0xfffd || n >= 0x10000 && n <= 0x10ffff;
export function validXmlText(v: unknown, max: number, blank = false): v is string {
  return typeof v === 'string' && (blank || v.trim().length > 0) && [...v].length <= max && [...v].every(c => xmlChar(c.codePointAt(0)!));
}
export function validateIncident(value: unknown, mode: IncidentMode): string | null {
  if (!record(value) || !Object.keys(value).length) return 'invalid_request';
  const allowed = mode === 'update' ? ['status', 'message'] : mode === 'patch' ? ['title', 'impact', 'is_public', 'monitor_ids'] : ['title', 'status', 'impact', 'is_public', 'monitor_ids', 'message'];
  if (Object.keys(value).some(key => !allowed.includes(key))) return 'invalid_request';
  if ((mode === 'create' || 'title' in value) && !validXmlText(value.title, 200)) return 'invalid_incident_title';
  if ((mode === 'update' || 'status' in value) && !INCIDENT_STATUSES.includes(value.status as IncidentStatus)) return 'invalid_incident_status';
  if ('impact' in value && !INCIDENT_IMPACTS.includes(value.impact as IncidentImpact)) return 'invalid_incident_impact';
  if ('is_public' in value && typeof value.is_public !== 'boolean') return 'invalid_incident_visibility';
  if ('monitor_ids' in value && (!Array.isArray(value.monitor_ids) || value.monitor_ids.length > 100 || value.monitor_ids.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) || new Set(value.monitor_ids).size !== value.monitor_ids.length)) return 'invalid_incident_monitors';
  if ((mode !== 'patch') && !validXmlText(value.message, 10000)) return 'invalid_incident_message';
  return null;
}
export interface BadgeOptions { metric: 'status' | 'uptime'; style: 'flat' | 'flat-square'; label?: string }
export function badgeOptions(params: URLSearchParams): BadgeOptions | string {
  if (['metric', 'style', 'label'].some(key => params.getAll(key).length > 1)) return 'invalid_request';
  const metric = params.get('metric') ?? 'status', style = params.get('style') ?? 'flat';
  if (metric !== 'status' && metric !== 'uptime') return 'invalid_badge_metric';
  if (style !== 'flat' && style !== 'flat-square') return 'invalid_badge_style';
  const label = params.get('label');
  if (label !== null && !validXmlText(label, 80)) return 'invalid_badge_label';
  return { metric, style, ...(label !== null ? { label } : {}) };
}
export function xml(value: string): string {
  return [...value].map(c => xmlChar(c.codePointAt(0)!) ? c : '\ufffd').join('').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
export function badgeValue(metric: BadgeOptions['metric'], statuses: (number | null)[], percentages: (number | null)[]): { value: string; color: string } {
  if (metric === 'uptime') {
    const values = percentages.filter((n): n is number => n !== null && Number.isFinite(n));
    if (!values.length) return { value: 'unknown', color: '#71717a' };
    const percent = Math.round(values.reduce((a, b) => a + b, 0) / values.length * 100) / 100;
    return { value: percent.toFixed(2) + '%', color: percent >= 99 ? '#10b981' : percent >= 95 ? '#f59e0b' : '#ef4444' };
  }
  if (statuses.includes(0)) return { value: 'down', color: '#ef4444' };
  if (statuses.includes(2)) return { value: 'degraded', color: '#f59e0b' };
  if (!statuses.length || statuses.some(s => s !== 1)) return { value: 'unknown', color: '#71717a' };
  return { value: 'operational', color: '#10b981' };
}
export function renderBadge(label: string, value: string, color: string, style: BadgeOptions['style']): string {
  const textWidth = (text: string) => [...text].reduce((n,c) => n + (c.codePointAt(0)! > 255 ? 14 : 7), 0);
  const left = textWidth(label) + 20, right = textWidth(value) + 20, width = left + right;
  const title = xml(label + ': ' + value), radius = style === 'flat' ? 3 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${title}"><title>${title}</title><clipPath id="r"><rect width="${width}" height="20" rx="${radius}"/></clipPath><g clip-path="url(#r)"><path fill="#52525b" d="M0 0h${left}v20H0z"/><path fill="${xml(color)}" d="M${left} 0h${right}v20H${left}z"/></g><g fill="#ffffff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="${left / 2}" y="14">${xml(label)}</text><text fill="${color === '#71717a' ? '#ffffff' : '#18181b'}" x="${left + right / 2}" y="14">${xml(value)}</text></g></svg>`;
}
export function outputEtag(body: string): string {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(body)) hash = Math.imul(hash ^ byte, 16777619) >>> 0;
  return `W/"polaris-${hash.toString(16).padStart(8, '0')}"`;
}
export function etagMatches(header: string | null, etag: string): boolean {
  return (header ?? '').split(',').some(part => part.trim() === '*' || part.trim().replace(/^W\//, '') === etag.replace(/^W\//, ''));
}
export function prometheusLabel(value: string): string { return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n'); }
export interface MetricSample { labels: Record<string, string>; value: number | null }
export interface MetricFamily { name: string; help: string; samples: MetricSample[] }
export function renderPrometheus(families: MetricFamily[]): string {
  return families.map(f => `# HELP ${f.name} ${f.help}\n# TYPE ${f.name} gauge\n` + f.samples.map(sample => {
    const labels = Object.keys(sample.labels).sort().map(key => `${key}="${prometheusLabel(sample.labels[key])}"`).join(',');
    return `${f.name}{${labels}} ${sample.value === null || !Number.isFinite(sample.value) ? 'NaN' : String(sample.value)}\n`;
  }).join('')).join('');
}
export const METRIC_SPECS = [
  ['monitor_status', 'Monitor status: 0 down, 1 up, 2 warning, 4 pending; NaN unknown.'],
  ['monitor_latency_ms', 'Latest monitor latency in milliseconds.'],
  ['monitor_uptime_ratio', 'Monitor availability ratio from retained daily observations.'],
  ['agent_online', 'Agent online state: 1 online, 0 offline; NaN never reported.'],
  ['agent_cpu_usage_percent', 'Agent CPU usage in percent.'],
  ['agent_memory_used_bytes', 'Agent used memory in bytes.'],
  ['agent_memory_total_bytes', 'Agent total memory in bytes.'],
  ['agent_disk_used_bytes', 'Agent used disk space in bytes.'],
  ['agent_disk_total_bytes', 'Agent total disk space in bytes.'],
  ['agent_load_1', 'Agent one minute load average.'],
  ['agent_load_5', 'Agent five minute load average.'],
  ['agent_load_15', 'Agent fifteen minute load average.'],
  ['ai_model_status', 'AI model state: 1 successful, 0 failed; NaN unavailable or stale.'],
  ['ai_model_latency_ms', 'Latest AI model latency in milliseconds.'],
  ['ai_model_uptime_ratio', 'AI model availability ratio from retained observations.'],
] as const;
export interface MetricsSnapshot {
  monitors: { id: string; name: string; type: string; status: number | null; latency: number | null; uptime: number | null }[];
  agents: { id: string; name: string; online: number | null; cpu_usage: number | null; mem_used: number | null; mem_total: number | null; disk_used: number | null; disk_total: number | null; load_1: number | null; load_5: number | null; load_15: number | null }[];
  models: { id: string; name: string; channel_id: string; status: number | null; latency: number | null; uptime: number | null }[];
}
export function metricsFamilies(snapshot: MetricsSnapshot): MetricFamily[] {
  const values: Record<string, MetricSample[]> = {};
  const add = (name: string, labels: Record<string, string>, value: number | null) => (values[name] ??= []).push({ labels, value });
  for (const m of [...snapshot.monitors].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const labels = { id: m.id, name: m.name, type: m.type };
    add('monitor_status', labels, m.status); add('monitor_latency_ms', labels, m.latency); add('monitor_uptime_ratio', labels, m.uptime);
  }
  for (const a of [...snapshot.agents].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const labels = { id: a.id, name: a.name }; add('agent_online', labels, a.online);
    if (a.online !== 1) continue;
    for (const [name, field] of [['cpu_usage_percent','cpu_usage'],['memory_used_bytes','mem_used'],['memory_total_bytes','mem_total'],['disk_used_bytes','disk_used'],['disk_total_bytes','disk_total'],['load_1','load_1'],['load_5','load_5'],['load_15','load_15']] as const) if (a[field] !== null) add('agent_' + name, labels, a[field]);
  }
  for (const m of [...snapshot.models].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const labels = { channel_id: m.channel_id, id: m.id, name: m.name };
    add('ai_model_status', labels, m.status); add('ai_model_latency_ms', labels, m.latency); add('ai_model_uptime_ratio', labels, m.uptime);
  }
  return METRIC_SPECS.map(([name, help]) => ({ name: 'polaris_' + name, help, samples: values[name] ?? [] }));
}
export interface FeedMetadata { title: string; description: string; origin: string; path: string }
export function renderFeed(format: 'rss' | 'atom', meta: FeedMetadata, incidents: Incident[]): string {
  const entries = incidents.filter(i => i.is_public).flatMap(i => i.updates.map(u => ({ incident: i, update: u })))
    .sort((a, b) => b.update.created_at - a.update.created_at || (a.update.id < b.update.id ? -1 : a.update.id > b.update.id ? 1 : 0));
  const stamp = Math.max(0, ...incidents.filter(i => i.is_public).map(i => i.updated_at));
  const iso = (ts: number) => new Date(ts * 1000).toISOString().replace('.000Z', 'Z');
  const date = (ts: number) => new Date(ts * 1000).toUTCString();
  const x = xml, self = meta.origin + meta.path;
  if (format === 'rss') return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${x(meta.title)}</title><link>${x(meta.origin + '/')}</link><description>${x(meta.description)}</description><lastBuildDate>${date(stamp)}</lastBuildDate>` + entries.map(({ incident: i, update: u }) => `<item><guid isPermaLink="false">urn:polaris:incident:${x(i.id)}:update:${x(u.id)}</guid><title>${x(i.title + ' — ' + u.status)}</title><link>${x(meta.origin + '/#incident-' + i.id)}</link><description>${x(u.message)}</description><category>${x(i.impact)}</category><pubDate>${date(u.created_at)}</pubDate></item>`).join('') + '</channel></rss>';
  return `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><id>${x(self)}</id><title>${x(meta.title)}</title><subtitle>${x(meta.description)}</subtitle><link href="${x(self)}" rel="self"/><link href="${x(meta.origin + '/')}"/><updated>${iso(stamp)}</updated><author><name>${x(meta.title)}</name></author>` + entries.map(({ incident: i, update: u }) => `<entry><id>urn:polaris:incident:${x(i.id)}:update:${x(u.id)}</id><title>${x(i.title + ' — ' + u.status)}</title><link href="${x(meta.origin + '/#incident-' + i.id)}"/><published>${iso(u.created_at)}</published><updated>${iso(Math.max(i.updated_at, u.created_at))}</updated><category term="${x(i.impact)}"/><content type="text">${x(u.message)}</content></entry>`).join('') + '</feed>';
}

export function canonicalJson(value: unknown): string {
  const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => [k,sort(v)])) : v;
  return JSON.stringify(sort(value)).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
