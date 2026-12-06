import { billingDue, dualStack, hostConfig, trafficCycle, trafficView, type TrafficState } from '../../../../../shared/host-monitor';
import type { Env } from '../../types';
import { getDB } from '../db/factory';
import type { DBAdapter } from '../db/adapter';
import { prepareNotificationOutbox } from '../notification/dispatch';
import { alertsSuppressed } from '../settings/maintenance';
import type { NotifyEvent } from '../notification/message';

export function hostSQL(db: DBAdapter, sql: string): string {
  let index = 0;
  return db.type === 'postgres' ? sql.replace(/\?/g, () => `$${++index}`) : sql;
}
export async function trafficWrite(db: DBAdapter, id: string, observed: number, tx: number, rx: number) {
  if (!Number.isInteger(tx) || !Number.isInteger(rx) || tx < 0 || rx < 0) return [];
  const agent = await db.queryOne<{ traffic_reset_day: number }>(hostSQL(db, 'SELECT traffic_reset_day FROM agents WHERE id=?'), [id]);
  if (!agent) return [];
  const day = Number(agent.traffic_reset_day), cycle = trafficCycle(observed, day);
  return [{ sql: hostSQL(db, `INSERT INTO agent_traffic_state (agent_id,cycle_start,cycle_end,reset_day,last_observed_at,last_tx,last_rx,tx_bytes,rx_bytes)
    SELECT ?,?,?,?,?,?,?,0,0 WHERE EXISTS (SELECT 1 FROM agents a LEFT JOIN machine_live m ON m.agent_id=a.id WHERE a.id=? AND a.active=1 AND (m.reported_at IS NULL OR m.reported_at<?))
    ON CONFLICT(agent_id) DO UPDATE SET
    tx_bytes=(CASE WHEN agent_traffic_state.cycle_start=excluded.cycle_start AND agent_traffic_state.reset_day=excluded.reset_day THEN agent_traffic_state.tx_bytes ELSE 0 END)+CASE WHEN excluded.last_tx>=agent_traffic_state.last_tx THEN excluded.last_tx-agent_traffic_state.last_tx ELSE excluded.last_tx END,
    rx_bytes=(CASE WHEN agent_traffic_state.cycle_start=excluded.cycle_start AND agent_traffic_state.reset_day=excluded.reset_day THEN agent_traffic_state.rx_bytes ELSE 0 END)+CASE WHEN excluded.last_rx>=agent_traffic_state.last_rx THEN excluded.last_rx-agent_traffic_state.last_rx ELSE excluded.last_rx END,
    cycle_start=excluded.cycle_start,cycle_end=excluded.cycle_end,reset_day=excluded.reset_day,
    last_observed_at=excluded.last_observed_at,last_tx=excluded.last_tx,last_rx=excluded.last_rx
    WHERE excluded.last_observed_at>agent_traffic_state.last_observed_at`), params: [id, cycle.start, cycle.end, day, observed, tx, rx, id, observed] }];
}
export async function hostViews(env: Env, rows: Record<string, unknown>[], now: number, publicView: boolean) {
  const db = getDB(env), states = await db.query<TrafficState & { agent_id: string }>('SELECT * FROM agent_traffic_state');
  return new Map(rows.map(row => {
    const config = hostConfig(row), flags = dualStack(row);
    const billing = !publicView ? config : config.billing_public ? {
      billing_public: true, billing_amount: config.billing_amount, billing_currency: config.billing_currency,
      billing_cycle: config.billing_cycle, billing_expires_at: config.billing_expires_at,
    } : { billing_public: false };
    return [String(row.id), { ...billing, has_ipv4: Number(row.has_ipv4) === 1 || flags.has_ipv4,
      has_ipv6: Number(row.has_ipv6) === 1 || flags.has_ipv6,
      ...trafficView(config, states.find(state => state.agent_id === row.id) ?? null, now) }];
  }));
}

export async function checkHostAlerts(env: Env, now: number): Promise<void> {
  if (env.AUTOMATIC_NOTIFICATIONS_DISABLED === 'true' || (await alertsSuppressed(env, new Date(now * 1000))).suppressed) return;
  const db = getDB(env), agents = await db.query<Record<string, unknown>>('SELECT * FROM agents WHERE active=1 AND ((billing_expires_at IS NOT NULL AND billing_auto_renew=0 AND billing_alert_days>0) OR (traffic_quota_bytes>0 AND traffic_alert_percent IS NOT NULL))');
  if (!agents.length) return;
  const views = await hostViews(env, agents, now, false);
  for (const agent of agents) {
    const config = hostConfig(agent), view = views.get(String(agent.id))!;
    const alerts: { key: string; message: string }[] = [];
    if (billingDue(config, now)) alerts.push({ key: `billing:${config.billing_expires_at}:${Math.floor(now / 86400)}`,
      message: `Billing expires at ${config.billing_expires_at}. ${config.billing_amount ?? '—'} ${config.billing_currency ?? 'USD'} (${config.billing_cycle ?? '—'}).` });
    if (config.traffic_alert_percent !== null && view.traffic_used_percent !== null && view.traffic_used_percent >= config.traffic_alert_percent) {
      alerts.push({ key: `traffic:${view.traffic_cycle_start}`, message: `Traffic usage ${view.traffic_used_percent.toFixed(2)}% (${view.traffic_used_bytes} / ${config.traffic_quota_bytes} bytes, ${config.traffic_quota_mode}); cycle ends ${view.traffic_cycle_end}.` });
    }
    for (const alert of alerts) {
      if (await db.queryOne(hostSQL(db, 'SELECT event_key FROM agent_host_alerts WHERE agent_id=? AND event_key=?'), [agent.id, alert.key])) continue;
      const event: NotifyEvent = { agentId: String(agent.id), eventKind: 'agent_resource', eventKey: alert.key,
        monitorName: String(agent.name), monitorTarget: String(agent.name), monitorType: 'agent', status: 2,
        message: alert.message, at: now, groupId: agent.group_id == null ? null : String(agent.group_id) };
      const writes = await prepareNotificationOutbox(env, [event], now);
      if (!writes.length) continue;
      // The claim and outbox share one transaction, including concurrent ticks.
      const claim = { sql: hostSQL(db, 'INSERT INTO agent_host_alerts(agent_id,event_key,created_at) VALUES (?,?,?)'), params: [agent.id, alert.key, now] };
      try { await db.commit([claim, ...writes]); }
      catch (error) {
        if (!await db.queryOne(hostSQL(db, 'SELECT event_key FROM agent_host_alerts WHERE agent_id=? AND event_key=?'), [agent.id, alert.key])) throw error;
      }
    }
  }
  await db.execute(hostSQL(db, 'DELETE FROM agent_host_alerts WHERE created_at<?'), [now - 400 * 86400]);
}
