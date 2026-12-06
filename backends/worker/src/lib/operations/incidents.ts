import { Hono } from 'hono';
import { INCIDENT_STATUSES, validateIncident, type Incident, type IncidentInput, type IncidentMode, type IncidentUpdate } from '../../../../../shared/status-operations';
import type { Env } from '../../types';
import { getDB } from '../db/factory';
import type { DBAdapter } from '../db/adapter';
import { pageMonitors, requestPage } from '../presentation/context';
import { invalidateVisibilityRevisionCache, visibilityRevisionWrite } from '../public/cache';
import { readBoundedBody } from '../http/binary';

interface IncidentRow extends Omit<Incident, 'is_public' | 'monitor_ids' | 'updates'> { is_public: number; monitor_ids: string }
export const incidentSQL = (db: DBAdapter, query: string): string => { let n = 0; return db.type === 'postgres' ? query.replace(/\?/g, () => '$' + ++n) : query; };
export async function incidentList(db: DBAdapter, publicOnly = false): Promise<Incident[]> {
  const rows = await db.query<IncidentRow>(`SELECT * FROM incidents${publicOnly ? ' WHERE is_public=1' : ''} ORDER BY updated_at DESC,id`);
  const updates = await db.query<IncidentUpdate>(`SELECT u.* FROM incident_updates u JOIN incidents i ON i.id=u.incident_id${publicOnly ? ' WHERE i.is_public=1' : ''} ORDER BY u.created_at,u.id`);
  const byId = new Map<string, IncidentUpdate[]>();
  for (const u of updates) { const list = byId.get(u.incident_id) ?? []; list.push({ ...u, created_at: Number(u.created_at) }); byId.set(u.incident_id, list); }
  return rows.map(row => ({ ...row, is_public: row.is_public === 1, monitor_ids: JSON.parse(row.monitor_ids), created_at: Number(row.created_at), updated_at: Number(row.updated_at), resolved_at: row.resolved_at === null ? null : Number(row.resolved_at), updates: byId.get(row.id) ?? [] }));
}
export async function publicIncidents(env: Env, request: Request) {
  const page = await requestPage(env, request);
  if (!page.enabled || !page.configured || page.kind !== 'monitor') return null;
  const visible = new Map((await pageMonitors(env, request)).map(m => [m.id, { id: m.id, num_id: m.num_id, name: m.name }]));
  return (await incidentList(getDB(env), true)).map(i => ({ ...i, monitor_ids: i.monitor_ids.filter(id => visible.has(id)), monitors: i.monitor_ids.flatMap(id => visible.has(id) ? [visible.get(id)!] : []) }));
}
export const incidentRoutes = new Hono<{ Bindings: Env }>();
incidentRoutes.onError(() => Response.json({ error: 'database_unavailable' }, { status: 503, headers: { 'cache-control': 'private, no-store' } }));
incidentRoutes.get('/api/admin/incidents', async c => {
  const status = c.req.query('status'), visibility = c.req.query('is_public');
  if (status !== undefined && !INCIDENT_STATUSES.includes(status as Incident['status'])) return c.json({ error: 'invalid_incident_status' }, 400);
  if (visibility !== undefined && visibility !== 'true' && visibility !== 'false') return c.json({ error: 'invalid_incident_visibility' }, 400);
  return c.json({ incidents: (await incidentList(getDB(c.env))).filter(i => (status === undefined || i.status === status) && (visibility === undefined || i.is_public === (visibility === 'true'))) });
});
incidentRoutes.get('/api/admin/incidents/:id', async c => {
  const row = (await incidentList(getDB(c.env))).find(i => i.id === c.req.param('id'));
  return row ? c.json({ incident: row }) : c.json({ error: 'not_found' }, 404);
});
for (const mode of ['create', 'patch', 'update'] as IncidentMode[]) {
  const path = mode === 'create' ? '/api/admin/incidents' : '/api/admin/incidents/:id' + (mode === 'update' ? '/updates' : '');
  incidentRoutes.on(mode === 'patch' ? 'PATCH' : 'POST', path, async c => {
    let input: unknown;
    try { input = JSON.parse(new TextDecoder().decode(await readBoundedBody(c.req.raw.body, 65536))); }
    catch { return c.json({ error: 'invalid_request' }, 400); }
    const error = validateIncident(input, mode);
    if (error) return c.json({ error }, 400);
    const data = input as IncidentInput, db = getDB(c.env), sql = (q: string) => incidentSQL(db, q);
    const id = mode === 'create' ? crypto.randomUUID() : c.req.param('id')!;
    if (mode !== 'create' && !await db.queryOne(sql('SELECT id FROM incidents WHERE id=?'), [id])) return c.json({ error: 'not_found' }, 404);
    for (const monitor of data.monitor_ids ?? []) if (!await db.queryOne(sql('SELECT id FROM monitors WHERE id=?'), [monitor])) return c.json({ error: 'invalid_incident_monitors' }, 400);
    const now = Math.floor(Date.now() / 1000), status = data.status ?? 'investigating';
    const writes: { sql: string; params?: unknown[] }[] = [];
    if (mode === 'create') writes.push({ sql: sql('INSERT INTO incidents(id,title,status,impact,is_public,monitor_ids,created_at,updated_at,resolved_at) VALUES(?,?,?,?,?,?,?,?,?)'), params: [id, data.title, status, data.impact ?? 'minor', data.is_public ? 1 : 0, JSON.stringify(data.monitor_ids ?? []), now, now, status === 'resolved' ? now : null] });
    else if (mode === 'patch') {
      const keys = Object.keys(data) as (keyof IncidentInput)[];
      const params = keys.map(k => k === 'monitor_ids' ? JSON.stringify(data[k]) : k === 'is_public' ? data[k] ? 1 : 0 : data[k]);
      writes.push({ sql: sql(`UPDATE incidents SET ${keys.map(k => k + '=?').join(',')},updated_at=${db.type === 'postgres' ? 'GREATEST' : 'MAX'}(updated_at,?) WHERE id=?`), params: [...params, now, id] });
    } else writes.push({ sql: sql(`UPDATE incidents SET status=?,updated_at=${db.type === 'postgres' ? 'GREATEST' : 'MAX'}(updated_at,?),resolved_at=? WHERE id=?`), params: [status, now, status === 'resolved' ? now : null, id] });
    if (mode !== 'patch') {
      const sequence = db.type === 'postgres' ? "LPAD(CAST((SELECT COUNT(*)+1 FROM incident_updates WHERE incident_id=incidents.id) AS TEXT),10,'0')" : "printf('%010d',(SELECT COUNT(*)+1 FROM incident_updates WHERE incident_id=incidents.id))";
      writes.push({ sql: sql(`INSERT INTO incident_updates(id,incident_id,status,message,created_at) SELECT id || '-' || ${sequence},id,?,?,updated_at FROM incidents WHERE id=?`), params: [status, data.message, id] });
    }
    writes.push(visibilityRevisionWrite(now, db.type === 'postgres'));
    const counts = await db.commit(writes);
    invalidateVisibilityRevisionCache(c.env);
    if (!counts[0]) return c.json({ error: 'not_found' }, 404);
    const row = (await incidentList(db)).find(i => i.id === id);
    if (!row) return c.json({ error: 'not_found' }, 404);
    return c.json({ incident: row }, mode === 'patch' ? 200 : 201);
  });
}
incidentRoutes.delete('/api/admin/incidents/:id', async c => {
  const db = getDB(c.env);
  const counts = await db.commit([{ sql: incidentSQL(db, 'DELETE FROM incidents WHERE id=?'), params: [c.req.param('id')] }, visibilityRevisionWrite(Math.floor(Date.now()/1000), db.type === 'postgres')]);
  invalidateVisibilityRevisionCache(c.env);
  return counts[0] ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
});
