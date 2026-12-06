import type { ProbeResultDetails } from './probe-results';
import { isActiveProbeType, requiresAgentProbe } from './probe-capabilities';

export const MAX_CHECK_SOURCES = 8;
export const CHECK_CONSENSUS = ['majority', 'all_down', 'any_down'] as const;
export type CheckConsensus = typeof CHECK_CONSENSUS[number];
export type CheckNode = { type: 'server' | 'worker' } | { type: 'agent'; agent_id: string };
export interface MultiProbeOptions {
  check_sources?: CheckNode[];
  check_consensus?: CheckConsensus;
}
export type ProbeUnavailableReason = 'agent_missing' | 'agent_disabled' | 'probe_disabled' | 'capability_missing' | 'agent_offline' | 'no_sample' | 'sample_expired' | 'monitor_paused';
export interface ProbeSample {
  scheduled_at: number;
  observed_at: number;
  status: 0 | 1 | 2;
  latency_ms: number;
}
export interface ProbeNodeDetail extends ProbeResultDetails {
  node_id: string;
  name: string;
  region: string | null;
  country: string | null;
  status: 0 | 1 | 2 | 4;
  available: boolean;
  reason: ProbeUnavailableReason | null;
  latency_ms: number | null;
  observed_at: number | null;
  history: { timestamp: number; status: 0 | 1 | 2; latency_ms: number }[];
}
export interface MonitorProbeDetail {
  check_consensus: CheckConsensus | null;
  probe_nodes: ProbeNodeDetail[];
}

export function checkNodeId(node: CheckNode): string {
  return node.type === 'agent' ? node.agent_id : node.type;
}

export function probeSourceOptionsError(type: string, options: Record<string, unknown>, local: 'server' | 'worker'): string | null {
  const multi = multiProbeOptionsError(type, options, local);
  if (multi) return multi;
  if (!Object.hasOwn(options, 'check_source')) return null;
  const source = options.check_source;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return 'check_source_invalid';
  const node = source as Record<string, unknown>;
  if (node.type === local && Object.keys(node).length === 1) return null;
  return node.type === 'agent' && Object.keys(node).length === 2 && typeof node.agent_id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(node.agent_id) ? null : 'check_source_invalid';
}

export function multiProbeOptionsError(type: string, options: Record<string, unknown>, local: 'server' | 'worker'): string | null {
  if (!Object.hasOwn(options, 'check_sources')) return Object.hasOwn(options, 'check_consensus') ? 'check_sources_required' : null;
  if (Object.hasOwn(options, 'check_source')) return 'check_source_conflict';
  if (!isActiveProbeType(type)) return 'check_sources_type_unsupported';
  if (!Array.isArray(options.check_sources)) return 'check_sources_invalid';
  if (options.check_sources.length < 2 || options.check_sources.length > MAX_CHECK_SOURCES) return 'check_sources_count_invalid';
  const seen = new Set<string>();
  for (const item of options.check_sources) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return 'check_sources_invalid';
    const node = item as Record<string, unknown>;
    if (node.type === local && Object.keys(node).length === 1) {
      if (requiresAgentProbe(type, local)) return 'agent_source_required';
    } else if (node.type !== 'agent' || Object.keys(node).length !== 2 || typeof node.agent_id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(node.agent_id)) return 'check_sources_invalid';
    const id = checkNodeId(item as CheckNode);
    if (seen.has(id)) return 'check_sources_duplicate';
    seen.add(id);
  }
  if (!(CHECK_CONSENSUS as readonly unknown[]).includes(options.check_consensus)) return 'check_consensus_invalid';
  return null;
}

export function probeSampleMaxAge(interval: number, timeoutMs: number): number {
  return interval + Math.max(60, Math.ceil(timeoutMs / 1000));
}

export function probeConsensus(strategy: CheckConsensus, samples: Pick<ProbeSample, 'status' | 'latency_ms'>[]) {
  const valid = samples.length;
  const down = samples.filter(sample => sample.status === 0).length;
  const failed = strategy === 'any_down' ? down > 0 : strategy === 'all_down' ? down === valid : down * 2 > valid;
  const status: 0 | 1 | 2 | 4 = valid === 0 ? 4 : failed ? 0 : samples.some(sample => sample.status !== 1) ? 2 : 1;
  const latencies = samples.filter(sample => sample.status !== 0).map(sample => sample.latency_ms);
  const latency_ms = latencies.length ? Math.round(latencies.reduce((sum, ms) => sum + ms, 0) / latencies.length * 100) / 100 : null;
  return { status, latency_ms, valid_nodes: valid, down_nodes: down };
}
