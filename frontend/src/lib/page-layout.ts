import {
  validatePageLayout as validateSharedPageLayout,
  type PageLayoutKind,
} from '../../../shared/page-layout';

export interface PageLayoutBlock {
  id: string;
  type: string;
  visible: boolean;
  collapsed?: boolean;
  props?: Record<string, unknown>;
}

export interface PageLayoutView {
  blocks: PageLayoutBlock[];
}

export interface PageLayoutConfig {
  version: 1;
  preset?: string;
  list?: PageLayoutView;
  detail?: PageLayoutView;
}

export type LayoutTargetKey =
  | 'monitor'
  | 'agent'
  | 'ai'
  | 'admin_agents'
  | 'admin_agent_detail'
  | 'admin_monitors'
  | 'admin_ai';

export type LayoutViewKey = 'list' | 'detail';

export type CustomBlockType =
  | 'custom_notice'
  | 'custom_markdown'
  | 'custom_html'
  | 'divider';

export const CUSTOM_BLOCK_TYPES: readonly CustomBlockType[] = [
  'custom_notice',
  'custom_markdown',
  'custom_html',
  'divider',
] as const;

export type NoticeTone = 'info' | 'success' | 'warning' | 'danger';
export type MarkdownCardStyle = 'card' | 'well' | 'plain';
export type DividerSpacing = 'sm' | 'md' | 'lg';

export interface ServerCardFieldSettings {
  showIpStack: boolean;
  showBilling: boolean;
  showTrafficQuota: boolean;
  showOutboundLatency: boolean;
  showTags: boolean;
  showUptime: boolean;
}

export const DEFAULT_SERVER_CARD_FIELDS: ServerCardFieldSettings = {
  showIpStack: true,
  showBilling: true,
  showTrafficQuota: true,
  showOutboundLatency: true,
  showTags: true,
  showUptime: true,
};

export interface BuiltinBlockMeta {
  type: string;
  labelKey: string;
  descriptionKey: string;
  collapsible?: boolean;
  removable?: boolean;
  defaultVisible?: boolean;
}

export interface LayoutPresetDefinition {
  id: string;
  labelKey: string;
  descriptionKey: string;
  build: () => PageLayoutConfig;
}

/**
 * Built-in block catalogs strictly aligned with shared/page-layout.ts PAGE_LAYOUT_BUILTINS.
 */
