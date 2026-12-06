import { CUSTOM_BLOCK_TYPES } from './page-layout';

export type ThemeLayoutView = 'list' | 'detail';

export interface ThemeLayoutBlockDeclaration {
  type: string;
  label: string;
  description?: string;
  views: ThemeLayoutView[];
  collapsible?: boolean;
  removable?: boolean;
  repeatable?: boolean;
}

export type ThemeLayoutBlockRef =
  | string
  | { type: string; visible?: boolean; collapsed?: boolean; props?: Record<string, unknown> };

export interface ThemeLayoutPresetDeclaration {
  id: string;
  label: string;
  description?: string;
  list?: ThemeLayoutBlockRef[];
  detail?: ThemeLayoutBlockRef[];
}

export interface ThemeLayoutDeclaration {
  allowCustomBlocks?: boolean;
  blocks: ThemeLayoutBlockDeclaration[];
  defaults?: {
    list?: ThemeLayoutBlockRef[];
    detail?: ThemeLayoutBlockRef[];
  };
  presets?: ThemeLayoutPresetDeclaration[];
}

export type ThemeLayoutPageBlock = {
  id: string;
  type: string;
  visible: boolean;
  collapsed?: boolean;
  props?: Record<string, unknown>;
};

export type ThemeLayoutPageConfig = {
  version: 1;
  preset?: string;
  list?: { blocks: ThemeLayoutPageBlock[] };
  detail?: { blocks: ThemeLayoutPageBlock[] };
};

export const THEME_LAYOUT_MAX_REFS = 30;
export const THEME_LAYOUT_PROPS_MAX_BYTES = 64 * 1024;
const typePattern = /^[a-z][a-z0-9_]{1,47}$/;
const presetIdPattern = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const views: readonly ThemeLayoutView[] = ['list', 'detail'];

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function known(value: Record<string, unknown>, fields: readonly string[]): boolean {
  return Object.keys(value).every((key) => fields.includes(key));
}

function text(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && [...value].length >= min && [...value].length <= max;
}

function nonBlank(value: string): boolean {
  return value.trim() !== '';
}

function propsSize(value: unknown): boolean {
  try {
    const json = JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
    return new TextEncoder().encode(json).byteLength <= THEME_LAYOUT_PROPS_MAX_BYTES;
  } catch {
    return false;
  }
}

function customProps(type: string, value: unknown): boolean {
  if (type === 'divider' && value === undefined) return true;
  if (!object(value) || !propsSize(value)) return false;
  const optional = (key: string, valid: (value: unknown) => boolean) => !Object.hasOwn(value, key) || valid(value[key]);
  const title = () => optional('title', (item) => text(item, 0, 120));
  switch (type) {
    case 'custom_notice':
      return known(value, ['title', 'content', 'tone', 'dismissible']) && title() && text(value.content, 1, 2000)
        && optional('tone', (item) => ['info', 'success', 'warning', 'danger'].includes(item as string))
        && optional('dismissible', (item) => typeof item === 'boolean');
    case 'custom_markdown':
      return known(value, ['title', 'content', 'cardStyle']) && title() && text(value.content, 1, 8000)
        && optional('cardStyle', (item) => ['card', 'well', 'plain'].includes(item as string));
    case 'custom_html':
      return known(value, ['title', 'html']) && title() && text(value.html, 1, 8000);
    case 'divider':
      return known(value, ['label', 'spacing']) && optional('label', (item) => text(item, 0, 80))
        && optional('spacing', (item) => ['sm', 'md', 'lg'].includes(item as string));
    default:
      return false;
  }
}

function blockMap(declaration: ThemeLayoutDeclaration): Map<string, ThemeLayoutBlockDeclaration> {
  return new Map(declaration.blocks.map((block) => [block.type, block]));
}

function customAllowed(declaration: ThemeLayoutDeclaration, type: string): boolean {
  return declaration.allowCustomBlocks !== false && (CUSTOM_BLOCK_TYPES as readonly string[]).includes(type);
}

