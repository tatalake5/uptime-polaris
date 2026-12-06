import type { Agent, Env } from '../../types';
import { getDB } from '../db/factory';
import { databaseIdentity } from '../db/setup-control';

const AGENT_TOKEN_CACHE_TTL_MS = 30_000;
interface AgentTokenCacheEntry { at: number; agent: Agent }
let d1AgentTokenCache = new WeakMap<D1Database, Map<string, AgentTokenCacheEntry>>();
const postgresAgentTokenCache = new Map<string, Map<string, AgentTokenCacheEntry>>();

export function invalidateAgentTokenCache(env?: Env, filter?: { id?: string; token?: string }): void {
  if (!env) {
    d1AgentTokenCache = new WeakMap<D1Database, Map<string, AgentTokenCacheEntry>>();
    postgresAgentTokenCache.clear();
    return;
  }
  const target = databaseIdentity(env);
  if (!filter) {
    if (typeof target === 'string') postgresAgentTokenCache.delete(target);
    else d1AgentTokenCache.delete(target);
    return;
  }
  const cache = typeof target === 'string' ? postgresAgentTokenCache.get(target) : d1AgentTokenCache.get(target);
  if (!cache) return;
  if (filter.token !== undefined) cache.delete(filter.token);
  if (filter.id !== undefined) {
    for (const [token, entry] of cache) {
      if (entry.agent.id === filter.id) cache.delete(token);
    }
  }
}

export async function findAgentByToken(env: Env, token: string): Promise<Agent | null> {
  if (!token) return null;
  const target = databaseIdentity(env), now = Date.now();
  let cache = typeof target === 'string' ? postgresAgentTokenCache.get(target) : d1AgentTokenCache.get(target);
  if (!cache) {
    cache = new Map<string, AgentTokenCacheEntry>();
    if (typeof target === 'string') postgresAgentTokenCache.set(target, cache);
    else d1AgentTokenCache.set(target, cache);
  }
  const cached = cache.get(token);
  if (cached && now - cached.at < AGENT_TOKEN_CACHE_TTL_MS) return { ...cached.agent };
  cache.delete(token);
  const db = getDB(env);
  const agent = await db.queryOne<Agent>(`SELECT * FROM agents WHERE token=${db.type === 'postgres' ? '$1' : '?'}`, [token]);
  if (!agent) return null;
  cache.set(token, { at: now, agent });
  return { ...agent };
}

export async function findAgent(env: Env, id: string): Promise<Agent | null> {
  const db = getDB(env);
  return db.queryOne<Agent>(`SELECT * FROM agents WHERE id=${db.type === 'postgres' ? '$1' : '?'}`, [id]);
}

export async function deleteAgent(env: Env, id: string): Promise<'deleted' | 'missing' | 'in_use'> {
  const db = getDB(env);
  if (!await findAgent(env, id)) return 'missing';
  const references = await db.queryOne(`SELECT id FROM monitors WHERE agent_id=${db.type === 'postgres' ? '$1' : '?'} LIMIT 1`, [id]);
  if (references) return 'in_use';
  const param = db.type === 'postgres' ? '$1' : '?';
  try {
    await db.commit([
      { sql: `DELETE FROM agents WHERE id=${param}`, params: [id] },
      { sql: `DELETE FROM agent_commands WHERE agent_id=${param}`, params: [id] },
      { sql: `DELETE FROM agent_probe_jobs WHERE agent_id=${param}`, params: [id] },
    ]);
  } catch (error) {
    if (/foreign key/i.test(String(error))) return 'in_use';
    throw error;
  }
  invalidateAgentTokenCache(env, { id });
  return 'deleted';
}
