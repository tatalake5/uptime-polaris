import { requestJson } from '@/api/client';
import { ApiError } from '@/api/errors';
import { normalizePageLayout, type LayoutTargetKey, type PageLayoutConfig } from '@/lib/page-layout';
import useSWR, { mutate } from 'swr';

export const PANEL_LAYOUTS_KEY = '/api/admin/panel-layouts';
const LOCAL_CACHE_KEY = 'polaris:admin:panel-layouts:v1';

export interface PanelLayoutsResponse {
  layouts: Record<string, PageLayoutConfig>;
}

function readLocalCache(): Record<string, PageLayoutConfig> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, PageLayoutConfig>;
  } catch {
    return {};
  }
}

function writeLocalCache(layouts: Record<string, PageLayoutConfig>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(layouts));
  } catch {
    // Ignore storage quota or private mode failures.
  }
}

export async function readPanelLayouts(): Promise<PanelLayoutsResponse> {
  try {
    const data = await requestJson<PanelLayoutsResponse>(PANEL_LAYOUTS_KEY);
    const layouts = data && typeof data.layouts === 'object' && data.layouts ? data.layouts : {};
    writeLocalCache(layouts);
    return { layouts };
  } catch (error) {
    // Fallback gracefully to localStorage cache if backend endpoint is not yet deployed.
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
      return { layouts: readLocalCache() };
    }
    throw error;
  }
}

export function usePanelLayouts() {
  const fallbackData = { layouts: readLocalCache() };
  return useSWR<PanelLayoutsResponse>(PANEL_LAYOUTS_KEY, readPanelLayouts, {
    fallbackData,
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });
}

export function usePanelLayout(panelKey: LayoutTargetKey): PageLayoutConfig {
  const { data } = usePanelLayouts();
  return normalizePageLayout(panelKey, data?.layouts?.[panelKey]);
}

export async function savePanelLayout(
  panelKey: string,
  layout: PageLayoutConfig,
): Promise<PanelLayoutsResponse> {
  const current = readLocalCache();
  const merged: Record<string, PageLayoutConfig> = { ...current, [panelKey]: layout };
  writeLocalCache(merged);
  try {
    const response = await requestJson<PanelLayoutsResponse>(PANEL_LAYOUTS_KEY, {
      method: 'PUT',
      body: JSON.stringify({ layouts: merged }),
    });
    const nextLayouts = response?.layouts ?? merged;
    writeLocalCache(nextLayouts);
    await mutate(PANEL_LAYOUTS_KEY, { layouts: nextLayouts }, false);
    return { layouts: nextLayouts };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
      await mutate(PANEL_LAYOUTS_KEY, { layouts: merged }, false);
      return { layouts: merged };
    }
    throw error;
  }
}