export const BUILTIN_BLOCKS: Record<LayoutTargetKey, Partial<Record<LayoutViewKey, BuiltinBlockMeta[]>>> = {
  agent: {
    list: [
      { type: 'fleet_summary', labelKey: 'blocks.fleet_summary', descriptionKey: 'blockDesc.fleet_summary', collapsible: true },
      { type: 'world_map', labelKey: 'blocks.world_map', descriptionKey: 'blockDesc.world_map', collapsible: true },
      { type: 'filter_toolbar', labelKey: 'blocks.filter_toolbar', descriptionKey: 'blockDesc.filter_toolbar', collapsible: false },
      { type: 'server_collection', labelKey: 'blocks.server_collection', descriptionKey: 'blockDesc.server_collection', collapsible: false },
    ],
    detail: [
      { type: 'header_identity', labelKey: 'blocks.header_identity', descriptionKey: 'blockDesc.header_identity', collapsible: false },
      { type: 'live_gauges', labelKey: 'blocks.live_gauges', descriptionKey: 'blockDesc.live_gauges', collapsible: true },
      { type: 'history_charts', labelKey: 'blocks.history_charts', descriptionKey: 'blockDesc.history_charts', collapsible: true },
      { type: 'billing_quota', labelKey: 'blocks.billing_quota', descriptionKey: 'blockDesc.billing_quota', collapsible: true },
      { type: 'outbound_latency', labelKey: 'blocks.outbound_latency', descriptionKey: 'blockDesc.outbound_latency', collapsible: true },
      { type: 'hardware_sensors', labelKey: 'blocks.hardware_sensors', descriptionKey: 'blockDesc.hardware_sensors', collapsible: true },
      { type: 'containers', labelKey: 'blocks.containers', descriptionKey: 'blockDesc.containers', collapsible: true },
      { type: 'network_mounts', labelKey: 'blocks.network_mounts', descriptionKey: 'blockDesc.network_mounts', collapsible: true },
      { type: 'system_meta_map', labelKey: 'blocks.system_meta_map', descriptionKey: 'blockDesc.system_meta_map', collapsible: true },
    ],
  },
  monitor: {
    list: [
      { type: 'status_banner', labelKey: 'blocks.status_banner', descriptionKey: 'blockDesc.status_banner', collapsible: true },
      { type: 'maintenance_banner', labelKey: 'blocks.maintenance_banner', descriptionKey: 'blockDesc.maintenance_banner', collapsible: true },
      { type: 'incidents_timeline', labelKey: 'blocks.incidents_timeline', descriptionKey: 'blockDesc.incidents_timeline', collapsible: true },
      { type: 'filter_toolbar', labelKey: 'blocks.filter_toolbar', descriptionKey: 'blockDesc.filter_toolbar', collapsible: false },
      { type: 'monitor_collection', labelKey: 'blocks.monitor_collection', descriptionKey: 'blockDesc.monitor_collection', collapsible: false },
      { type: 'ai_overview', labelKey: 'blocks.ai_overview', descriptionKey: 'blockDesc.ai_overview', collapsible: true },
    ],
    detail: [
      { type: 'monitor_header', labelKey: 'blocks.monitor_header', descriptionKey: 'blockDesc.monitor_header', collapsible: false },
      { type: 'availability_rail', labelKey: 'blocks.availability_rail', descriptionKey: 'blockDesc.availability_rail', collapsible: true },
      { type: 'latency_chart', labelKey: 'blocks.latency_chart', descriptionKey: 'blockDesc.latency_chart', collapsible: true },
      { type: 'multi_node_probe', labelKey: 'blocks.multi_node_probe', descriptionKey: 'blockDesc.multi_node_probe', collapsible: true },
      { type: 'http_chain_steps', labelKey: 'blocks.http_chain_steps', descriptionKey: 'blockDesc.http_chain_steps', collapsible: true },
      { type: 'probe_addons', labelKey: 'blocks.probe_addons', descriptionKey: 'blockDesc.probe_addons', collapsible: true },
    ],
  },
  ai: {
    list: [
      { type: 'ai_summary', labelKey: 'blocks.ai_summary', descriptionKey: 'blockDesc.ai_summary', collapsible: true },
      { type: 'filter_toolbar', labelKey: 'blocks.filter_toolbar', descriptionKey: 'blockDesc.filter_toolbar', collapsible: false },
      { type: 'ai_channel_collection', labelKey: 'blocks.ai_channel_collection', descriptionKey: 'blockDesc.ai_channel_collection', collapsible: false },
    ],
    detail: [
      { type: 'ai_model_header', labelKey: 'blocks.ai_model_header', descriptionKey: 'blockDesc.ai_model_header', collapsible: false },
      { type: 'ai_latency_charts', labelKey: 'blocks.ai_latency_charts', descriptionKey: 'blockDesc.ai_latency_charts', collapsible: true },
      { type: 'ai_specialized_checks', labelKey: 'blocks.ai_specialized_checks', descriptionKey: 'blockDesc.ai_specialized_checks', collapsible: true },
      { type: 'ai_check_history', labelKey: 'blocks.ai_check_history', descriptionKey: 'blockDesc.ai_check_history', collapsible: true },
    ],
  },
  admin_agents: {
    list: [
      { type: 'fleet_stats', labelKey: 'blocks.fleet_stats', descriptionKey: 'blockDesc.fleet_stats', collapsible: true },
      { type: 'region_distribution', labelKey: 'blocks.region_distribution', descriptionKey: 'blockDesc.region_distribution', collapsible: true, defaultVisible: false },
      { type: 'agent_table', labelKey: 'blocks.agent_table', descriptionKey: 'blockDesc.agent_table', collapsible: false },
    ],
  },
  admin_agent_detail: {
    detail: [
      { type: 'header_identity', labelKey: 'blocks.header_identity', descriptionKey: 'blockDesc.header_identity', collapsible: false },
      { type: 'admin_actions', labelKey: 'blocks.admin_actions', descriptionKey: 'blockDesc.admin_actions', collapsible: false },
      { type: 'live_gauges', labelKey: 'blocks.live_gauges', descriptionKey: 'blockDesc.live_gauges', collapsible: true },
      { type: 'history_charts', labelKey: 'blocks.history_charts', descriptionKey: 'blockDesc.history_charts', collapsible: true },
      { type: 'billing_quota', labelKey: 'blocks.billing_quota', descriptionKey: 'blockDesc.billing_quota', collapsible: true },
      { type: 'outbound_latency', labelKey: 'blocks.outbound_latency', descriptionKey: 'blockDesc.outbound_latency', collapsible: true },
      { type: 'hardware_sensors', labelKey: 'blocks.hardware_sensors', descriptionKey: 'blockDesc.hardware_sensors', collapsible: true },
      { type: 'containers', labelKey: 'blocks.containers', descriptionKey: 'blockDesc.containers', collapsible: true },
      { type: 'network_mounts', labelKey: 'blocks.network_mounts', descriptionKey: 'blockDesc.network_mounts', collapsible: true },
      { type: 'system_meta_map', labelKey: 'blocks.system_meta_map', descriptionKey: 'blockDesc.system_meta_map', collapsible: true },
    ],
  },
  admin_monitors: {
    list: [
      { type: 'monitor_stats', labelKey: 'blocks.monitor_stats', descriptionKey: 'blockDesc.monitor_stats', collapsible: true },
      { type: 'filter_toolbar', labelKey: 'blocks.filter_toolbar', descriptionKey: 'blockDesc.filter_toolbar', collapsible: false },
      { type: 'monitor_table', labelKey: 'blocks.monitor_table', descriptionKey: 'blockDesc.monitor_table', collapsible: false },
    ],
  },
  admin_ai: {
    list: [
      { type: 'ai_stats', labelKey: 'blocks.ai_stats', descriptionKey: 'blockDesc.ai_stats', collapsible: true },
      { type: 'ai_channels', labelKey: 'blocks.ai_channels', descriptionKey: 'blockDesc.ai_channels', collapsible: true },
      { type: 'ai_models_table', labelKey: 'blocks.ai_models_table', descriptionKey: 'blockDesc.ai_models_table', collapsible: false },
    ],
  },
};

