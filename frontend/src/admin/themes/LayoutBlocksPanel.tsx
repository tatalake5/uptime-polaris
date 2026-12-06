import { Segmented } from '@/components/ui/Segmented';
import {
  BUILTIN_BLOCKS,
  CUSTOM_BLOCK_TYPES,
  LAYOUT_PRESETS,
  applyLayoutPreset,
  createCustomBlock,
  defaultPageLayout,
  isCustomBlockType,
  resolveServerCardFields,
  type CustomBlockType,
  type DividerSpacing,
  type LayoutTargetKey,
  type LayoutViewKey,
  type MarkdownCardStyle,
  type NoticeTone,
  type PageLayoutBlock,
  type PageLayoutConfig,
} from '@/lib/page-layout';
import { Button, Input, Switch, Textarea } from '@heroui/react';
import clsx from 'clsx';
import {
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Code2,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  LayoutGrid,
  Megaphone,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import {
  applyThemeLayoutPreset,
  createThemeBlockInstance,
  defaultThemePageLayout,
} from './theme-layout-helpers';
import type { ThemeLayoutBlockDeclaration, ThemeLayoutDeclaration } from './types';

const CUSTOM_BLOCK_ICONS: Record<CustomBlockType, typeof Megaphone> = {
  custom_notice: Megaphone,
  custom_markdown: FileText,
  custom_html: Code2,
  divider: Minus,
};

export function LayoutBlocksPanel({
  target,
  view,
  layout,
  themeLayout,
  selectedBlockId,
  onSelectBlock,
  onHoverBlock,
  onChange,
}: {
  target: LayoutTargetKey;
  view: LayoutViewKey;
  layout: PageLayoutConfig;
  themeLayout?: ThemeLayoutDeclaration;
  selectedBlockId: string | null;
  onSelectBlock: (blockId: string | null) => void;
  onHoverBlock: (blockId: string | null) => void;
  onChange: (next: PageLayoutConfig) => void;
}) {
  const t = useTranslations('admin.themes');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const itemRefs = useRef<Record<string, HTMLLIElement | null>>({});

  const blocks = layout[view]?.blocks ?? [];
  const allowCustomBlocks = themeLayout ? themeLayout.allowCustomBlocks !== false : true;
  const presets = themeLayout
    ? (themeLayout.presets ?? []).map((preset) => ({
        id: preset.id,
        label: preset.label,
        description: preset.description ?? '',
      }))
    : (view === 'list' || target === 'admin_agent_detail' ? (LAYOUT_PRESETS[target] ?? []) : []).map((preset) => ({
        id: preset.id,
        label: t(`layoutEditor.${preset.labelKey}`),
        description: t(`layoutEditor.${preset.descriptionKey}`),
      }));
  const builtinMetaMap = new Map(
    (BUILTIN_BLOCKS[target]?.[view] ?? []).map((item) => [item.type, item]),
  );
  const themeBlockMap = new Map<string, ThemeLayoutBlockDeclaration>(
    (themeLayout?.blocks ?? []).map((item) => [item.type, item]),
  );

  useEffect(() => {
    if (!selectedBlockId) return;
    itemRefs.current[selectedBlockId]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedBlockId]);

  const updateBlocks = (nextBlocks: PageLayoutBlock[], clearPreset = true) => {
    const next: PageLayoutConfig = {
      ...layout,
      [view]: { blocks: nextBlocks },
    };
    if (clearPreset) delete next.preset;
    onChange(next);
  };

  const updateBlock = (blockId: string, updater: (block: PageLayoutBlock) => PageLayoutBlock) => {
    updateBlocks(blocks.map((block) => (block.id === blockId ? updater(block) : block)));
  };

  const updateBlockProp = (blockId: string, key: string, value: unknown) => {
    updateBlock(blockId, (block) => ({
      ...block,
      props: { ...(block.props ?? {}), [key]: value },
    }));
  };

  const moveBlock = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= blocks.length || fromIndex === toIndex) return;
    const next = [...blocks];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    updateBlocks(next);
  };

  const addCustomBlock = (type: CustomBlockType) => {
    const created = createCustomBlock(type);
    updateBlocks([...blocks, created]);
    onSelectBlock(created.id);
    setLibraryOpen(false);
  };

  const addThemeBlock = (type: string) => {
    const created = createThemeBlockInstance(type, blocks);
    updateBlocks([...blocks, created]);
    onSelectBlock(created.id);
    setLibraryOpen(false);
  };

  const removeBlock = (blockId: string) => {
    updateBlocks(blocks.filter((block) => block.id !== blockId));
    if (selectedBlockId === blockId) onSelectBlock(null);
  };

  const blockLabel = (block: PageLayoutBlock) => {
    const customTitle = typeof block.props?.title === 'string' && block.props.title.trim()
      ? block.props.title.trim()
      : typeof block.props?.label === 'string' && block.props.label.trim()
        ? block.props.label.trim()
        : '';
    if (isCustomBlockType(block.type)) {
      const base = t(`layoutEditor.customBlocks.${block.type}`);
      return customTitle ? `${base} · ${customTitle}` : base;
    }
    if (themeLayout) {
      return themeBlockMap.get(block.type)?.label ?? block.type;
    }
    const meta = builtinMetaMap.get(block.type);
    return meta ? t(`layoutEditor.${meta.labelKey}`) : block.type;
  };

  const hiddenBuiltins = blocks.filter((block) => !isCustomBlockType(block.type) && !block.visible);
  const addableThemeBlocks = themeLayout
    ? themeLayout.blocks.filter(
        (meta) =>
          meta.views.includes(view) &&
          (meta.repeatable === true || !blocks.some((item) => item.type === meta.type)),
      )
    : [];
  const canAddBlocks = allowCustomBlocks || addableThemeBlocks.length > 0 || hiddenBuiltins.length > 0;

  return (
    <div className="flex flex-col gap-5">
      {presets.length > 0 ? (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[12px] font-semibold tracking-wide text-[var(--polaris-ink-3)]">
              {t('layoutEditor.presetsTitle')}
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-2">
            {presets.map((preset) => {
              const active = layout.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    onChange(
                      themeLayout
                        ? applyThemeLayoutPreset(themeLayout, preset.id, layout)
                        : applyLayoutPreset(target, preset.id, layout),
                    )
                  }
                  className={clsx(
                    'flex flex-col gap-0.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                    active
                      ? 'border-primary bg-primary/[0.06]'
                      : 'border-[var(--polaris-line)] bg-[var(--polaris-card)] hover:border-[var(--polaris-line-strong)] hover:bg-[var(--polaris-hover)]',
                  )}
                >
                  <span className="flex items-center justify-between gap-2 text-[13px] font-medium text-[var(--polaris-ink)]">
                    <span>{preset.label}</span>
                    {active ? (
                      <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10.5px] font-semibold text-primary">
                        {t('layoutEditor.presetActive')}
                      </span>
                    ) : null}
                  </span>
                  {preset.description ? (
                    <span className="text-[11.5px] leading-4 text-[var(--polaris-ink-3)]">
                      {preset.description}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[12px] font-semibold tracking-wide text-[var(--polaris-ink-3)]">
            {t('layoutEditor.blocksTitle')}
          </h3>
          <div className="flex items-center gap-1">
            {canAddBlocks ? (
              <Button
                size="sm"
                variant="flat"
                color="primary"
                startContent={<Plus size={13} />}
                className="h-7 min-w-0 px-2.5 text-[12px]"
                onPress={() => setLibraryOpen((open) => !open)}
              >
                {t('layoutEditor.addBlock')}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="light"
              isIconOnly
              aria-label={t('layoutEditor.resetLayout')}
              title={t('layoutEditor.resetLayout')}
              className="h-7 w-7 min-w-7 text-[var(--polaris-ink-3)]"
              onPress={() => {
                onChange(themeLayout ? defaultThemePageLayout(themeLayout) : defaultPageLayout(target));
                onSelectBlock(null);
              }}
            >
              <RotateCcw size={13} />
            </Button>
          </div>
        </div>

        {libraryOpen && canAddBlocks ? (
          <div className="rounded-xl border border-primary/30 bg-[var(--polaris-card)] p-3 shadow-[var(--polaris-shadow-card)]">
            {allowCustomBlocks ? (
              <div>
                <p className="mb-2 text-[11.5px] font-semibold text-[var(--polaris-ink-2)]">
                  {t('layoutEditor.libraryCustomTitle')}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {CUSTOM_BLOCK_TYPES.map((type) => {
                    const Icon = CUSTOM_BLOCK_ICONS[type];
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => addCustomBlock(type)}
                        className="flex items-center gap-2 rounded-lg border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2.5 py-2 text-left text-[12px] font-medium text-[var(--polaris-ink)] transition-colors hover:border-primary/40 hover:bg-primary/[0.06]"
                      >
                        <Icon size={14} className="shrink-0 text-primary" aria-hidden="true" />
                        <span className="truncate">{t(`layoutEditor.customBlocks.${type}`)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {addableThemeBlocks.length > 0 ? (
              <div className={clsx(allowCustomBlocks && 'mt-3 border-t border-[var(--polaris-line-soft)] pt-2.5')}>
                <p className="mb-1.5 text-[11.5px] font-semibold text-[var(--polaris-ink-2)]">
                  {t('layoutEditor.blocksTitle')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {addableThemeBlocks.map((meta) => (
                    <button
                      key={meta.type}
                      type="button"
                      title={meta.description}
                      onClick={() => addThemeBlock(meta.type)}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2 py-1 text-[11.5px] text-[var(--polaris-ink-2)] hover:border-primary/40 hover:text-[var(--polaris-ink)]"
                    >
                      <Plus size={11} />
                      <span>{meta.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {hiddenBuiltins.length > 0 ? (
              <div className={clsx((allowCustomBlocks || addableThemeBlocks.length > 0) && 'mt-3 border-t border-[var(--polaris-line-soft)] pt-2.5')}>
                <p className="mb-1.5 text-[11.5px] font-semibold text-[var(--polaris-ink-2)]">
                  {t('layoutEditor.libraryHiddenBuiltins')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {hiddenBuiltins.map((block) => (
                    <button
                      key={block.id}
                      type="button"
                      onClick={() => {
                        updateBlock(block.id, (item) => ({ ...item, visible: true }));
                        onSelectBlock(block.id);
                        setLibraryOpen(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2 py-1 text-[11.5px] text-[var(--polaris-ink-2)] hover:border-primary/40 hover:text-[var(--polaris-ink)]"
                    >
                      <Plus size={11} />
                      <span>{blockLabel(block)}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <ul className="flex flex-col gap-2">
          {blocks.map((block, index) => {
            const custom = isCustomBlockType(block.type);
            const meta = builtinMetaMap.get(block.type);
            const themeMeta = themeBlockMap.get(block.type);
            const isSelected = selectedBlockId === block.id;
            const canCollapse = custom
              ? true
              : themeLayout
                ? themeMeta?.collapsible !== false
                : meta?.collapsible !== false;
            const canHide = custom
              ? true
              : themeLayout
                ? themeMeta?.removable !== false
                : true;
            const canRemove = custom || Boolean(themeLayout && themeMeta?.removable !== false);
            const hasSettings =
              custom ||
              (!themeLayout && (block.type === 'world_map' || block.type === 'server_collection'));
            const CustomIcon = isCustomBlockType(block.type) ? CUSTOM_BLOCK_ICONS[block.type] : LayoutGrid;

            return (
              <li
                key={block.id}
                ref={(node) => { itemRefs.current[block.id] = node; }}
                draggable
                onDragStart={(event) => {
                  setDragId(block.id);
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', block.id);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  if (dragId && dragId !== block.id) setDragOverId(block.id);
                }}
                onDragLeave={() => {
                  if (dragOverId === block.id) setDragOverId(null);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const sourceId = dragId || event.dataTransfer.getData('text/plain');
                  const fromIndex = blocks.findIndex((item) => item.id === sourceId);
                  if (fromIndex !== -1 && fromIndex !== index) {
                    moveBlock(fromIndex, index);
                  }
                  setDragId(null);
                  setDragOverId(null);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDragOverId(null);
                }}
                onPointerEnter={() => onHoverBlock(block.id)}
                onPointerLeave={() => onHoverBlock(null)}
                className={clsx(
                  'rounded-xl border bg-[var(--polaris-card)] transition-all',
                  isSelected
                    ? 'border-primary ring-2 ring-primary/15'
                    : dragOverId === block.id
                      ? 'border-primary border-dashed bg-primary/[0.04]'
                      : 'border-[var(--polaris-line)] hover:border-[var(--polaris-line-strong)]',
                  !block.visible && 'opacity-65',
                )}
              >
                <div className="flex items-center gap-1.5 px-2.5 py-2">
                  <span
                    className="cursor-grab text-[var(--polaris-ink-4)] active:cursor-grabbing"
                    aria-hidden="true"
                  >
                    <GripVertical size={14} />
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectBlock(isSelected ? null : block.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <CustomIcon
                      size={14}
                      className={clsx('shrink-0', custom ? 'text-primary' : 'text-[var(--polaris-ink-4)]')}
                      aria-hidden="true"
                    />
                    <span className="truncate text-[12.5px] font-medium text-[var(--polaris-ink)]">
                      {blockLabel(block)}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      aria-label={t('layoutEditor.moveUp')}
                      isDisabled={index === 0}
                      className="h-6 w-6 min-w-6 text-[var(--polaris-ink-3)]"
                      onPress={() => moveBlock(index, index - 1)}
                    >
                      <ChevronUp size={13} />
                    </Button>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      aria-label={t('layoutEditor.moveDown')}
                      isDisabled={index === blocks.length - 1}
                      className="h-6 w-6 min-w-6 text-[var(--polaris-ink-3)]"
                      onPress={() => moveBlock(index, index + 1)}
                    >
                      <ChevronDown size={13} />
                    </Button>
                    {canCollapse ? (
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        aria-label={block.collapsed ? t('layoutEditor.expandDefault') : t('layoutEditor.collapseDefault')}
                        title={block.collapsed ? t('layoutEditor.expandDefault') : t('layoutEditor.collapseDefault')}
                        className={clsx('h-6 w-6 min-w-6', block.collapsed ? 'text-primary' : 'text-[var(--polaris-ink-3)]')}
                        onPress={() => updateBlock(block.id, (item) => ({ ...item, collapsed: !item.collapsed }))}
                      >
                        {block.collapsed ? <ChevronsUpDown size={13} /> : <ChevronsDownUp size={13} />}
                      </Button>
                    ) : null}
                    {canHide ? (
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        aria-label={block.visible ? t('layoutEditor.hideBlock') : t('layoutEditor.showBlock')}
                        title={block.visible ? t('layoutEditor.hideBlock') : t('layoutEditor.showBlock')}
                        className={clsx('h-6 w-6 min-w-6', block.visible ? 'text-[var(--polaris-ink-3)]' : 'text-warning-600')}
                        onPress={() => updateBlock(block.id, (item) => ({ ...item, visible: !item.visible }))}
                      >
                        {block.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                      </Button>
                    ) : null}
                    {canRemove ? (
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        color="danger"
                        aria-label={t('layoutEditor.removeBlock')}
                        className="h-6 w-6 min-w-6"
                        onPress={() => removeBlock(block.id)}
                      >
                        <Trash2 size={13} />
                      </Button>
                    ) : null}
                  </div>
                </div>

                {isSelected && hasSettings ? (
                  <div className="flex flex-col gap-3 border-t border-[var(--polaris-line-soft)] bg-[var(--polaris-well)]/50 px-3 py-3">
                    <BlockPropsEditor
                      block={block}
                      onPropChange={(key, value) => updateBlockProp(block.id, key, value)}
                      onToggleCollapsed={(next) => updateBlock(block.id, (item) => ({ ...item, collapsed: next }))}
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function BlockPropsEditor({
  block,
  onPropChange,
  onToggleCollapsed,
}: {
  block: PageLayoutBlock;
  onPropChange: (key: string, value: unknown) => void;
  onToggleCollapsed: (collapsed: boolean) => void;
}) {
  const t = useTranslations('admin.themes');
  const props = block.props ?? {};

  if (block.type === 'custom_notice') {
    const tone: NoticeTone =
      props.tone === 'success' || props.tone === 'warning' || props.tone === 'danger'
        ? props.tone
        : 'info';
    return (
      <>
        <Input
          size="sm"
          label={t('layoutEditor.fieldTitle')}
          value={String(props.title ?? '')}
          maxLength={200}
          onValueChange={(value) => onPropChange('title', value)}
        />
        <Textarea
          size="sm"
          label={t('layoutEditor.fieldContent')}
          minRows={2}
          maxRows={6}
          value={String(props.content ?? '')}
          maxLength={2000}
          onValueChange={(value) => onPropChange('content', value)}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-[var(--polaris-ink-2)]">{t('layoutEditor.fieldTone')}</span>
          <Segmented
            label={t('layoutEditor.fieldTone')}
            value={tone}
            onChange={(value) => onPropChange('tone', value)}
            options={[
              { value: 'info', label: t('layoutEditor.tone.info') },
              { value: 'success', label: t('layoutEditor.tone.success') },
              { value: 'warning', label: t('layoutEditor.tone.warning') },
              { value: 'danger', label: t('layoutEditor.tone.danger') },
            ]}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-[var(--polaris-ink-2)]">{t('layoutEditor.fieldDismissible')}</span>
          <Switch
            size="sm"
            aria-label={t('layoutEditor.fieldDismissible')}
            isSelected={props.dismissible === true}
            onValueChange={(value) => onPropChange('dismissible', value)}
          />
        </div>
      </>
    );
  }

  if (block.type === 'custom_markdown') {
    const cardStyle: MarkdownCardStyle =
      props.cardStyle === 'well' || props.cardStyle === 'plain' ? props.cardStyle : 'card';
    return (
      <>
        <Input
          size="sm"
          label={t('layoutEditor.fieldTitle')}
          value={String(props.title ?? '')}
          maxLength={200}
          onValueChange={(value) => onPropChange('title', value)}
        />
        <Textarea
          size="sm"
          label={t('layoutEditor.fieldMarkdown')}
          description={t('layoutEditor.fieldMarkdownHint')}
          minRows={3}
          maxRows={8}
          value={String(props.content ?? '')}
          maxLength={8000}
          onValueChange={(value) => onPropChange('content', value)}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-[var(--polaris-ink-2)]">{t('layoutEditor.fieldCardStyle')}</span>
          <Segmented
            label={t('layoutEditor.fieldCardStyle')}
            value={cardStyle}
            onChange={(value) => onPropChange('cardStyle', value)}
            options={[
              { value: 'card', label: t('layoutEditor.cardStyle.card') },
              { value: 'well', label: t('layoutEditor.cardStyle.well') },
              { value: 'plain', label: t('layoutEditor.cardStyle.plain') },
            ]}
          />
        </div>
      </>
    );
  }

  if (block.type === 'custom_html') {
    return (
      <>
        <Input
          size="sm"
          label={t('layoutEditor.fieldTitle')}
          value={String(props.title ?? '')}
          maxLength={200}
          onValueChange={(value) => onPropChange('title', value)}
        />
        <Textarea
          size="sm"
          label={t('layoutEditor.fieldHtml')}
          description={t('layoutEditor.fieldHtmlHint')}
          minRows={3}
          maxRows={8}
          spellCheck="false"
          classNames={{ input: 'font-mono text-[12px]' }}
          value={String(props.html ?? '')}
          maxLength={8000}
          onValueChange={(value) => onPropChange('html', value)}
        />
      </>
    );
  }

  if (block.type === 'divider') {
    const spacing: DividerSpacing =
      props.spacing === 'sm' || props.spacing === 'lg' ? props.spacing : 'md';
    return (
      <>
        <Input
          size="sm"
          label={t('layoutEditor.fieldDividerLabel')}
          value={String(props.label ?? '')}
          maxLength={120}
          onValueChange={(value) => onPropChange('label', value)}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-[var(--polaris-ink-2)]">{t('layoutEditor.fieldSpacing')}</span>
          <Segmented
            label={t('layoutEditor.fieldSpacing')}
            value={spacing}
            onChange={(value) => onPropChange('spacing', value)}
            options={[
              { value: 'sm', label: t('layoutEditor.spacing.sm') },
              { value: 'md', label: t('layoutEditor.spacing.md') },
              { value: 'lg', label: t('layoutEditor.spacing.lg') },
            ]}
          />
        </div>
      </>
    );
  }

  if (block.type === 'world_map') {
    return (
      <>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-[var(--polaris-ink-2)]">{t('layoutEditor.mapDefaultCollapsed')}</span>
          <Switch
            size="sm"
            aria-label={t('layoutEditor.mapDefaultCollapsed')}
            isSelected={block.collapsed === true}
            onValueChange={onToggleCollapsed}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-[var(--polaris-ink-2)]">{t('layoutEditor.mapExpanded')}</span>
          <Switch
            size="sm"
            aria-label={t('layoutEditor.mapExpanded')}
            isSelected={props.expanded === true}
            onValueChange={(value) => onPropChange('expanded', value)}
          />
        </div>
      </>
    );
  }

  if (block.type === 'server_collection') {
    const fields = resolveServerCardFields(block);
    const toggles: Array<{ key: keyof typeof fields; labelKey: string }> = [
      { key: 'showIpStack', labelKey: 'layoutEditor.cardFields.ipStack' },
      { key: 'showBilling', labelKey: 'layoutEditor.cardFields.billing' },
      { key: 'showTrafficQuota', labelKey: 'layoutEditor.cardFields.trafficQuota' },
      { key: 'showOutboundLatency', labelKey: 'layoutEditor.cardFields.outboundLatency' },
      { key: 'showTags', labelKey: 'layoutEditor.cardFields.tags' },
      { key: 'showUptime', labelKey: 'layoutEditor.cardFields.uptime' },
    ];
    return (
      <div className="flex flex-col gap-2">
        <p className="text-[11.5px] font-medium text-[var(--polaris-ink-3)]">
          {t('layoutEditor.cardFieldsTitle')}
        </p>
        {toggles.map((item) => (
          <div key={item.key} className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--polaris-ink-2)]">{t(item.labelKey)}</span>
            <Switch
              size="sm"
              aria-label={t(item.labelKey)}
              isSelected={fields[item.key]}
              onValueChange={(value) => onPropChange(item.key, value)}
            />
          </div>
        ))}
      </div>
    );
  }

  return null;
}
