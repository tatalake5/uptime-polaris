import { RING_SIZE, type DayStat, type Env, type LiveState, type Monitor, type MonitorType, type RingHeartbeat } from '../../types';
import { D1Adapter } from '../db/d1';
import { getDB } from '../db/factory';
import { databaseIdentity } from '../db/setup-control';
import { heartbeatSQL } from '../db/sql/heartbeat';
import { liveStateSQL } from '../db/sql/live-state';
import { monitorSQL } from '../db/sql/monitors';
import { mergeDay, mergeDayObservation } from './daily-stats';
import { parseLiveState, parseDayStats, parseHeartbeatRing } from './stored-json';
import { readSetting } from '../settings/store';

/** The last heartbeat of one push monitor, as `push_heartbeats` stores it. / `push_heartbeats` 中存储的单个 Push 监控最新心跳。 */
export interface PushHeartbeat {
  ts: number;
  status: number;
  msg: string;
  ping: number;
}

const CONFIG_TTL_MS = 60_000;
const LIVE_TTL_MS = 5_000;

/** Isolate-local caches; writes invalidate this isolate, while other isolates refresh after the TTL. / isolate 本地缓存；写入使当前缓存失效，其他 isolate 在 TTL 后刷新。 */
let configCache: { at: number; target: string | D1Database; monitors: Monitor[] } | null = null;
let liveCache: { at: number; target: string | D1Database; state: LiveState } | null = null;

export function invalidateConfig(): void {
  configCache = null;
}

export function invalidateLive(): void {
  liveCache = null;
}

/** Active storage rows for checks and public projections; public endpoints must select safe response fields. / 供检查和公共数据使用的启用记录；公共端点必须选择安全的响应字段。 */
export async function loadMonitors(env: Env): Promise<Monitor[]> {
  const now = Date.now();
  if (configCache && configCache.target === databaseIdentity(env) && now - configCache.at < CONFIG_TTL_MS) return configCache.monitors;

  const db = getDB(env);
  const rows = await db.query<Monitor>(monitorSQL[db.type].listActive);

  configCache = { at: now, target: databaseIdentity(env), monitors: rows };
  return configCache.monitors;
}

/** Uncached storage rows, including paused monitors, for authenticated management views. / 供认证管理界面使用的未缓存记录，包含已暂停的监控。 */
export async function loadAllMonitors(env: Env): Promise<Monitor[]> {
  const db = getDB(env);
  return db.query<Monitor>(monitorSQL[db.type].listAll);
}

export async function loadPublicMonitors(env: Env): Promise<Monitor[]> {
  const monitors = await getDB(env).query<Monitor>('SELECT * FROM monitors WHERE active=1 AND is_public=1 ORDER BY created_at');
  const pending = await pendingExternalMonitors(env, monitors);
  return monitors.filter(m => !pending.has(m.id));
}

export async function loadPublicMonitorById(env: Env, id: string): Promise<Monitor | null> {
  const db = getDB(env);
  const row = await db.queryOne<Monitor>(monitorSQL[db.type].publicActiveById, [id]);
  return publicMonitorIfReady(env, row);
}

export async function loadPublicMonitorByNumId(env: Env, numId: number, options?: { type?: MonitorType }): Promise<Monitor | null> {
  const db = getDB(env);
  const row = await db.queryOne<Monitor>(monitorSQL[db.type].publicActiveByNumId, [numId]);
  if (!row || options?.type && row.type !== options.type) return null;
  return publicMonitorIfReady(env, row);
}

async function publicMonitorIfReady(env: Env, row: Monitor | null): Promise<Monitor | null> {
  if (!row) return null;
  const db = getDB(env);
  if (row.type === 'agent') {
    if (!row.agent_id) return null;
    const report = await db.queryOne<{ ok: number }>(
      `SELECT 1 AS ok FROM machine_live WHERE agent_id = ${db.type === 'postgres' ? '$1' : '?'} AND reported_at IS NOT NULL LIMIT 1`,
      [row.agent_id],
    );
    if (!report) return null;
  } else if (row.type === 'push') {
    const heartbeat = await db.queryOne<{ ok: number }>(
      `SELECT 1 AS ok FROM push_heartbeats WHERE monitor_id = ${db.type === 'postgres' ? '$1' : '?'} LIMIT 1`,
      [row.id],
    );
    if (!heartbeat) {
      const history = await loadHeartbeats(env, [row.id]);
      if (!history.get(row.id)?.some(point => point.up !== 4)) return null;
    }
  }
  return row;
}

