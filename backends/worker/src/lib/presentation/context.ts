import type { MiddlewareHandler } from 'hono';
import type { Env, Monitor, MonitorType } from '../../types';
import type { PageKind } from '../../../../../shared/presentation';
import { currentUser } from '../auth/routes';
import { safeEqual } from '../auth/service';
import { loadPublicMonitorById, loadPublicMonitorByNumId, loadPublicMonitors } from '../monitor/store';
import { resolvePage, type PageContext } from './store';

const contexts = new WeakMap<Request, Promise<PageContext>>();
const monitorLookups = new WeakMap<Request, Map<string, Promise<Monitor | null>>>();
export function requestPage(env: Env, request: Request): Promise<PageContext> {
  let context = contexts.get(request);
  if (!context) { const url = new URL(request.url); if (/^\/api\/public\/agents(?:\/|$)/.test(url.pathname) && !url.searchParams.has("preview")) url.searchParams.set("view", "agent"); context = resolvePage(env,url); contexts.set(request,context); }
  return context;
}
export async function pageMonitors(env: Env, request: Request): Promise<Monitor[]> {
  const context = await requestPage(env,request);
  if (!context.enabled || !context.configured || context.kind !== 'monitor') return [];
  return loadPublicMonitors(env);
}

function cachedMonitor(request: Request, key: string, load: () => Promise<Monitor | null>): Promise<Monitor | null> {
  let lookups = monitorLookups.get(request);
  if (!lookups) {
    lookups = new Map();
    monitorLookups.set(request, lookups);
  }
  let monitor = lookups.get(key);
  if (!monitor) {
    monitor = load();
    lookups.set(key, monitor);
  }
  return monitor;
}

export async function pageMonitorById(env: Env, request: Request, id: string): Promise<Monitor | null> {
  const context = await requestPage(env, request);
  if (!context.enabled || !context.configured || context.kind !== 'monitor') return null;
  return cachedMonitor(request, `id:${id}`, () => loadPublicMonitorById(env, id));
}

export async function pageMonitorByNumId(env: Env, request: Request, numId: number, options?: { type?: MonitorType }): Promise<Monitor | null> {
  const context = await requestPage(env, request);
  if (!context.enabled || !context.configured || context.kind !== 'monitor') return null;
  return cachedMonitor(request, `numId:${numId}:${options?.type ?? ''}`, () => loadPublicMonitorByNumId(env, numId, options));
}

export const presentationScope: MiddlewareHandler<{ Bindings: Env }> = async (c,next) => {
  const url = new URL(c.req.url), path = url.pathname;
  const monitor = /^\/api\/(?:public\/(?:status(?:\/detail)?|monitors(?:\/[^/]+)?|agent\/detail\/[^/]+|monitor-icon)|recent\/[^/]+)$/.test(path);
  const agent = /^\/api\/public\/(?:servers(?:\/[^/]+)?|agents(?:\/[^/]+(?:\/latency)?)?)$/.test(path);
  const ai = path === '/api/public/ai/models' || path.startsWith('/api/public/ai/models/');
  const subscriptions = path.startsWith('/api/public/subscriptions/');
  if (subscriptions) c.header('cache-control','private, no-store');
  const config = path === '/api/public/config' || path === '/api/public/theme';
  const operations = path.startsWith('/api/public/badge/') || path === '/api/public/incidents' || path === '/api/public/feed.rss' || path === '/api/public/feed.atom';
  if (operations) c.header('cache-control','private, no-store');
  if (!monitor && !agent && !config && !ai && !subscriptions && !operations) return next();
  const preview = url.searchParams.get('preview');
  if (preview !== null) {
    if (!['monitor','agent','ai'].includes(preview)) return c.json({ error:'invalid_request' },400);
    const token = c.req.header('authorization')?.replace(/^Bearer\s+/i,'') ?? '';
    if (!(c.env.ADMIN_TOKEN && safeEqual(token,c.env.ADMIN_TOKEN)) && !(await currentUser(c)).user) return c.json({ error:'unauthorized' },401);
    contexts.set(c.req.raw,resolvePage(c.env,url,preview as PageKind));
    c.header('cache-control','private, no-store');
  }
  const context = await requestPage(c.env,c.req.raw);
  if (!config && (!context.enabled || !context.configured || agent && context.kind !== 'agent' || (monitor || operations) && context.kind !== 'monitor' || ai && (!context.config.aiEnabled || context.kind !== 'ai' && (context.kind !== 'monitor' || !context.config.aiOnMonitorPage)))) return c.json({ error:'not_found' },404);
  if (monitor && path !== '/api/public/monitors' && path !== '/api/public/status') {
    if (path === '/api/public/monitor-icon') {
      const id = url.searchParams.get('id');
      if (!id || !/^\d+$/.test(id) || !(await pageMonitorByNumId(c.env, c.req.raw, Number(id), { type: 'http' }))) return c.json({ error:'not_found' },404);
    } else if (path.startsWith('/api/recent/') || path === '/api/public/status/detail') {
      const id = path.startsWith('/api/recent/') ? path.slice('/api/recent/'.length) : url.searchParams.get('id');
      if (path === '/api/public/status/detail' && !id) return c.json({ error: 'id required' }, 400);
      if (!id || !(await pageMonitorById(c.env, c.req.raw, id))) return c.json({ error:'not_found' },404);
    } else {
      const number = path.match(/\/(?:monitors|agent\/detail)\/(\d+)$/)?.[1];
      if (!number) return c.json({ error:'not_found' },404);
      const visible = path.startsWith('/api/public/agent/detail/')
        ? await pageMonitorByNumId(c.env, c.req.raw, Number(number), { type: 'agent' })
        : await pageMonitorByNumId(c.env, c.req.raw, Number(number));
      if (!visible) return c.json({ error:'not_found' },404);
    }
  }
  await next();
  if (preview !== null) c.header('cache-control','private, no-store');
};
