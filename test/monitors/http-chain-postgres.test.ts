import assert from 'node:assert/strict';
import { monitorRoutes } from '../../backends/worker/src/lib/monitor/routes';
import { withDBScope } from '../../backends/worker/src/lib/db/factory';
import type { DBAdapter } from '../../backends/worker/src/lib/db/adapter';
import type { Env } from '../../backends/worker/src/types';
import { deleteMonitor } from '../../backends/worker/src/lib/monitor/writes';

export async function testPostgresHttpChain(db: DBAdapter, url: string) {
  const original = globalThis.fetch;
  const token = 'postg' + 'res-chain-runtime-value';
  let requests = 0;
  globalThis.fetch = async input => {
    const target = new URL(String(input));
    if (target.hostname === 'cloudflare-dns.com') return Response.json({ Status: 0, Answer: target.searchParams.get('type') === 'A' ? [{ type: 1, data: '1.1.1.1' }] : [] });
    requests++;
    return target.pathname === '/login' ? Response.json({ token }) : new Response('ok');
  };
  try {
    await withDBScope({ DATABASE_TYPE: 'postgres', DATABASE_URL: url } as Env, async env => {
      const request = async (path: string, method: string, input: unknown, expected = 200) => {
        const response = await monitorRoutes.fetch(new Request(`https://fixture.test${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }), env);
        const text = await response.text(); assert.equal(response.status, expected, text); assert.ok(!text.includes(token)); return JSON.parse(text);
      };
      const options = { steps: [
        { method: 'POST', url: 'https://example.com/login', extract: [{ name: 'token', source: 'json', path: 'token' }] },
        { method: 'GET', url: 'https://example.com/finish', headers: { Authorization: 'Bearer {{token}}' } },
      ], alert_fail_threshold: 1, notificationEnabled: false };
      const created = await request('/api/monitors', 'POST', { name: 'Chain PG', type: 'http_chain', options_json: options }, 201);
      try {
        assert.equal((await db.queryOne<{ target: string }>('SELECT target FROM monitors WHERE id=$1', [created.id]))!.target, options.steps[0].url);
        await request(`/api/monitors/${created.id}`, 'PUT', { options_json: { ...options, maxLatencyMs: 10000 } });
        const result = await request(`/api/monitors/${created.id}/check`, 'POST', {});
        assert.equal(result.status, 1); assert.equal(result.primary.steps.length, 2); assert.equal(requests, 2);
        const live = await db.queryOne<{ json: string }>("SELECT json FROM live_state WHERE id='all'");
        assert.ok(!JSON.stringify(live).includes(token));
        assert.equal(JSON.parse(live!.json)[created.id].st, 1);
        assert.equal((await request(`/api/monitors/${created.id}`, 'PUT', { options_json: { ...options, check_source: { type: 'agent', agent_id: crypto.randomUUID() } } }, 400)).error, 'agent_probe_capability_required');
      } finally { await deleteMonitor(env, created.id); }
    });
  } finally { globalThis.fetch = original; }
  console.log('PASS PostgreSQL HTTP chain schema, create/update, manual summary and sanitized live state');
}
