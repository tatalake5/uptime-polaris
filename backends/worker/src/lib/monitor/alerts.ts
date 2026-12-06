import { MONITOR_ALERT_PARENT_MAX_DEPTH, monitorAlertParentError, type MonitorAlertOptions } from '../../../../../shared/monitor-alerts';
import { DOWN, PENDING, UP, WARN, parseOptions, type Env, type LiveEntry, type LiveState, type Monitor, type Status } from '../../types';
import { getDB } from '../db/factory';
import { monitorSQL } from '../db/sql/monitors';

export function monitorAlertParent(monitor: Pick<Monitor, 'options_json'>): string | undefined {
  return parseOptions<MonitorAlertOptions>(monitor.options_json).alert_parent_monitor_id;
}

export async function validateMonitorAlertParent(env: Env, id: string, optionsJson: string): Promise<string | null> {
  const parent = monitorAlertParent({ options_json: optionsJson });
  if (parent === undefined) return null;
  const db = getDB(env);
  const monitors = await db.query<Monitor>(monitorSQL[db.type].listAll);
  return monitorAlertParentError(id, parent, new Map(monitors.map(m => [m.id, monitorAlertParent(m)])));
}

export async function loadMonitorAlertDependencies(env: Env, monitors: Monitor[]): Promise<Monitor[]> {
  if (!monitors.some(m => monitorAlertParent(m) !== undefined)) return monitors;
  const db = getDB(env);
  return db.query<Monitor>(monitorSQL[db.type].listAll);
}

export function monitorParentSuppressesAlerts(monitor: Monitor, monitors: ReadonlyMap<string, Monitor>,
  previous: LiveState, next: LiveState): boolean {
  const seen = new Set([monitor.id]);
  let parentId = monitorAlertParent(monitor);
  for (let depth = 0; parentId !== undefined && depth < MONITOR_ALERT_PARENT_MAX_DEPTH; depth++) {
    if (seen.has(parentId)) break;
    seen.add(parentId);
    const parent = monitors.get(parentId);
    if (!parent) break;
    if (parent.active && (next[parentId] ?? previous[parentId])?.st === DOWN) return true;
    parentId = monitorAlertParent(parent);
  }
  return false;
}

export function monitorAlertPolicy(monitor: Pick<Monitor, 'type' | 'options_json'>, defaultRetries: number) {
  const options = parseOptions<MonitorAlertOptions>(monitor.options_json);
  return {
    maxRetries: options.alert_fail_threshold ?? (monitor.type === 'push' || monitor.type === 'agent' ? 1 : defaultRetries),
    recoveryThreshold: options.alert_recovery_threshold ?? 1,
    repeatIntervalSec: options.alert_repeat_interval_sec ?? 0,
  };
}

export function settledMonitorStatus(previous: LiveEntry | undefined): 0 | 1 | 2 {
  return previous?.st === PENDING ? previous.stable_st ?? (
    [previous.ssl, previous.domain, previous.dns].some(addon => addon && addon.st !== UP) ? WARN : UP
  ) : previous?.st ?? UP;
}

export function settleMonitorReading(primary: Status, warning: boolean, previous: LiveEntry | undefined,
  policy: { maxRetries: number; recoveryThreshold: number }, fresh = true): Pick<LiveEntry, 'st' | 'stable_st' | 'fails' | 'successes'> {
  const stable = settledMonitorStatus(previous);
  if (!fresh && previous) return { st: previous.st, stable_st: stable, fails: previous.fails, successes: previous.successes ?? 0 };
  const fails = primary === DOWN ? (previous?.fails ?? 0) + 1 : 0;
  let successes = 0;
  let st: Status;
  if (primary === PENDING) st = PENDING;
  else if (primary === DOWN) st = stable === DOWN || fails >= policy.maxRetries ? DOWN : warning ? WARN : PENDING;
  else {
    st = warning ? WARN : UP;
    if (stable === DOWN || stable === WARN && st === UP) {
      successes = (previous?.successes ?? 0) + 1;
      if (successes < policy.recoveryThreshold) st = stable;
      else successes = 0;
    }
  }
  return { st, stable_st: st === PENDING ? stable : st, fails, successes };
}
