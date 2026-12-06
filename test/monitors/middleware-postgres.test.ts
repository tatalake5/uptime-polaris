import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { monitorRoutes } from '../../backends/worker/src/lib/monitor/routes';
import { withDBScope } from '../../backends/worker/src/lib/db/factory';
import type { DBAdapter } from '../../backends/worker/src/lib/db/adapter';
import type { Env } from '../../backends/worker/src/types';
import { MIDDLEWARE_TYPES } from '../../shared/middleware';

export async function testPostgresMiddleware(db: DBAdapter, url: string) {
  const migration = readFileSync('database/schema/postgres/0041_middleware.postgres.sql', 'utf8');
  await db.execute(migration);
  await db.execute(migration);
  await withDBScope({ DATABASE_TYPE: 'postgres', DATABASE_URL: url } as Env, async env => {
    for (const type of MIDDLEWARE_TYPES) {
      const id = crypto.randomUUID();
      const secret = 'orchid/probe+value';
      const input = { name: 'Middleware', type, target: 'example.com:1234', options_json: JSON.stringify({ password: secret }) };
      await db.execute('INSERT INTO monitors(id,name,type,target,options_json,created_at,updated_at) VALUES($1,$2,$3,$4,$5,1,1)', [id, input.name, type, input.target, input.options_json]);
      try {
        for (const [method, path, body] of [
          ['POST', '/api/monitors', input], ['PUT', `/api/monitors/${id}`, {}],
          ['POST', '/api/monitors/check', input], ['POST', `/api/monitors/${id}/check`, {}],
        ] as const) {
          const response = await monitorRoutes.fetch(new Request(`https://fixture.test${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env);
          assert.equal(response.status, 400); assert.equal((await response.json() as { error: string }).error, 'monitor_type_unsupported');
        }
        const response = await monitorRoutes.fetch(new Request(`https://fixture.test/api/monitors/${id}`), env);
        assert.equal(response.status, 200);
        const detail = await response.json() as { monitor: { hasPassword: boolean } };
        assert.equal(detail.monitor.hasPassword, true); assert.ok(!JSON.stringify(detail).includes(secret));
      } finally { await db.execute('DELETE FROM monitors WHERE id=$1', [id]); }
    }
  });
  console.log('PASS PostgreSQL middleware CHECK, repeat migration, rejection and credential redaction');
}
