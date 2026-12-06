import { requestJson as request } from '../../api/client';
import type {
  InstalledTheme,
  InstallResult,
  ThemePreview,
  ThemeStoreResponse,
  ThemeStoreSource,
} from './types';

export const themesApi = {
  list: () => request<{ themes: InstalledTheme[]; storageReady: boolean }>('/api/themes'),
  install: (url: string, sha256?: string) =>
    request<InstallResult>('/api/themes/install', {
      method: 'POST',
      body: JSON.stringify(sha256 ? { url, sha256 } : { url }),
    }),
  upload: (file: File) => request<InstallResult>('/api/themes/install', { method: 'POST', headers: { 'content-type': 'application/zip' }, body: file }),
  remove: (short: string) => request<{ ok: true; short: string }>(`/api/themes/${encodeURIComponent(short)}`, { method: 'DELETE' }),
  updateCheck: (short: string) => request<{ available: boolean; current: string; latest: string | null; digest?: string }>(`/api/themes/${encodeURIComponent(short)}/update-check`),
  preview: (short: string, versionKey: string, theme: string) => request<ThemePreview>(`/api/themes/${encodeURIComponent(short)}/preview?version=${encodeURIComponent(versionKey)}&theme=${encodeURIComponent(theme)}`),
  store: (refresh = false) =>
    request<ThemeStoreResponse>(refresh ? '/api/themes/store?refresh=1' : '/api/themes/store'),
  storeSources: () => request<{ sources: ThemeStoreSource[] }>('/api/themes/store/sources'),
  saveStoreSources: (sources: ThemeStoreSource[]) =>
    request<{ sources: ThemeStoreSource[] }>('/api/themes/store/sources', {
      method: 'PUT',
      body: JSON.stringify({ sources }),
    }),
};
