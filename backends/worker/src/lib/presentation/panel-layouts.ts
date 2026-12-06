import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { PageLayoutValidationError, validatePanelLayouts, type AdminPanelKind, type PageLayoutConfig } from '../../../../../shared/page-layout';
import type { Env } from '../../types';
import { deploymentEnv } from '../db/setup-control';

export const panelLayoutRoutes = new Hono<{ Bindings: Env }>();
export const panelLayoutHeaders: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  await next();
  c.header('cache-control', 'private, no-store');
  c.header('content-type', 'application/json; charset=utf-8');
  c.header('x-content-type-options', 'nosniff');
  c.header('referrer-policy', 'same-origin');
};
panelLayoutRoutes.get('/api/admin/panel-layouts', async c => {
  const layouts = await deploymentEnv(c.env).CONFIG?.get<Partial<Record<AdminPanelKind, PageLayoutConfig>>>('admin_panel_layouts', 'json') ?? {};
  return c.json({ layouts });
});
panelLayoutRoutes.put('/api/admin/panel-layouts', async c => {
  let layouts;
  try { layouts = validatePanelLayouts(await c.req.json().catch(() => null)); }
  catch (error) { if (error instanceof PageLayoutValidationError) return c.json({ error: error.code }, 400); throw error; }
  const namespace = deploymentEnv(c.env).CONFIG;
  if (!namespace) throw new Error('settings_unavailable');
  await namespace.put('admin_panel_layouts', JSON.stringify(layouts));
  return c.json({ layouts });
});
