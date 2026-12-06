import { useCallback, useSyncExternalStore } from 'react';
import type { PresentationView } from '@/components/context/PresentationViewContext';
import type { LayoutTargetKey, PageLayoutConfig } from '@/lib/page-layout';
import type { PublicConfigResponse } from './api';

// 主题编辑器把未保存的配置推送给同源预览页，预览页只在 ?preview= 且被嵌入时接收。
// The theme editor pushes unsaved settings into a same-origin preview frame.

export const PREVIEW_DRAFT_MESSAGE = 'polaris-preview:draft';
export const PREVIEW_READY_MESSAGE = 'polaris-preview:ready';
export const PREVIEW_SELECT_BLOCK_MESSAGE = 'polaris-preview:select-block';
export const PREVIEW_HOVER_BLOCK_MESSAGE = 'polaris-preview:hover-block';

export type PreviewKind = LayoutTargetKey;

export type PreviewDraftView = Pick<PresentationView,
  'accent' | 'radius' | 'width' | 'density' | 'layout' | 'columns'
  | 'showHistory' | 'showLatency' | 'showAvailability' | 'showExpiry' | 'showCountry'>;

export interface PreviewDraft {
  kind: PreviewKind;
  view?: PreviewDraftView;
  headCode?: string;
  contentHtml?: string;
  pageLayout?: PageLayoutConfig | null;
  selectedBlockId?: string | null;
  hoveredBlockId?: string | null;
}

let draft: PreviewDraft | null = null;
let highlight: { selectedBlockId: string | null; hoveredBlockId: string | null } = {
  selectedBlockId: null,
  hoveredBlockId: null,
};
const listeners = new Set<() => void>();

export function detectPreviewKind(): PreviewKind | null {
  if (typeof window === 'undefined' || window.parent === window) return null;
  const kind = new URLSearchParams(window.location.search).get('preview');
  return kind === 'monitor' ||
    kind === 'agent' ||
    kind === 'ai' ||
    kind === 'admin_agents' ||
    kind === 'admin_agent_detail' ||
    kind === 'admin_monitors' ||
    kind === 'admin_ai'
    ? kind
    : null;
}

export function isAdminPreviewKind(): boolean {
  const kind = detectPreviewKind();
  return (
    kind === 'admin_agents' ||
    kind === 'admin_agent_detail' ||
    kind === 'admin_monitors' ||
    kind === 'admin_ai'
  );
}

const activeKind = detectPreviewKind();
if (activeKind) {
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.origin !== window.location.origin) return;
    const data = event.data as Partial<PreviewDraft> & { type?: string };
    if (data?.type === PREVIEW_DRAFT_MESSAGE && data.kind === activeKind) {
      draft = {
        kind: activeKind,
        view: data.view,
        headCode: data.headCode !== undefined ? String(data.headCode) : undefined,
        contentHtml: data.contentHtml !== undefined ? String(data.contentHtml) : undefined,
        pageLayout: data.pageLayout ?? null,
        selectedBlockId: data.selectedBlockId ?? highlight.selectedBlockId,
        hoveredBlockId: data.hoveredBlockId ?? highlight.hoveredBlockId,
      };
      if (data.selectedBlockId !== undefined || data.hoveredBlockId !== undefined) {
        highlight = {
          selectedBlockId: data.selectedBlockId ?? null,
          hoveredBlockId: data.hoveredBlockId ?? null,
        };
      }
      listeners.forEach((listener) => listener());
      return;
    }
    if (data?.type === PREVIEW_HOVER_BLOCK_MESSAGE) {
      highlight = {
        selectedBlockId: data.selectedBlockId !== undefined ? (data.selectedBlockId ?? null) : highlight.selectedBlockId,
        hoveredBlockId: data.hoveredBlockId !== undefined ? (data.hoveredBlockId ?? null) : highlight.hoveredBlockId,
      };
      listeners.forEach((listener) => listener());
    }
  });
  window.parent.postMessage({ type: PREVIEW_READY_MESSAGE, kind: activeKind }, window.location.origin);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePreviewDraft() {
  return useSyncExternalStore(subscribe, () => draft, () => null);
}

export function usePreviewInteraction(expectedKind?: PreviewKind) {
  const currentDraft = usePreviewDraft();
  const currentHighlight = useSyncExternalStore(subscribe, () => highlight, () => highlight);
  const isPreview = Boolean(activeKind && (!expectedKind || activeKind === expectedKind));

  const selectBlock = useCallback((blockId: string) => {
    if (!isPreview || typeof window === 'undefined' || window.parent === window) return;
    window.parent.postMessage(
      { type: PREVIEW_SELECT_BLOCK_MESSAGE, blockId },
      window.location.origin,
    );
  }, [isPreview]);

  return {
    isPreview,
    kind: activeKind,
    draft: isPreview ? currentDraft : null,
    selectedBlockId: isPreview ? currentHighlight.selectedBlockId : null,
    hoveredBlockId: isPreview ? currentHighlight.hoveredBlockId : null,
    selectBlock,
  };
}

export function applyPreviewDraft(config: PublicConfigResponse, value: PreviewDraft | null): PublicConfigResponse {
  if (!value || config.presentation?.kind !== value.kind) return config;
  return {
    ...config,
    presentation: {
      ...config.presentation,
      ...(value.view ?? {}),
      ...(value.pageLayout !== undefined ? { pageLayout: value.pageLayout } : {}),
    },
    config: {
      ...config.config,
      showCertificateExpiry: value.view?.showExpiry ?? config.config.showCertificateExpiry,
    },
    theme_head_code: value.headCode !== undefined ? value.headCode : config.theme_head_code,
    theme_content_html: value.contentHtml !== undefined ? value.contentHtml : config.theme_content_html,
  };
}
