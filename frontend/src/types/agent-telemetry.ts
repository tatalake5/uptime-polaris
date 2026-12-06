import type { PublicServer } from '../../../shared/public-servers';
import type { Tone } from './tone';

export const BILLING_CYCLES = [
  'monthly',
  'quarterly',
  'semiannual',
  'annual',
  'biennial',
  'triennial',
  'one_time',
  'free',
] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export const BILLING_CURRENCIES = ['USD', 'EUR', 'CNY', 'JPY', 'GBP', 'HKD', 'SGD', 'CAD', 'AUD'] as const;

export const TRAFFIC_QUOTA_MODES = ['both', 'tx', 'rx'] as const;
export type TrafficQuotaMode = (typeof TRAFFIC_QUOTA_MODES)[number];

export type LatencyProtocol = 'tcp' | 'icmp';
export type LatencyRange = '1h' | '6h' | '24h' | '7d';

export interface AgentLatencyPoint {
  checked_at: string;
  latency_ms: number | null;
  success: boolean;
}

export interface AgentLatencySummary {
  target_id: string;
  name: string;
  protocol: LatencyProtocol;
  latest_ms: number | null;
  loss_percent: number;
  points: AgentLatencyPoint[];
}

export interface AgentTelemetryExtension {
  has_ipv4?: boolean;
  has_ipv6?: boolean;
  billing_amount?: number | null;
  billing_currency?: string | null;
  billing_cycle?: BillingCycle | null;
  billing_expires_at?: string | null;
  billing_auto_renew?: boolean;
  billing_alert_days?: number | null;
  billing_public?: boolean;
  traffic_quota_bytes?: number | null;
  traffic_quota_mode?: TrafficQuotaMode;
  traffic_reset_day?: number;
  traffic_alert_percent?: number | null;
  traffic_used_bytes?: number;
  traffic_tx_bytes?: number;
  traffic_rx_bytes?: number;
  traffic_used_percent?: number | null;
  traffic_cycle_start?: string;
  traffic_cycle_end?: string;
  latency_summaries?: AgentLatencySummary[];
}

export type PublicServerWithTelemetry = PublicServer & AgentTelemetryExtension;

export interface AgentLatencyTarget {
  id: string;
  name: string;
  protocol: LatencyProtocol;
  host: string;
  port: number | null;
  interval_seconds: number;
  timeout_ms: number;
  agent_ids: string[];
  is_public: boolean;
  enabled: boolean;
  sort_order: number;
}

export type AgentLatencyTargetInput = Omit<AgentLatencyTarget, 'id'>;

export interface AgentLatencyPreset {
  id: string;
  name: string;
  protocol: LatencyProtocol;
  host: string;
  port: number | null;
  interval_seconds: number;
  timeout_ms: number;
  is_public: boolean;
}

export const INTERNATIONAL_LATENCY_PRESETS: readonly Omit<AgentLatencyPreset, 'id'>[] = [
  { name: 'Cloudflare DNS', protocol: 'tcp', host: '1.1.1.1', port: 443, interval_seconds: 60, timeout_ms: 5000, is_public: true },
  { name: 'Google DNS', protocol: 'tcp', host: '8.8.8.8', port: 443, interval_seconds: 60, timeout_ms: 5000, is_public: true },
  { name: 'GitHub', protocol: 'tcp', host: 'github.com', port: 443, interval_seconds: 60, timeout_ms: 5000, is_public: true },
  { name: 'Cloudflare ICMP', protocol: 'icmp', host: '1.1.1.1', port: null, interval_seconds: 60, timeout_ms: 5000, is_public: true },
];

export function latencyTargetSignature(item: { protocol: LatencyProtocol; host: string; port: number | null }): string {
  const host = item.host.trim().toLowerCase();
  const port = item.protocol === 'tcp' ? (item.port ?? 443) : '';
  return `${item.protocol}|${host}|${port}`;
}

