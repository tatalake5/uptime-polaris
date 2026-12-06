import {
  defaultPresentation,
  parsePresentation,
  type PageKind,
  type PageSettings,
  type PageView,
  type PresentationConfig,
  type PresentationState,
} from '../../../../../shared/presentation';
import { resolveBuiltinPageView } from '../../../../../shared/builtin-theme';
import type { Env } from '../../types';
import { getDB } from '../db/factory';
import { databaseIdentity } from '../db/setup-control';
import { invalidateVisibilityRevisionCache, visibilityRevisionWrite } from '../public/cache';
import { publicPathKind } from '../../../../../shared/public-page-paths';

const CACHE_TTL_MS = 30_000;
interface PresentationCacheEntry { at: number; state: PresentationState }
let d1Cache = new WeakMap<D1Database, PresentationCacheEntry>();
const postgresCache = new Map<string, PresentationCacheEntry>();

export function invalidatePresentationCache(env?: Env): void {
  if (!env) {
    d1Cache = new WeakMap<D1Database, PresentationCacheEntry>();
    postgresCache.clear();
    return;
  }
  const target = databaseIdentity(env);
  if (typeof target === 'string') postgresCache.delete(target);
  else d1Cache.delete(target);
}

export async function loadPresentation(env: Env): Promise<PresentationState> {
  const target = databaseIdentity(env), now = Date.now();
  const cached = typeof target === 'string' ? postgresCache.get(target) : d1Cache.get(target);
  if (cached && now - cached.at < CACHE_TTL_MS) return structuredClone(cached.state);
  const row = await getDB(env).queryOne<{
    config_json: string;
    revision: string;
  }>("SELECT config_json,revision FROM presentation_state WHERE id='main'");
  const config = row ? parsePresentation(JSON.parse(row.config_json)) : defaultPresentation();
  const revision = row ? row.revision : 'initial';
  if (!config || typeof revision !== 'string' || !revision) throw new Error('invalid_presentation');
  const state = { config, revision };
  const entry = { at: now, state };
  if (typeof target === 'string') postgresCache.set(target, entry);
  else d1Cache.set(target, entry);
  return structuredClone(state);
}
export async function savePresentation(
  env: Env,
  config: PresentationConfig,
  revision: string,
): Promise<boolean> {
  const db = getDB(env),
    now = Math.floor(Date.now() / 1000),
    next = crypto.randomUUID();
  const params: unknown[] = [JSON.stringify(config), next, now, revision];
  const checks = Object.values(config.pages).flatMap((page) => {
    if (!page.theme) return [];
    params.push(page.theme.short, page.theme.version);
    const arg = (n: number) => (db.type === 'postgres' ? `$${n}` : `?${n}`);
    return [
      `EXISTS (SELECT 1 FROM themes t JOIN theme_versions v ON v.id=t.id WHERE t.deleting=0 AND t.short=${arg(params.length - 1)} AND v.version=${arg(params.length)})`,
    ];
  });
  const exists = checks.join(' AND ') || '1=1';
  const sql =
    db.type === 'postgres'
      ? `INSERT INTO presentation_state(id,config_json,revision,updated_at) SELECT 'main',$1,$2,$3 WHERE ${exists} ON CONFLICT(id) DO UPDATE SET config_json=excluded.config_json,revision=excluded.revision,updated_at=excluded.updated_at WHERE presentation_state.revision=$4`
      : `INSERT INTO presentation_state(id,config_json,revision,updated_at) SELECT 'main',?1,?2,?3 WHERE ${exists} ON CONFLICT(id) DO UPDATE SET config_json=excluded.config_json,revision=excluded.revision,updated_at=excluded.updated_at WHERE presentation_state.revision=?4`;
  const writes = [
    { sql, params },
    visibilityRevisionWrite(now, db.type === 'postgres'),
  ];
  if (db.type === 'postgres')
    writes.unshift({
      sql: "SELECT pg_advisory_xact_lock(hashtext('polaris-presentation-theme'))",
      params: [],
    });
  const changes = await db.commit(writes);
  invalidateVisibilityRevisionCache(env);
  invalidatePresentationCache(env);
  return changes[db.type === 'postgres' ? 1 : 0] === 1;
}
export async function agentPresentationEnabled(env: Env): Promise<boolean> {
  return (await loadPresentation(env)).config.agentEnabled;
}
export interface PageContext {
  kind: PageKind;
  page: PageSettings & PageView;
  enabled: boolean;
  configured: boolean;
  config: PresentationConfig;
  revision: string;
  preview: boolean;
}
export async function resolvePage(
  env: Env,
  url: URL,
  preview?: PageKind,
): Promise<PageContext> {
  const { config, revision } = await loadPresentation(env);
  const domains = config.agentEnabled || config.aiEnabled ? config.domains : [];
  const domain = domains.find(
    (entry) => entry.hostname === url.hostname.toLowerCase().replace(/\.$/, ''),
  );
  const view = url.searchParams.get('view');
  const explicit = publicPathKind(url.pathname) ?? (view === 'ai' || view === 'agent' ? view : null);
  const kind = preview ?? explicit ?? domain?.page ?? 'monitor';
  return {
    kind,
    page: resolveBuiltinPageView(kind, config.pages[kind]),
    enabled: kind === 'ai' ? config.aiEnabled : !!preview || kind !== 'agent' || config.agentEnabled,
    configured: true,
    config,
    revision,
    preview: !!preview,
  };
}