export function targetViews(target: LayoutTargetKey): LayoutViewKey[] {
  const views = Object.keys(BUILTIN_BLOCKS[target]) as LayoutViewKey[];
  return views.length ? views : ['list'];
}

export function isCustomBlockType(type: string): type is CustomBlockType {
  return (CUSTOM_BLOCK_TYPES as readonly string[]).includes(type);
}

export function isAdminPanelTarget(target: LayoutTargetKey): boolean {
  return (
    target === 'admin_agents' ||
    target === 'admin_agent_detail' ||
    target === 'admin_monitors' ||
    target === 'admin_ai'
  );
}

export function defaultBlocksFor(target: LayoutTargetKey, view: LayoutViewKey): PageLayoutBlock[] {
  const defs = BUILTIN_BLOCKS[target]?.[view] ?? [];
  return defs.map((def) => ({
    id: def.type,
    type: def.type,
    visible: def.defaultVisible ?? true,
    collapsed: false,
    ...(def.type === 'server_collection' ? { props: { ...DEFAULT_SERVER_CARD_FIELDS } } : {}),
  }));
}

export function defaultPageLayout(target: LayoutTargetKey): PageLayoutConfig {
  const views = targetViews(target);
  const config: PageLayoutConfig = {
    version: 1,
    preset: target === 'agent' ? 'standard' : 'default',
  };
  if (views.includes('list')) {
    config.list = { blocks: defaultBlocksFor(target, 'list') };
  }
  if (views.includes('detail')) {
    config.detail = { blocks: defaultBlocksFor(target, 'detail') };
  }
  return config;
}

