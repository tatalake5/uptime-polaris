import type { PageKind } from './presentation';

export type AdminPanelKind = 'admin_agents' | 'admin_agent_detail' | 'admin_monitors' | 'admin_ai';
export type PageLayoutKind = PageKind | AdminPanelKind;
export type PageLayoutBlock = {
  id: string;
  type: string;
  visible: boolean;
  collapsed?: boolean;
  props?: Record<string, unknown>;
};
export type PageLayoutView = { blocks: PageLayoutBlock[] };
export type PageLayoutConfig = {
  version: 1;
  preset?: string;
  list?: PageLayoutView;
  detail?: PageLayoutView;
};
export type CustomNoticeProps = { title?: string; content: string; tone?: 'info' | 'success' | 'warning' | 'danger'; dismissible?: boolean };
export type CustomMarkdownProps = { title?: string; content: string; cardStyle?: 'card' | 'well' | 'plain' };
export type CustomHtmlProps = { title?: string; html: string };
export type DividerProps = { label?: string; spacing?: 'sm' | 'md' | 'lg' };

export const ADMIN_PANEL_KINDS: readonly AdminPanelKind[] = ['admin_agents', 'admin_agent_detail', 'admin_monitors', 'admin_ai'];
export const CUSTOM_BLOCK_TYPES = ['custom_notice', 'custom_markdown', 'custom_html', 'divider'] as const;
export const PAGE_LAYOUT_MAX_BLOCKS = 30;
export const PAGE_LAYOUT_BUILTINS: Record<PageLayoutKind, Partial<Record<'list' | 'detail', readonly string[]>>> = {
  agent: {
    list: ['fleet_summary', 'world_map', 'filter_toolbar', 'server_collection'],
    detail: ['header_identity', 'live_gauges', 'history_charts', 'billing_quota', 'outbound_latency', 'hardware_sensors', 'containers', 'network_mounts', 'system_meta_map'],
  },
  monitor: {
    list: ['status_banner', 'maintenance_banner', 'incidents_timeline', 'filter_toolbar', 'monitor_collection', 'ai_overview'],
    detail: ['monitor_header', 'availability_rail', 'latency_chart', 'multi_node_probe', 'http_chain_steps', 'probe_addons'],
  },
  ai: {
    list: ['ai_summary', 'filter_toolbar', 'ai_channel_collection'],
    detail: ['ai_model_header', 'ai_latency_charts', 'ai_specialized_checks', 'ai_check_history'],
  },
  admin_agents: { list: ['fleet_stats', 'region_distribution', 'agent_table'] },
  admin_agent_detail: { detail: ['header_identity', 'admin_actions', 'live_gauges', 'history_charts', 'billing_quota', 'outbound_latency', 'hardware_sensors', 'containers', 'network_mounts', 'system_meta_map'] },
  admin_monitors: { list: ['monitor_stats', 'filter_toolbar', 'monitor_table'] },
  admin_ai: { list: ['ai_stats', 'ai_channels', 'ai_models_table'] },
};

export class PageLayoutValidationError extends Error {
  constructor(public readonly code: 'invalid_page_layout' | 'invalid_panel_layout') { super(code); }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function fields(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key));
}
function text(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && [...value].length >= min && [...value].length <= max;
}
function customProps(type: string, value: unknown): boolean {
  if (type === 'divider' && value === undefined) return true;
  if (!record(value)) return false;
  const optional = (key: string, valid: (v: unknown) => boolean) => !Object.hasOwn(value, key) || valid(value[key]);
  const title = () => optional('title', v => text(v, 0, 120));
  switch (type) {
    case 'custom_notice':
      return fields(value, ['title', 'content', 'tone', 'dismissible']) && title() && text(value.content, 1, 2000)
        && optional('tone', v => ['info', 'success', 'warning', 'danger'].includes(v as string)) && optional('dismissible', v => typeof v === 'boolean');
    case 'custom_markdown':
      return fields(value, ['title', 'content', 'cardStyle']) && title() && text(value.content, 1, 8000)
        && optional('cardStyle', v => ['card', 'well', 'plain'].includes(v as string));
    case 'custom_html': return fields(value, ['title', 'html']) && title() && text(value.html, 1, 8000);
    case 'divider': return fields(value, ['label', 'spacing']) && optional('label', v => text(v, 0, 80)) && optional('spacing', v => ['sm', 'md', 'lg'].includes(v as string));
    default: return false;
  }
}

export function validatePageLayout(kind: PageLayoutKind, value: unknown): value is PageLayoutConfig {
  const views = Object.hasOwn(PAGE_LAYOUT_BUILTINS, kind) ? PAGE_LAYOUT_BUILTINS[kind] : undefined;
  if (!views || !record(value) || !fields(value, ['version', 'preset', 'list', 'detail']) || value.version !== 1) return false;
  if (Object.hasOwn(value, 'preset') && (!text(value.preset, 1, 64) || !value.preset.trim())) return false;
  for (const name of ['list', 'detail'] as const) {
    if (!Object.hasOwn(value, name)) continue;
    const view = value[name], builtin = views[name];
    if (!builtin || !record(view) || !fields(view, ['blocks']) || !Array.isArray(view.blocks) || view.blocks.length > PAGE_LAYOUT_MAX_BLOCKS) return false;
    const ids = new Set<string>();
    for (const block of view.blocks) {
      if (!record(block) || !fields(block, ['id', 'type', 'visible', 'collapsed', 'props']) || !text(block.id, 1, 64) || !block.id.trim() || ids.has(block.id)
        || typeof block.type !== 'string' || typeof block.visible !== 'boolean'
        || Object.hasOwn(block, 'collapsed') && typeof block.collapsed !== 'boolean'
        || Object.hasOwn(block, 'props') && !record(block.props)) return false;
      ids.add(block.id);
      if ((CUSTOM_BLOCK_TYPES as readonly string[]).includes(block.type)) {
        if (!customProps(block.type, block.props)) return false;
      } else if (!builtin.includes(block.type)) return false;
    }
  }
  return true;
}

export function parsePageLayout(kind: PageLayoutKind, value: unknown): PageLayoutConfig {
  if (!validatePageLayout(kind, value)) throw new PageLayoutValidationError((ADMIN_PANEL_KINDS as readonly string[]).includes(kind) ? 'invalid_panel_layout' : 'invalid_page_layout');
  return structuredClone(value);
}

export function validatePanelLayouts(value: unknown): Partial<Record<AdminPanelKind, PageLayoutConfig>> {
  if (!record(value) || !fields(value, ['layouts']) || !record(value.layouts)
    || !Object.entries(value.layouts).every(([kind, layout]) => (ADMIN_PANEL_KINDS as readonly string[]).includes(kind) && validatePageLayout(kind as AdminPanelKind, layout))) {
    throw new PageLayoutValidationError('invalid_panel_layout');
  }
  return structuredClone(value.layouts);
}

export function defaultPageLayout(kind: PageLayoutKind): PageLayoutConfig {
  const config: PageLayoutConfig = { version: 1, preset: 'default' };
  for (const [view, types] of Object.entries(PAGE_LAYOUT_BUILTINS[kind])) {
    config[view as 'list' | 'detail'] = { blocks: types.map(type => ({ id: type, type, visible: true })) };
  }
  return config;
}

export function pageLayoutPresets(kind: PageLayoutKind): Record<string, PageLayoutConfig> {
  return { default: defaultPageLayout(kind) };
}