function validateRef(
  raw: unknown,
  declaration: ThemeLayoutDeclaration,
  view: ThemeLayoutView,
  seen: Set<string>,
): boolean {
  const ref = typeof raw === 'string' ? { type: raw } : raw;
  if (!object(ref) || !known(ref, ['type', 'visible', 'collapsed', 'props']) || typeof ref.type !== 'string' || !typePattern.test(ref.type)) return false;
  const block = blockMap(declaration).get(ref.type);
  if (!block && !customAllowed(declaration, ref.type)) return false;
  if (block && !block.views.includes(view)) return false;
  if (Object.hasOwn(ref, 'visible') && typeof ref.visible !== 'boolean') return false;
  if (Object.hasOwn(ref, 'collapsed') && typeof ref.collapsed !== 'boolean') return false;
  if (block && block.collapsible === false && ref.collapsed === true) return false;
  if (Object.hasOwn(ref, 'props') && (!object(ref.props) || !propsSize(ref.props))) return false;
  if (customAllowed(declaration, ref.type)) {
    if (!customProps(ref.type, ref.props)) return false;
  }
  if (block && block.repeatable === false && seen.has(ref.type)) return false;
  seen.add(ref.type);
  return true;
}

function validateRefs(
  raw: unknown,
  declaration: ThemeLayoutDeclaration,
  view: ThemeLayoutView,
  requireNonRemovable: boolean,
): boolean {
  if (!Array.isArray(raw) || raw.length > THEME_LAYOUT_MAX_REFS) return false;
  const seen = new Set<string>();
  for (const ref of raw) if (!validateRef(ref, declaration, view, seen)) return false;
  if (requireNonRemovable) {
    const types = new Set(raw.map((ref) => typeof ref === 'string' ? ref : object(ref) ? ref.type : ''));
    for (const block of declaration.blocks) {
      if (block.views.includes(view) && block.removable === false) {
        const item = raw.find((ref) => (typeof ref === 'string' ? ref : object(ref) ? ref.type : '') === block.type);
        if (!types.has(block.type) || (object(item) && item.visible === false)) return false;
      }
    }
  }
  return true;
}

function validateDeclarationRefs(
  raw: unknown,
  declaration: ThemeLayoutDeclaration,
  view: ThemeLayoutView,
): boolean {
  return validateRefs(raw, declaration, view, true);
}

function validateViewDeclaration(value: unknown, declaration: ThemeLayoutDeclaration, view: ThemeLayoutView): boolean {
  if (!object(value) || !known(value, ['blocks']) || !Array.isArray(value.blocks) || value.blocks.length > THEME_LAYOUT_MAX_REFS) return false;
  const seenIds = new Set<string>(), seenTypes = new Set<string>();
  for (const raw of value.blocks) {
    if (!object(raw) || !known(raw, ['id', 'type', 'visible', 'collapsed', 'props']) || !text(raw.id, 1, 64) || !nonBlank(raw.id)
      || typeof raw.type !== 'string' || !typePattern.test(raw.type) || typeof raw.visible !== 'boolean' || seenIds.has(raw.id)) return false;
    seenIds.add(raw.id);
    const block = blockMap(declaration).get(raw.type);
    if (!block && !customAllowed(declaration, raw.type)) return false;
    if (block && !block.views.includes(view)) return false;
    if (Object.hasOwn(raw, 'collapsed') && typeof raw.collapsed !== 'boolean') return false;
    if (block && block.collapsible === false && raw.collapsed === true) return false;
    if (Object.hasOwn(raw, 'props') && (!object(raw.props) || !propsSize(raw.props))) return false;
    if (customAllowed(declaration, raw.type) && !customProps(raw.type, raw.props)) return false;
    if (block && block.repeatable === false && seenTypes.has(raw.type)) return false;
    if (block && block.removable === false && !raw.visible) return false;
    seenTypes.add(raw.type);
  }
  for (const block of declaration.blocks) {
    if (block.views.includes(view) && block.removable === false && !value.blocks.some((item) => item.type === block.type && item.visible)) return false;
  }
  return true;
}