export const LAYOUT_PRESETS: Partial<Record<LayoutTargetKey, LayoutPresetDefinition[]>> = {
  agent: [
    {
      id: 'minimal_list',
      labelKey: 'presets.agent.minimal_list',
      descriptionKey: 'presets.agent.minimal_list_desc',
      build: () => ({
        version: 1,
        preset: 'minimal_list',
        list: {
          blocks: [
            { id: 'filter_toolbar', type: 'filter_toolbar', visible: true, collapsed: false },
            { id: 'server_collection', type: 'server_collection', visible: true, collapsed: false, props: { ...DEFAULT_SERVER_CARD_FIELDS } },
            { id: 'fleet_summary', type: 'fleet_summary', visible: true, collapsed: true },
            { id: 'world_map', type: 'world_map', visible: false, collapsed: true },
          ],
        },
        detail: { blocks: defaultBlocksFor('agent', 'detail') },
      }),
    },
    {
      id: 'standard',
      labelKey: 'presets.agent.standard',
      descriptionKey: 'presets.agent.standard_desc',
      build: () => defaultPageLayout('agent'),
    },
    {
      id: 'showcase',
      labelKey: 'presets.agent.showcase',
      descriptionKey: 'presets.agent.showcase_desc',
      build: () => ({
        version: 1,
        preset: 'showcase',
        list: {
          blocks: [
            { id: 'world_map', type: 'world_map', visible: true, collapsed: false, props: { expanded: true } },
            { id: 'fleet_summary', type: 'fleet_summary', visible: true, collapsed: false },
            { id: 'filter_toolbar', type: 'filter_toolbar', visible: true, collapsed: false },
            { id: 'server_collection', type: 'server_collection', visible: true, collapsed: false, props: { ...DEFAULT_SERVER_CARD_FIELDS } },
          ],
        },
        detail: { blocks: defaultBlocksFor('agent', 'detail') },
      }),
    },
  ],
  monitor: [
    {
      id: 'default',
      labelKey: 'presets.monitor.default',
      descriptionKey: 'presets.monitor.default_desc',
      build: () => defaultPageLayout('monitor'),
    },
    {
      id: 'compact_list',
      labelKey: 'presets.monitor.compact_list',
      descriptionKey: 'presets.monitor.compact_list_desc',
      build: () => ({
        version: 1,
        preset: 'compact_list',
        list: {
          blocks: [
            { id: 'maintenance_banner', type: 'maintenance_banner', visible: true, collapsed: false },
            { id: 'filter_toolbar', type: 'filter_toolbar', visible: true, collapsed: false },
            { id: 'monitor_collection', type: 'monitor_collection', visible: true, collapsed: false },
            { id: 'status_banner', type: 'status_banner', visible: true, collapsed: true },
            { id: 'incidents_timeline', type: 'incidents_timeline', visible: true, collapsed: true },
            { id: 'ai_overview', type: 'ai_overview', visible: true, collapsed: false },
          ],
        },
        detail: { blocks: defaultBlocksFor('monitor', 'detail') },
      }),
    },
  ],
  ai: [
    {
      id: 'default',
      labelKey: 'presets.ai.default',
      descriptionKey: 'presets.ai.default_desc',
      build: () => defaultPageLayout('ai'),
    },
    {
      id: 'compact_list',
      labelKey: 'presets.ai.compact_list',
      descriptionKey: 'presets.ai.compact_list_desc',
      build: () => ({
        version: 1,
        preset: 'compact_list',
        list: {
          blocks: [
            { id: 'filter_toolbar', type: 'filter_toolbar', visible: true, collapsed: false },
            { id: 'ai_channel_collection', type: 'ai_channel_collection', visible: true, collapsed: false },
            { id: 'ai_summary', type: 'ai_summary', visible: true, collapsed: true },
          ],
        },
        detail: { blocks: defaultBlocksFor('ai', 'detail') },
      }),
    },
  ],
  admin_agents: [
    {
      id: 'default',
      labelKey: 'presets.admin_agents.default',
      descriptionKey: 'presets.admin_agents.default_desc',
      build: () => defaultPageLayout('admin_agents'),
    },
    {
      id: 'compact_list',
      labelKey: 'presets.admin_agents.compact_list',
      descriptionKey: 'presets.admin_agents.compact_list_desc',
      build: () => ({
        version: 1,
        preset: 'compact_list',
        list: {
          blocks: [
            { id: 'agent_table', type: 'agent_table', visible: true, collapsed: false },
            { id: 'fleet_stats', type: 'fleet_stats', visible: true, collapsed: true },
            { id: 'region_distribution', type: 'region_distribution', visible: false, collapsed: true },
          ],
        },
      }),
    },
  ],
  admin_agent_detail: [
    {
      id: 'default',
      labelKey: 'presets.admin_agent_detail.default',
      descriptionKey: 'presets.admin_agent_detail.default_desc',
      build: () => defaultPageLayout('admin_agent_detail'),
    },
    {
      id: 'compact',
      labelKey: 'presets.admin_agent_detail.compact',
      descriptionKey: 'presets.admin_agent_detail.compact_desc',
      build: () => ({
        version: 1,
        preset: 'compact',
        detail: {
          blocks: [
            { id: 'header_identity', type: 'header_identity', visible: true, collapsed: false },
            { id: 'admin_actions', type: 'admin_actions', visible: true, collapsed: false },
            { id: 'live_gauges', type: 'live_gauges', visible: true, collapsed: false },
            { id: 'history_charts', type: 'history_charts', visible: true, collapsed: false },
            { id: 'outbound_latency', type: 'outbound_latency', visible: true, collapsed: false },
            { id: 'billing_quota', type: 'billing_quota', visible: true, collapsed: true },
            { id: 'hardware_sensors', type: 'hardware_sensors', visible: true, collapsed: true },
            { id: 'containers', type: 'containers', visible: true, collapsed: true },
            { id: 'network_mounts', type: 'network_mounts', visible: true, collapsed: true },
            { id: 'system_meta_map', type: 'system_meta_map', visible: true, collapsed: true },
          ],
        },
      }),
    },
  ],
  admin_monitors: [
    {
      id: 'default',
      labelKey: 'presets.admin_monitors.default',
      descriptionKey: 'presets.admin_monitors.default_desc',
      build: () => defaultPageLayout('admin_monitors'),
    },
    {
      id: 'compact_list',
      labelKey: 'presets.admin_monitors.compact_list',
      descriptionKey: 'presets.admin_monitors.compact_list_desc',
      build: () => ({
        version: 1,
        preset: 'compact_list',
        list: {
          blocks: [
            { id: 'filter_toolbar', type: 'filter_toolbar', visible: true, collapsed: false },
            { id: 'monitor_table', type: 'monitor_table', visible: true, collapsed: false },
            { id: 'monitor_stats', type: 'monitor_stats', visible: true, collapsed: true },
          ],
        },
      }),
    },
  ],
  admin_ai: [
    {
      id: 'default',
      labelKey: 'presets.admin_ai.default',
      descriptionKey: 'presets.admin_ai.default_desc',
      build: () => defaultPageLayout('admin_ai'),
    },
    {
      id: 'compact_list',
      labelKey: 'presets.admin_ai.compact_list',
      descriptionKey: 'presets.admin_ai.compact_list_desc',
      build: () => ({
        version: 1,
        preset: 'compact_list',
        list: {
          blocks: [
            { id: 'ai_channels', type: 'ai_channels', visible: true, collapsed: false },
            { id: 'ai_models_table', type: 'ai_models_table', visible: true, collapsed: false },
            { id: 'ai_stats', type: 'ai_stats', visible: true, collapsed: true },
          ],
        },
      }),
    },
  ],
};