export function parseLatencyPresetsResponse(raw: unknown): AgentLatencyPreset[] {
  if (Array.isArray(raw)) return raw as AgentLatencyPreset[];
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.presets)) return obj.presets as AgentLatencyPreset[];
  if (Array.isArray(obj.data)) return obj.data as AgentLatencyPreset[];
  return [];
}

export interface PublicAgentLatencySeries {
  target_id: string;
  name: string;
  protocol: LatencyProtocol;
  avg_ms: number | null;
  p95_ms: number | null;
  loss_percent: number;
  latest_ms: number | null;
  points: AgentLatencyPoint[];
}

export function parsePublicAgentLatencyResponse(raw: unknown): PublicAgentLatencySeries[] {
  if (Array.isArray(raw)) return raw as PublicAgentLatencySeries[];
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.targets)) return obj.targets as PublicAgentLatencySeries[];
  if (Array.isArray(obj.data)) return obj.data as PublicAgentLatencySeries[];
  return [];
}

export function parseLatencyTargetsResponse(raw: unknown): AgentLatencyTarget[] {
  if (Array.isArray(raw)) return raw as AgentLatencyTarget[];
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.targets)) return obj.targets as AgentLatencyTarget[];
  if (Array.isArray(obj.data)) return obj.data as AgentLatencyTarget[];
  return [];
}

export function hasPublicBilling(data: AgentTelemetryExtension): boolean {
  if (!data.billing_public) return false;
  return Boolean(
    data.billing_cycle ||
    (typeof data.billing_amount === 'number' && Number.isFinite(data.billing_amount)) ||
    data.billing_expires_at,
  );
}

export function formatCurrencyAmount(amount: number, currency: string | null | undefined, locale: string): string {
  const code = (currency || 'USD').trim().toUpperCase();
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      maximumFractionDigits: code === 'JPY' ? 0 : 2,
      minimumFractionDigits: code === 'JPY' ? 0 : amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}

export function billingExpiryInfo(expiresAt: string | null | undefined): {
  daysLeft: number | null;
  expired: boolean;
  dateLabel: string | null;
} {
  if (!expiresAt) return { daysLeft: null, expired: false, dateLabel: null };
  const ts = Date.parse(expiresAt);
  if (!Number.isFinite(ts)) return { daysLeft: null, expired: false, dateLabel: expiresAt };
  const daysLeft = Math.ceil((ts - Date.now()) / 86_400_000);
  return {
    daysLeft,
    expired: daysLeft <= 0,
    dateLabel: new Date(ts).toISOString().slice(0, 10),
  };
}

export function latencyTone(ms: number | null | undefined): Tone {
  if (ms == null || !Number.isFinite(ms)) return 'idle';
  if (ms <= 80) return 'up';
  if (ms <= 180) return 'warn';
  return 'down';
}

export function lossTone(lossPercent: number | null | undefined): Tone {
  if (lossPercent == null || !Number.isFinite(lossPercent)) return 'idle';
  if (lossPercent <= 0) return 'up';
  if (lossPercent <= 5) return 'warn';
  return 'down';
}

export const GB_BYTES = 1024 ** 3;
export const TB_BYTES = 1024 ** 4;

export function bytesToQuotaForm(bytes: number | null | undefined): { value: string; unit: 'GB' | 'TB' } {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return { value: '', unit: 'GB' };
  if (bytes >= TB_BYTES && bytes % TB_BYTES === 0) {
    return { value: String(bytes / TB_BYTES), unit: 'TB' };
  }
  if (bytes >= TB_BYTES) {
    return { value: String(Math.round((bytes / TB_BYTES) * 100) / 100), unit: 'TB' };
  }
  return { value: String(Math.round((bytes / GB_BYTES) * 100) / 100), unit: 'GB' };
}

export function quotaFormToBytes(value: string, unit: 'GB' | 'TB'): number | null {
  const num = Number(value.trim());
  if (!value.trim() || !Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * (unit === 'TB' ? TB_BYTES : GB_BYTES));
}
