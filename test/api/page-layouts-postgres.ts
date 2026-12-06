import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import postgres from 'postgres';
import { Miniflare } from 'miniflare';
import { api } from '../../backends/worker/src/api';
import type { Env } from '../../backends/worker/src/types';
import { pageLayoutApiScenario, presentationLayoutScenario, layoutToken } from './page-layout-scenario.mjs';

const base = process.env.POLARIS_TEST_POSTGRES_URL!;
assert.equal(new URL(base).hostname, '127.0.0.1');
const admin = postgres(base, { max: 1 });
const name = `worker_layouts_${crypto.randomUUID().replaceAll('-', '')}`;
const mf = new Miniflare({ modules: true, script: 'export default {fetch(){return new Response("fixture")}}', compatibilityDate: '2025-01-01', kvNamespaces: { CONFIG: 'layout-postgres-config' } });
try {
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(base); url.pathname = '/' + name;
  const sql = postgres(url.toString(), { max: 1 });
  try {
    for (const file of readdirSync('database/schema/postgres').filter(file => file.endsWith('.postgres.sql')).sort()) {
      await sql.unsafe(readFileSync(`database/schema/postgres/${file}`, 'utf8'));
      await sql`INSERT INTO schema_migrations(name,applied_at) VALUES(${file},${Math.floor(Date.now()/1000)})`;
    }
    const kv = await mf.getKVNamespace('CONFIG');
    const env = { DATABASE_TYPE: 'postgres', DATABASE_URL: url.toString(), ADMIN_TOKEN: layoutToken, CONFIG: kv } as unknown as Env;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil(promise: Promise<unknown>) { pending.push(promise); }, passThroughOnException() {} } as ExecutionContext;
    const request = async (path: string, init?: RequestInit) => {
      const response = await api.fetch(new Request('https://layout.test' + path, init), env, ctx);
      await Promise.all(pending.splice(0));
      return response;
    };
    await pageLayoutApiScenario(request, () => kv.get('admin_panel_layouts', 'json'));
    await presentationLayoutScenario(request);
    console.log('PASS Worker PostgreSQL panel layouts and presentation API');
  } finally { await sql.end(); }
} finally {
  await mf.dispose();
  await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.end();
}