export function applyLayoutPreset(
  target: LayoutTargetKey,
  presetId: string,
  current?: PageLayoutConfig | null,
): PageLayoutConfig {
  const preset = LAYOUT_PRESETS[target]?.find((item) => item.id === presetId);
  if (!preset) return defaultPageLayout(target);
  const built = preset.build();
  if (current?.detail && built.detail && built.list) {
    return { ...built, detail: structuredClone(current.detail) };
  }
  return built;
}

export function createCustomBlock(type: CustomBlockType): PageLayoutBlock {
  const suffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const id = `${type}_${suffix}`;
  switch (type) {
    case 'custom_notice':
      return {
        id,
        type,
        visible: true,
        collapsed: false,
        props: {
          title: '',
          content: 'Notice',
          tone: 'info',
          dismissible: false,
        },
      };
    case 'custom_markdown':
      return {
        id,
        type,
        visible: true,
        collapsed: false,
        props: {
          title: '',
          content: 'Markdown content',
          cardStyle: 'card',
        },
      };
    case 'custom_html':
      return {
        id,
        type,
        visible: true,
        collapsed: false,
        props: {
          title: '',
          html: '<p>Custom HTML</p>',
        },
      };
    case 'divider':
      return {
        id,
        type,
        visible: true,
        collapsed: false,
        props: {
          label: '',
          spacing: 'md',
        },
      };
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeBlock(raw: unknown): PageLayoutBlock | null {
  if (!isPlainRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim() || raw.id.length > 64) return null;
  if (typeof raw.type !== 'string' || !raw.type.trim() || raw.type.length > 64) return null;
  if (typeof raw.visible !== 'boolean') return null;
  const block: PageLayoutBlock = {
    id: raw.id.trim(),
    type: raw.type.trim(),
    visible: raw.visible,
  };
  if (typeof raw.collapsed === 'boolean') block.collapsed = raw.collapsed;
  if (isPlainRecord(raw.props)) block.props = { ...raw.props };
  return block;
}

export function validatePageLayout(raw: unknown, target?: LayoutTargetKey): raw is PageLayoutConfig {
  if (target) {
    return validateSharedPageLayout(target as PageLayoutKind, raw);
  }
  if (!isPlainRecord(raw)) return false;
  if (raw.version !== 1) return false;
  if (raw.preset !== undefined && (typeof raw.preset !== 'string' || !raw.preset.trim() || raw.preset.length > 64)) return false;
  for (const key of ['list', 'detail'] as const) {
    const view = raw[key];
    if (view === undefined) continue;
    if (!isPlainRecord(view) || !Array.isArray(view.blocks) || view.blocks.length > 30) return false;
    const seen = new Set<string>();
    for (const item of view.blocks) {
      const sanitized = sanitizeBlock(item);
      if (!sanitized || seen.has(sanitized.id)) return false;
      seen.add(sanitized.id);
    }
  }
  try {
    if (JSON.stringify(raw).length > 28000) return false;
  } catch {
    return false;
  }
  return true;
}

export function normalizePageLayout(
  target: LayoutTargetKey,
  raw: unknown,
): PageLayoutConfig {
  const defaults = defaultPageLayout(target);
  if (!isPlainRecord(raw) || raw.version !== 1) return defaults;

  const normalizeView = (viewKey: LayoutViewKey): PageLayoutView | undefined => {
    const defaultView = defaults[viewKey];
    if (!defaultView) return undefined;
    const rawView = raw[viewKey];
    if (!isPlainRecord(rawView) || !Array.isArray(rawView.blocks)) {
      return structuredClone(defaultView);
    }
    const allowedBuiltins = new Set(defaultView.blocks.map((block) => block.type));
    const blocks: PageLayoutBlock[] = [];
    const seenIds = new Set<string>();
    const seenBuiltinTypes = new Set<string>();

    for (const entry of rawView.blocks) {
      const block = sanitizeBlock(entry);
      if (!block || seenIds.has(block.id)) continue;
      if (isCustomBlockType(block.type)) {
        seenIds.add(block.id);
        blocks.push(block);
      } else if (allowedBuiltins.has(block.type) && !seenBuiltinTypes.has(block.type)) {
        seenIds.add(block.id);
        seenBuiltinTypes.add(block.type);
        blocks.push(block);
      }
    }

    for (const fallback of defaultView.blocks) {
      if (!seenBuiltinTypes.has(fallback.type)) {
        blocks.push(structuredClone(fallback));
      }
    }
    return { blocks };
  };

  const preset = typeof raw.preset === 'string' && raw.preset.trim() ? raw.preset.trim() : undefined;
  return {
    version: 1,
    ...(preset ? { preset } : {}),
    ...(defaults.list ? { list: normalizeView('list') } : {}),
    ...(defaults.detail ? { detail: normalizeView('detail') } : {}),
  };
}

export function extractPageLayoutFromThemeOptions(
  themeOptions: Record<string, unknown> | undefined | null,
): PageLayoutConfig | null {
  if (!themeOptions || !isPlainRecord(themeOptions)) return null;
  const candidate = themeOptions.pageLayout;
  return validatePageLayout(candidate) ? candidate : null;
}

export function resolveServerCardFields(block?: PageLayoutBlock | null): ServerCardFieldSettings {
  const props = block?.props;
  if (!props || !isPlainRecord(props)) return { ...DEFAULT_SERVER_CARD_FIELDS };
  return {
    showIpStack: props.showIpStack !== false,
    showBilling: props.showBilling !== false,
    showTrafficQuota: props.showTrafficQuota !== false,
    showOutboundLatency: props.showOutboundLatency !== false,
    showTags: props.showTags !== false,
    showUptime: props.showUptime !== false,
  };
}