export async function pendingExternalMonitors(env: Env, monitors: Monitor[]): Promise<Set<string>> {
  const pending = new Set<string>();
  const agents = monitors.filter(m => m.type === 'agent');
  if (agents.length) {
    const reports = await getDB(env).query<{ agent_id: string }>('SELECT agent_id FROM machine_live WHERE reported_at IS NOT NULL');
    const ready = new Set(reports.map(row => row.agent_id));
    for (const m of agents) if (!ready.has(m.agent_id ?? '')) pending.add(m.id);
  }
  const pushes = monitors.filter(m => m.type === 'push');
  if (pushes.length) {
    const [received, history] = await Promise.all([loadPushHeartbeats(env), loadHeartbeats(env, pushes.map(m => m.id))]);
    for (const m of pushes) if (!received.has(m.id) && !history.get(m.id)?.some(point => point.up !== 4)) pending.add(m.id);
  }
  return pending;
}

/** One row holds the live status for every monitor. / 一行保存所有监控的实时状态。 */
export async function loadLive(env: Env): Promise<LiveState> {
  const now = Date.now();
  if (liveCache && liveCache.target === databaseIdentity(env) && now - liveCache.at < LIVE_TTL_MS) return liveCache.state;
  return loadLiveFresh(env);
}

/** Bypass the isolate cache when scheduling checks from observation timestamps. / 按观测时间安排检查时绕过 isolate 缓存。 */
export async function loadLiveFresh(env: Env): Promise<LiveState> {
  const db = getDB(env);
  const row = await db.queryOne<{ json: string }>(liveStateSQL[db.type].read, ['all']);

  const state = row ? parseLiveState(row.json) : {};
  liveCache = { at: Date.now(), target: databaseIdentity(env), state };
  return state;
}

/** Read daily history in chunks of at most 80 monitor IDs. / 分批读取每日历史，每批最多 80 个监控 ID。 */
export async function loadUptime(
  env: Env,
  ids: string[],
): Promise<Map<string, DayStat[]>> {
  const out = new Map<string, DayStat[]>();
  if (ids.length === 0) return out;

  const db = getDB(env);
  for (let offset = 0; offset < ids.length; offset += 80) {
    const batch = ids.slice(offset, offset + 80);
    const placeholders = batch.map(() => '?').join(',');
    const rows = await db.query<{ monitor_id: string; days_json: string }>(
      monitorSQL[db.type].uptimeForIds(placeholders),
      batch,
    );
    for (const row of rows) {
      out.set(row.monitor_id, parseDayStats(row.days_json));
    }
  }
  return out;
}

/** Merge one day into a monitor's history. One row read + one row written. / 将一天的数据合并进监控历史，读取一行并写入一行。 */
export async function upsertDay(
  env: Env,
  monitorId: string,
  day: DayStat,
): Promise<void> {
  const db = getDB(env);
  const row = await db.queryOne<{ days_json: string }>(
    monitorSQL[db.type].uptimeDaysForOne,
    [monitorId],
  );

  const existing = row ? parseDayStats(row.days_json) : [];

  const preserved = mergeDayObservation(existing.find(entry => entry.d === day.d), day);
  const retentionDays = await readSetting(env, 'retention.availabilityDays');
  const merged = mergeDay(existing, preserved).slice(-retentionDays);
  const now = Math.floor(Date.now() / 1000);

  if (JSON.stringify(merged) !== JSON.stringify(existing)) {
    await db.execute(monitorSQL[db.type].uptimeUpsert, [monitorId, JSON.stringify(merged), now]);
  }
}

export function expandHeartbeatHistory(entry: LiveState[string] | undefined, transitions: RingHeartbeat[]): RingHeartbeat[] {
  const changes = [...transitions].sort((a, b) => a.t - b.t);
  const times = entry?.recent_checks?.length ? entry.recent_checks : changes.map(point => point.t);
  const recent = times.length ? [...new Set(times)].sort((a, b) => a - b).slice(-RING_SIZE) : [];
  const points: RingHeartbeat[] = [];
  let cursor = -1;
  for (const t of recent) {
    while (cursor + 1 < changes.length && changes[cursor + 1].t <= t) cursor++;
    const change = changes[cursor];
    const latest = entry?.recent_observation?.t === t ? entry.recent_observation : undefined;
    if (!latest && !change) continue;
    points.push({ t, up: latest ? latest.up : change.up,
      ms: latest ? latest.ms : change.t === t ? change.ms : null });
  }
  return points;
}

export async function loadHeartbeats(env: Env, ids: string[], state?: LiveState): Promise<Map<string, RingHeartbeat[]>> {
  if (!ids.length) return new Map();
  const [changes, live] = await Promise.all([loadHeartbeatTransitions(env, ids), state ? Promise.resolve(state) : loadLive(env)]);
  return new Map(ids.map(id => [id, expandHeartbeatHistory(live[id], changes.get(id) ?? [])]));
}

