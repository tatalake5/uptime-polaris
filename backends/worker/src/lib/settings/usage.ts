/**
 * Observed daily usage.
 *
 * `subrequests` is a per-invocation ceiling, so it is a peak and never summed;
 * adding sixty minutes of 6-subrequest ticks and comparing to 50 would report
 * every deployment as over quota. Limits come from `USAGE_PLAN`, not a probe.
 * subrequests 是单次调用上限，只能取峰值不能累加；限额来自 USAGE_PLAN。
 */

import type { Env } from '../../types';
import { getDB } from '../db/factory';
import { databaseIdentity } from '../db/setup-control';
import { usageSQL } from '../db/sql/usage';

/** The free plan's published daily ceilings, as documented in the README. / README 中记录的免费套餐公开每日上限。 */
const FREE_LIMITS = {
  d1RowsRead: 5_000_000,
  d1RowsWritten: 100_000,
  subrequests: 50,
} as const;

export type UsagePlan = 'free' | 'paid';

export interface UsageReport {
  /** The UTC day the counters cover, YYYY-MM-DD. / 计数器覆盖的 UTC 日期，格式为 YYYY-MM-DD。 */
  day: string;
  d1RowsRead: number;
  d1RowsWritten: number;
  statements: number;
  ticks: number;
  /** The busiest single tick today, against the per-invocation ceiling. / 今日单次 tick 的最大用量，用于比较单次调用上限。 */
  peakSubrequests: number;
  limits: { d1RowsRead: number; d1RowsWritten: number; subrequests: number };
  /** False when nothing has been recorded today yet. / 今日尚无记录时为 false。 */
  observed: boolean;
  /** Plan whose limits are reported, read from `USAGE_PLAN` rather than probed. / 报告限额所用计划，读取 `USAGE_PLAN`。 */
  plan: UsagePlan;
}

function utcDay(now: number): string {
  return new Date(now * 1000).toISOString().slice(0, 10);
}

interface PendingUsage {
  rows_read: number;
  rows_written: number;
  statements: number;
  ticks: number;
  peak_subrequests: number;
  updated_at: number;
  startedAt: number;
}
interface UsageCache { days: Map<string, PendingUsage>; lock: Promise<void> }
let d1UsageCache = new WeakMap<D1Database, UsageCache>();
const postgresUsageCache = new Map<string, UsageCache>();

function usageCache(env: Env): UsageCache {
  const key = databaseIdentity(env);
  let cache = typeof key === 'string' ? postgresUsageCache.get(key) : d1UsageCache.get(key);
  if (!cache) {
    cache = { days: new Map(), lock: Promise.resolve() };
    if (typeof key === 'string') postgresUsageCache.set(key, cache);
    else d1UsageCache.set(key, cache);
  }
  return cache;
}

export function resetUsageCache(env?: Env): void {
  if (!env) {
    d1UsageCache = new WeakMap();
    postgresUsageCache.clear();
    return;
  }
  const key = databaseIdentity(env);
  if (typeof key === 'string') postgresUsageCache.delete(key);
  else d1UsageCache.delete(key);
}

async function withUsageLock<T>(cache: UsageCache, work: () => Promise<T>): Promise<T> {
  const previous = cache.lock;
  let release!: () => void;
  cache.lock = new Promise<void>(resolve => { release = resolve; });
  await previous;
  try { return await work(); }
  finally { release(); }
}

async function flushDays(env: Env, cache: UsageCache, days: string[]): Promise<void> {
  const db = getDB(env);
  for (const day of days) {
    const pending = cache.days.get(day)!;
    await db.execute(usageSQL[db.type].accumulate, [day, pending.rows_read, pending.rows_written,
      pending.statements, pending.ticks, pending.peak_subrequests, pending.updated_at]);
    cache.days.delete(day);
  }
}

export async function flushTickUsage(env: Env): Promise<void> {
  const cache = usageCache(env);
  await withUsageLock(cache, () => flushDays(env, cache, [...cache.days.keys()]));
}

/** Accumulate one tick. Best-effort: never fails the tick it is called from. / 累计一次 tick；尽力执行，不使调用它的 tick 失败。 */
export async function recordTickUsage(
  env: Env,
  now: number,
  usage: { rows_read: number; rows_written: number; statements: number },
  peakSubrequests: number,
): Promise<void> {
  try {
    const cache = usageCache(env), day = utcDay(now);
    await withUsageLock(cache, async () => {
      const pending = cache.days.get(day) ?? { rows_read: 0, rows_written: 0, statements: 0, ticks: 0, peak_subrequests: 0, updated_at: now, startedAt: now };
      pending.rows_read += Math.max(0, Math.round(usage.rows_read));
      pending.rows_written += Math.max(0, Math.round(usage.rows_written));
      pending.statements += Math.max(0, Math.round(usage.statements));
      pending.ticks++;
      pending.peak_subrequests = Math.max(pending.peak_subrequests, Math.max(0, Math.round(peakSubrequests)));
      pending.updated_at = Math.max(pending.updated_at, now);
      cache.days.set(day, pending);
      const due = [...cache.days.keys()].filter(key => key !== day || now - pending.startedAt >= 600 || now < pending.startedAt);
      if (due.length) await flushDays(env, cache, due);
    });
  } catch (e) {
    console.error(JSON.stringify({ event: 'usage_record_failed', err: String(e) }));
  }
}

/** Today's figures; defaults to the conservative free plan. / 今日数据；默认使用更保守的免费计划。 */
export function limitsFor(plan: UsagePlan) {
  return plan === 'paid'
    ? // Paid plans have no published daily row ceiling in the same form; the
      // numbers here are the Workers Paid included amounts, not a hard cap.
      // 付费套餐未以相同形式公布每日行数上限；此处数字是 Workers Paid 的包含额度，并非硬性上限。
      { d1RowsRead: 25_000_000, d1RowsWritten: 50_000_000, subrequests: 1000 }
    : FREE_LIMITS;
}

export async function loadUsage(env: Env, now: number): Promise<UsageReport> {
  const db = getDB(env);
  const day = utcDay(now);
  const plan: UsagePlan = env.USAGE_PLAN === 'paid' ? 'paid' : 'free';
  const limits = limitsFor(plan);

  const cache = usageCache(env);
  return withUsageLock(cache, async () => {
  const row = await db.queryOne<Record<string, unknown>>(usageSQL[db.type].read, [day]);
  const pending = cache.days.get(day);

  const num = (value: unknown): number => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  };

  return {
    day,
    d1RowsRead: num(row?.rows_read) + (pending?.rows_read ?? 0),
    d1RowsWritten: num(row?.rows_written) + (pending?.rows_written ?? 0),
    statements: num(row?.statements) + (pending?.statements ?? 0),
    ticks: num(row?.ticks) + (pending?.ticks ?? 0),
    peakSubrequests: Math.max(num(row?.peak_subrequests), pending?.peak_subrequests ?? 0),
    limits,
    observed: row !== null || pending !== undefined,
    plan,
  };
  });
}
