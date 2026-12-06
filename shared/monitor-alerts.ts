export interface MonitorAlertOptions {
  alert_fail_threshold?: number;
  alert_recovery_threshold?: number;
  alert_repeat_interval_sec?: number;
  alert_parent_monitor_id?: string;
}

export const MONITOR_ALERT_RANGES = {
  alert_fail_threshold: [1, 10],
  alert_recovery_threshold: [1, 10],
  alert_repeat_interval_sec: [0, 604800],
} as const;

export const MONITOR_ALERT_FIELDS = [...Object.keys(MONITOR_ALERT_RANGES), 'alert_parent_monitor_id'];
export const MONITOR_ALERT_PARENT_MAX_DEPTH = 128;

export function monitorAlertOptionsError(options: Record<string, unknown>): string | null {
  for (const [key, [min, max]] of Object.entries(MONITOR_ALERT_RANGES)) {
    if (!Object.hasOwn(options, key)) continue;
    const value = options[key];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return `${key}_invalid`;
  }
  if (Object.hasOwn(options, 'alert_parent_monitor_id')) {
    const parent = options.alert_parent_monitor_id;
    if (typeof parent !== 'string' || parent.trim() === '') return 'alert_parent_monitor_id_invalid';
  }
  return null;
}

export function monitorAlertParentError(id: string, parentId: string | undefined,
  parents: ReadonlyMap<string, string | undefined>): string | null {
  const seen = new Set([id]);
  while (parentId !== undefined) {
    if (seen.has(parentId)) return 'alert_parent_monitor_cycle';
    if (!parents.has(parentId)) return 'alert_parent_monitor_not_found';
    seen.add(parentId);
    parentId = parents.get(parentId);
  }
  return null;
}
