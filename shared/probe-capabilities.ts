export const ACTIVE_PROBE_TYPES = ['http', 'tcp', 'udp', 'icmp', 'dns', 'tls', 'websocket', 'http_chain', 'redis', 'postgres', 'mysql', 'grpc', 'smtp', 'imap', 'mqtt'] as const;
export type ActiveProbeType = typeof ACTIVE_PROBE_TYPES[number];
export const AGENT_ONLY_PROBE_TYPES = ['udp', 'icmp'] as const;

export function isActiveProbeType(type: string): type is ActiveProbeType {
  return (ACTIVE_PROBE_TYPES as readonly string[]).includes(type);
}

export function requiresAgentProbe(type: string, local: 'server' | 'worker' = 'server'): boolean {
  return (AGENT_ONLY_PROBE_TYPES as readonly string[]).includes(type) ||
    local === 'worker' && isActiveProbeType(type) && !['http', 'http_chain', 'tcp'].includes(type);
}

export interface ProbeAddonSelection {
  ssl?: boolean;
  domain?: boolean;
  dns?: boolean;
}

export function requiredProbeCapabilities(type: string, addons: ProbeAddonSelection = {}): string[] {
  return [`probe_${type}`, ...(addons.ssl ? ['probe_ssl'] : []), ...(addons.domain ? ['probe_domain'] : []), ...(addons.dns ? ['probe_dns'] : [])];
}