export function validateThemeLayoutDeclaration(value: unknown): value is ThemeLayoutDeclaration {
  if (!object(value) || !known(value, ['allowCustomBlocks', 'blocks', 'defaults', 'presets']) || !Array.isArray(value.blocks) || value.blocks.length < 1 || value.blocks.length > 32) return false;
  if (Object.hasOwn(value, 'allowCustomBlocks') && typeof value.allowCustomBlocks !== 'boolean') return false;
  const types = new Set<string>();
  for (const raw of value.blocks) {
    if (!object(raw) || !known(raw, ['type', 'label', 'description', 'views', 'collapsible', 'removable', 'repeatable'])
      || typeof raw.type !== 'string' || !typePattern.test(raw.type) || types.has(raw.type) || (CUSTOM_BLOCK_TYPES as readonly string[]).includes(raw.type)
      || !text(raw.label, 1, 80) || !nonBlank(raw.label) || !Array.isArray(raw.views) || !raw.views.length || raw.views.some((view) => !views.includes(view as ThemeLayoutView))) return false;
    const blockViews = raw.views as ThemeLayoutView[];
    if (new Set(blockViews).size !== blockViews.length) return false;
    if (Object.hasOwn(raw, 'description') && !text(raw.description, 0, 200)) return false;
    if (Object.hasOwn(raw, 'collapsible') && typeof raw.collapsible !== 'boolean') return false;
    if (Object.hasOwn(raw, 'removable') && typeof raw.removable !== 'boolean') return false;
    if (Object.hasOwn(raw, 'repeatable') && typeof raw.repeatable !== 'boolean') return false;
    types.add(raw.type);
  }
  const declaration = value as unknown as ThemeLayoutDeclaration;
  if (Object.hasOwn(value, 'defaults')) {
    if (!object(value.defaults) || !known(value.defaults, ['list', 'detail'])) return false;
    for (const view of views) if (Object.hasOwn(value.defaults, view) && !validateDeclarationRefs(value.defaults[view], declaration, view)) return false;
  }
  if (Object.hasOwn(value, 'presets')) {
    if (!Array.isArray(value.presets) || value.presets.length > 12) return false;
    const ids = new Set<string>();
    for (const raw of value.presets) {
      if (!object(raw) || !known(raw, ['id', 'label', 'description', 'list', 'detail']) || typeof raw.id !== 'string' || !presetIdPattern.test(raw.id) || ids.has(raw.id)
        || !text(raw.label, 1, 80) || !nonBlank(raw.label)) return false;
      if (Object.hasOwn(raw, 'description') && !text(raw.description, 0, 200)) return false;
      for (const view of views) if (Object.hasOwn(raw, view) && !validateDeclarationRefs(raw[view], declaration, view)) return false;
      ids.add(raw.id);
    }
  }
  return true;
}

/** Structural validation used before the active third-party manifest is resolved. */
export function validateThemePageLayoutShape(value: unknown): value is ThemeLayoutPageConfig {
  if (!object(value) || !known(value, ['version', 'preset', 'list', 'detail']) || value.version !== 1) return false;
  if (Object.hasOwn(value, 'preset') && (!text(value.preset, 1, 64) || !nonBlank(value.preset))) return false;
  for (const view of views) {
    if (!Object.hasOwn(value, view)) continue;
    if (!validateViewShape(value[view])) return false;
  }
  return true;
}

function validateViewShape(value: unknown): boolean {
  if (!object(value) || !known(value, ['blocks']) || !Array.isArray(value.blocks) || value.blocks.length > THEME_LAYOUT_MAX_REFS) return false;
  const ids = new Set<string>();
  for (const raw of value.blocks) {
    if (!object(raw) || !known(raw, ['id', 'type', 'visible', 'collapsed', 'props']) || !text(raw.id, 1, 64) || !nonBlank(raw.id)
      || typeof raw.type !== 'string' || !typePattern.test(raw.type) || typeof raw.visible !== 'boolean' || ids.has(raw.id)) return false;
    if (Object.hasOwn(raw, 'collapsed') && typeof raw.collapsed !== 'boolean') return false;
    if (Object.hasOwn(raw, 'props') && (!object(raw.props) || !propsSize(raw.props))) return false;
    if ((CUSTOM_BLOCK_TYPES as readonly string[]).includes(raw.type) && !customProps(raw.type, raw.props)) return false;
    ids.add(raw.id);
  }
  return true;
}

export function validateThemePageLayout(value: unknown, declaration: ThemeLayoutDeclaration): value is ThemeLayoutPageConfig {
  if (!validateThemePageLayoutShape(value)) return false;
  if (value.preset !== undefined && !(declaration.presets ?? []).some((preset) => preset.id === value.preset)) return false;
  for (const view of views) {
    const raw = value[view];
    if (raw !== undefined && !validateViewDeclaration(raw, declaration, view)) return false;
    if (raw === undefined && declaration.blocks.some((block) => block.views.includes(view) && block.removable === false)) return false;
  }
  return true;
}
