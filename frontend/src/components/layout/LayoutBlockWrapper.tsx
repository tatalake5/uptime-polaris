import clsx from 'clsx';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import type { PageLayoutBlock } from '@/lib/page-layout';
import { PREVIEW_SELECT_BLOCK_MESSAGE } from '@/config/preview-draft';

export interface LayoutBlockWrapperProps {
  block: PageLayoutBlock;
  label: string;
  isPreview?: boolean;
  selectedBlockId?: string | null;
  hoveredBlockId?: string | null;
  onSelectBlock?: (blockId: string) => void;
  collapsible?: boolean;
  className?: string;
  children: ReactNode;
}

export function LayoutBlockWrapper({
  block,
  label,
  isPreview = false,
  selectedBlockId = null,
  hoveredBlockId = null,
  onSelectBlock,
  collapsible = true,
  className,
  children,
}: LayoutBlockWrapperProps) {
  const t = useTranslations('presentation');
  const [collapsed, setCollapsed] = useState(Boolean(block.collapsed));

  useEffect(() => {
    setCollapsed(Boolean(block.collapsed));
  }, [block.collapsed]);

  if (!block.visible) return null;

  const isSelected = isPreview && selectedBlockId === block.id;
  const isHovered = isPreview && hoveredBlockId === block.id && !isSelected;

  const notifySelect = () => {
    if (!isPreview) return;
    if (onSelectBlock) {
      onSelectBlock(block.id);
    } else if (typeof window !== 'undefined' && window.parent !== window) {
      window.parent.postMessage(
        { type: PREVIEW_SELECT_BLOCK_MESSAGE, blockId: block.id },
        window.location.origin,
      );
    }
  };

  return (
    <div
      data-layout-block-id={block.id}
      data-layout-block-type={block.type}
      onClickCapture={(event) => {
        if (!isPreview) return;
        const target = event.target as HTMLElement | null;
        // Let interactive controls inside still work while notifying parent canvas of selection.
        if (target?.closest('[data-layout-collapse-toggle]')) return;
        notifySelect();
      }}
      className={clsx(
        'relative transition-[box-shadow,outline-color] duration-150',
        isPreview && 'group/layout-block rounded-xl',
        isPreview && !isSelected && !isHovered && 'hover:ring-1 hover:ring-primary/40 hover:ring-offset-2 hover:ring-offset-[var(--polaris-canvas)]',
        isHovered && 'ring-2 ring-primary/50 ring-offset-2 ring-offset-[var(--polaris-canvas)]',
        isSelected && 'ring-2 ring-primary ring-offset-2 ring-offset-[var(--polaris-canvas)]',
        className,
      )}
    >
      {isPreview ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            notifySelect();
          }}
          className={clsx(
            'absolute -top-2.5 left-3 z-20 inline-flex h-5 items-center gap-1 rounded-full px-2 text-[10.5px] font-medium shadow-sm transition-opacity',
            isSelected
              ? 'bg-primary text-primary-foreground opacity-100'
              : isHovered
                ? 'bg-primary/90 text-primary-foreground opacity-100'
                : 'bg-[var(--polaris-island)] text-[var(--polaris-island-ink)] opacity-0 group-hover/layout-block:opacity-100',
          )}
        >
          <span>{label}</span>
        </button>
      ) : null}

      {collapsible && collapsed ? (
        <button
          type="button"
          data-layout-collapse-toggle="true"
          aria-expanded={false}
          onClick={() => setCollapsed(false)}
          className="polaris-card flex w-full items-center gap-2 px-4 py-2.5 text-left text-[13px] font-medium text-[var(--polaris-ink-2)] transition-colors hover:bg-[var(--polaris-hover)] hover:text-[var(--polaris-ink)]"
        >
          <ChevronRight size={15} className="shrink-0 text-[var(--polaris-ink-4)]" aria-hidden="true" />
          <span className="truncate">{label}</span>
          <span className="ml-auto text-[11.5px] text-[var(--polaris-ink-4)]">{t('layoutExpandBlock')}</span>
        </button>
      ) : (
        <>
          {collapsible && block.collapsed ? (
            <div className="mb-1.5 flex items-center justify-end">
              <button
                type="button"
                data-layout-collapse-toggle="true"
                aria-expanded={true}
                onClick={() => setCollapsed(true)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] text-[var(--polaris-ink-4)] transition-colors hover:bg-[var(--polaris-hover)] hover:text-[var(--polaris-ink)]"
              >
                <ChevronDown size={13} aria-hidden="true" />
                <span>{t('layoutCollapseBlock')}</span>
              </button>
            </div>
          ) : null}
          {children}
        </>
      )}
    </div>
  );
}