/** Read recent history in chunks of at most 80 IDs; each monitor stores its ring in one row. / 分批读取近期历史，每批最多 80 个 ID；每个监控用一行保存环形数据。 */
async function loadHeartbeatTransitions(
  env: Env,
  ids: string[],
): Promise<Map<string, RingHeartbeat[]>> {
  const out = new Map<string, RingHeartbeat[]>();
  if (ids.length === 0) return out;

  const db = getDB(env);
  for (let offset = 0; offset < ids.length; offset += 80) {
    const batch = ids.slice(offset, offset + 80);
    const placeholders = batch.map(() => '?').join(',');
    const rows = await db.query<{ id: string; json: string }>(
      heartbeatSQL[db.type].ringForIds(placeholders),
      batch,
    );
    for (const row of rows) {
      out.set(row.id, parseHeartbeatRing(row.json));
    }
  }
  return out;
}

/** Append observations for affected monitors and trim each ring before writing. / 为受影响的监控追加观测值，并在写入前裁剪各环形缓冲区。 */
export async function saveHeartbeats(
  env: Env,
  fresh: Map<string, RingHeartbeat>,
): Promise<void> {
  const writes = await prepareHeartbeatWrites(env, fresh);
  if (writes.length === 0) return;
  await getDB(env).commit(writes);
}

export async function prepareHeartbeatWrites(
  env: Env,
  fresh: Map<string, RingHeartbeat>,
  previous?: LiveState,
): Promise<{ sql: string; params: unknown[] }[]> {
  if (previous) fresh = new Map([...fresh].filter(([id, hb]) => !previous[id]?.recent_checks?.length || (previous[id].recent_observation?.up ?? previous[id].st) !== hb.up));
  if (fresh.size === 0) return [];

  const ids = [...fresh.keys()];
  const existing = await loadHeartbeatTransitions(env, ids);
  const now = Math.floor(Date.now() / 1000);

  const db = getDB(env);
  const statements: { sql: string; params: unknown[] }[] = [];
  for (const [id, hb] of fresh) {
    const prev = existing.get(id) ?? [];
    const merged = mergeHeartbeatRing(prev, hb);
    statements.push({
      sql: heartbeatSQL[db.type].ringUpsert,
      params: [id, JSON.stringify(merged), now],
    });
  }
  return statements;
}

export async function prepareAvailabilityDayWrites(
  env: Env,
  completed: Map<string, DayStat>,
  now: number,
): Promise<{ sql: string; params: unknown[] }[]> {
  if (completed.size === 0) return [];
  const db = getDB(env);
  const retentionDays = await readSetting(env, 'retention.availabilityDays');
  const ids = [...completed.keys()];
  const existing = new Map<string, DayStat[]>();
  for (let offset = 0; offset < ids.length; offset += 80) {
    const batch = ids.slice(offset, offset + 80);
    const placeholders = batch.map(() => '?').join(',');
    const rows = await db.query<{ monitor_id: string; days_json: string }>(
      monitorSQL[db.type].uptimeForIds(placeholders), batch,
    );
    for (const row of rows) {
      existing.set(row.monitor_id, parseDayStats(row.days_json));
    }
  }
  return [...completed].map(([monitorId, day]) => {
    const days = existing.get(monitorId) ?? [];
    const previous = days.find((entry) => entry.d === day.d);
    const merged = mergeDay(days, mergeDayObservation(previous, day)).slice(-retentionDays);
    return { sql: monitorSQL[db.type].uptimeUpsert, params: [monitorId, JSON.stringify(merged), now] };
  });
}

function mergeHeartbeatRing(previous: RingHeartbeat[], heartbeat: RingHeartbeat): RingHeartbeat[] {
  return [...previous.filter((point) => point.t !== heartbeat.t), heartbeat].slice(-RING_SIZE);
}

export async function loadPushHeartbeats(
  env: Env,
): Promise<Map<string, PushHeartbeat>> {
  const out = new Map<string, PushHeartbeat>();

  const db = getDB(env);
  const rows = await db.query<{
    monitor_id: string; ts: number; status: number; msg: string; ping: number;
  }>(heartbeatSQL[db.type].pushAll);

  for (const row of rows) {
    out.set(row.monitor_id, {
      ts: row.ts,
      status: row.status,
      msg: row.msg,
      ping: row.ping,
    });
  }
  return out;
}

/** Read telemetry from the adapter instance that executed the query. / 从执行查询的适配器实例读取遥测数据。 */
export function lastD1Meta(db: unknown): D1Meta | undefined {
  return db instanceof D1Adapter ? db.lastMeta : undefined;
}

/** Log query row counts and duration for development profiling. / 记录查询行数和耗时，供开发时分析性能。 */
export function logMeta(label: string, meta: D1Meta | undefined): void {
  if (!meta) return;
  const { rows_read, rows_written, duration } = meta;
  console.log(
    JSON.stringify({ label, rows_read, rows_written, ms: Number(duration?.toFixed?.(2) ?? duration) }),
  );
}
