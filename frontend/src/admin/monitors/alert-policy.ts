import {
  MONITOR_ALERT_FIELDS,
  MONITOR_ALERT_RANGES,
  monitorAlertParentError,
  type MonitorAlertOptions,
} from '../../../../shared/monitor-alerts';
import { parseOptions } from './options';

export { MONITOR_ALERT_FIELDS, MONITOR_ALERT_RANGES, type MonitorAlertOptions };

/** Sentinel for "no parent monitor" in the parent dependency select; NUL cannot appear in monitor IDs. / “无父依赖”哨兵；监控 ID 不含 NUL。 */
export const NO_PARENT_MONITOR = '\u0000none';

/** Sentinel key for entering a custom repeat interval in seconds. / 自定义重复提醒秒数的选项键。 */
export const ALERT_REPEAT_CUSTOM = 'custom';

/** Preset repeat reminder intervals in seconds; 0 disables repeat reminders. / 持续异常重复提醒预设秒数；0 表示关闭。 */
export const ALERT_REPEAT_PRESETS = [0, 900, 1800, 3600, 21600, 86400] as const;

const PRESET_SET = new Set<number>(ALERT_REPEAT_PRESETS);

/** Extract defined per-monitor alert policy keys so type switches and Push/Agent normalization keep them intact. / 提取已定义的单监控告警策略字段，确保切换类型或 Push/Agent 规范化时不丢失。 */
export function pickMonitorAlertOptions(options: Partial<MonitorAlertOptions>): MonitorAlertOptions {
  const picked: MonitorAlertOptions = {};
  if (typeof options.alert_fail_threshold === 'number') picked.alert_fail_threshold = options.alert_fail_threshold;
  if (typeof options.alert_recovery_threshold === 'number') picked.alert_recovery_threshold = options.alert_recovery_threshold;
  if (typeof options.alert_repeat_interval_sec === 'number') picked.alert_repeat_interval_sec = options.alert_repeat_interval_sec;
  if (typeof options.alert_parent_monitor_id === 'string' && options.alert_parent_monitor_id.trim()) {
    picked.alert_parent_monitor_id = options.alert_parent_monitor_id;
  }
  return picked;
}

/**
 * Patch per-monitor alert fields in `options_json` while leaving all unrelated keys untouched.
 * Passing `undefined` (or `0` for repeat interval) removes the key so defaults apply cleanly.
 * 更新 `options_json` 中的单监控告警字段，保留其他无关字段；传入 `undefined`（或重复间隔为 0）时移除该键以回退默认行为。
 */
export function patchMonitorAlertOptions(
  optionsJson: string | undefined,
  patch: Partial<Record<keyof MonitorAlertOptions, number | string | undefined>>,
): string {
  const current = parseOptions<Record<string, unknown>>(optionsJson);
  const next: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || (key === 'alert_repeat_interval_sec' && value === 0)) {
      delete next[key];
    } else if (key === 'alert_parent_monitor_id') {
      const trimmed = typeof value === 'string' ? value.trim() : '';
      if (!trimmed) delete next[key];
      else next[key] = trimmed;
    } else {
      next[key] = value;
    }
  }
  return JSON.stringify(next);
}

/** Parse a 1–10 integer threshold input; blank means inherit default. / 解析 1–10 整数阈值输入；留空表示继承默认行为。 */
export function parseThresholdInput(raw: string): { value: number | undefined; valid: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: undefined, valid: true };
  if (!/^\d+$/.test(trimmed)) return { value: undefined, valid: false };
  const n = Number(trimmed);
  const [min, max] = MONITOR_ALERT_RANGES.alert_fail_threshold;
  if (!Number.isInteger(n) || n < min || n > max) return { value: undefined, valid: false };
  return { value: n, valid: true };
}

/** Parse a custom repeat interval in seconds (1–604800). / 解析自定义重复提醒间隔（1–604800 秒）。 */
export function parseCustomRepeatInput(raw: string): { value: number | undefined; valid: boolean } {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return { value: undefined, valid: false };
  const n = Number(trimmed);
  const max = MONITOR_ALERT_RANGES.alert_repeat_interval_sec[1];
  if (!Number.isInteger(n) || n < 1 || n > max) return { value: undefined, valid: false };
  return { value: n, valid: true };
}

/** Map a stored repeat interval to a preset key or `custom`. / 将已保存的重复提醒秒数映射到预设键或 `custom`。 */
export function repeatPresetForSeconds(seconds: number | undefined): string {
  if (seconds === undefined || seconds <= 0) return '0';
  return PRESET_SET.has(seconds) ? String(seconds) : ALERT_REPEAT_CUSTOM;
}

/** True when any custom alert threshold, repeat interval, or parent dependency is set. / 任一自定义阈值、重复提醒或父监控依赖生效时返回 true。 */
export function hasCustomAlertPolicy(options: MonitorAlertOptions): boolean {
  return (
    options.alert_fail_threshold !== undefined ||
    options.alert_recovery_threshold !== undefined ||
    (options.alert_repeat_interval_sec !== undefined && options.alert_repeat_interval_sec > 0) ||
    Boolean(options.alert_parent_monitor_id?.trim())
  );
}

/** Break a positive duration in seconds into the cleanest display unit. / 将正整数秒拆分为最简洁的展示单位。 */
export function formatRepeatDurationParts(seconds: number): {
  unit: 'days' | 'hours' | 'minutes' | 'seconds';
  n: number;
} {
  if (seconds % 86400 === 0) return { unit: 'days', n: seconds / 86400 };
  if (seconds % 3600 === 0) return { unit: 'hours', n: seconds / 3600 };
  if (seconds % 60 === 0) return { unit: 'minutes', n: seconds / 60 };
  return { unit: 'seconds', n: seconds };
}

/**
 * Return monitors eligible to be the parent of `currentMonitorId`, excluding
 * itself and any descendant whose selection would introduce a dependency cycle.
 * 返回可作为 `currentMonitorId` 父依赖的监控列表，自动排除自身及会形成环路的后代监控。
 */
export function buildParentMonitorCandidates<T extends { id: string; name: string; options_json: string }>(
  monitors: readonly T[],
  currentMonitorId: string | undefined,
): T[] {
  const parents = new Map<string, string | undefined>(
    monitors.map((m) => [m.id, parseOptions<MonitorAlertOptions>(m.options_json).alert_parent_monitor_id]),
  );
  return monitors
    .filter((candidate) => {
      if (!currentMonitorId) return true;
      if (candidate.id === currentMonitorId) return false;
      return monitorAlertParentError(currentMonitorId, candidate.id, parents) !== 'alert_parent_monitor_cycle';
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
