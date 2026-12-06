import type { LayoutViewKey, PageLayoutBlock, PageLayoutConfig } from '@/lib/page-layout';
import {
  validateThemePageLayout,
  type ThemeLayoutBlockRef,
  type ThemeLayoutDeclaration,
} from '../../../../shared/theme-layout';

export function themeLayoutViews(declaration: ThemeLayoutDeclaration): LayoutViewKey[] {
  const result: LayoutViewKey[] = [];
  if (declaration.blocks.some((block) => block.views.includes('list'))) result.push('list');
  if (declaration.blocks.some((block) => block.views.includes('detail'))) result.push('detail');
  return result.length ? result : ['list'];
}

function uniqueBlockId(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let index = 2;
  while (used.has(`${base}_${index}`)) index++;
  const id = `${base}_${index}`;
  used.add(id);
  return id;
}

export function buildThemeViewBlocks(
  declaration: ThemeLayoutDeclaration,
  view: LayoutViewKey,
  refs?: ThemeLayoutBlockRef[],
): PageLayoutBlock[] {
  const blockMap = new Map(declaration.blocks.map((block) => [block.type, block]));
  const usedIds = new Set<string>();
  const blocks: PageLayoutBlock[] = [];

  if (refs) {
    for (const raw of refs) {
      const ref = typeof raw === 'string' ? { type: raw } : raw;
      const meta = blockMap.get(ref.type);
      const id = uniqueBlockId(ref.type, usedIds);
      const block: PageLayoutBlock = {
        id,
        type: ref.type,
        visible: meta?.removable === false ? true : (ref.visible ?? true),
      };
      if (ref.collapsed === true && meta?.collapsible !== false) {
        block.collapsed = true;
      } else if (ref.collapsed === false) {
        block.collapsed = false;
      }
      if (ref.props) {
        block.props = structuredClone(ref.props);
      }
      blocks.push(block);
    }
  } else {
    for (const meta of declaration.blocks) {
      if (!meta.views.includes(view)) continue;
      blocks.push({
        id: uniqueBlockId(meta.type, usedIds),
        type: meta.type,
        visible: true,
      });
    }
  }

  // Ensure all non-removable blocks for this view exist and remain visible.
  for (const meta of declaration.blocks) {
    if (!meta.views.includes(view) || meta.removable !== false) continue;
    const existing = blocks.find((item) => item.type === meta.type);
    if (!existing) {
      blocks.push({
        id: uniqueBlockId(meta.type, usedIds),
        type: meta.type,
        visible: true,
      });
    } else {
      existing.visible = true;
    }
  }

  return blocks;
}

export function defaultThemePageLayout(declaration: ThemeLayoutDeclaration): PageLayoutConfig {
  const views = themeLayoutViews(declaration);
  const config: PageLayoutConfig = { version: 1 };
  if (views.includes('list')) {
    config.list = { blocks: buildThemeViewBlocks(declaration, 'list', declaration.defaults?.list) };
  }
  if (views.includes('detail')) {
    config.detail = { blocks: buildThemeViewBlocks(declaration, 'detail', declaration.defaults?.detail) };
  }
  return config;
}

export function normalizeThemePageLayout(
  declaration: ThemeLayoutDeclaration,
  raw: unknown,
): PageLayoutConfig {
  if (validateThemePageLayout(raw, declaration)) {
    return structuredClone(raw) as PageLayoutConfig;
  }
  return defaultThemePageLayout(declaration);
}

export function applyThemeLayoutPreset(
  declaration: ThemeLayoutDeclaration,
  presetId: string,
  current?: PageLayoutConfig | null,
): PageLayoutConfig {
  const preset = declaration.presets?.find((item) => item.id === presetId);
  const fallback = current ? structuredClone(current) : defaultThemePageLayout(declaration);
  if (!preset) return fallback;
  const views = themeLayoutViews(declaration);
  const next: PageLayoutConfig = {
    version: 1,
    preset: preset.id,
  };
  if (views.includes('list')) {
    next.list = preset.list
      ? { blocks: buildThemeViewBlocks(declaration, 'list', preset.list) }
      : (fallback.list ?? { blocks: buildThemeViewBlocks(declaration, 'list', declaration.defaults?.list) });
  }
  if (views.includes('detail')) {
    next.detail = preset.detail
      ? { blocks: buildThemeViewBlocks(declaration, 'detail', preset.detail) }
      : (fallback.detail ?? { blocks: buildThemeViewBlocks(declaration, 'detail', declaration.defaults?.detail) });
  }
  return next;
}

export function createThemeBlockInstance(type: string, existingBlocks: PageLayoutBlock[]): PageLayoutBlock {
  const used = new Set(existingBlocks.map((item) => item.id));
  return {
    id: uniqueBlockId(type, used),
    type,
    visible: true,
  };
}
