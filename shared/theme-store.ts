export type ThemeStoreTarget = 'monitor' | 'agent' | 'ai';

export interface ThemeStoreItem {
  id: string;
  short: string;
  name: string;
  description?: string;
  author?: string;
  homepage?: string;
  repository?: string;
  version: string;
  downloadUrl: string;
  sha256?: string;
  previewImage?: string;
  screenshots?: string[];
  targets: ThemeStoreTarget[];
  tags?: string[];
  verified?: boolean;
  minPolarisVersion?: string;
  updatedAt?: string;
}
export type ThemeStoreCatalogItem = ThemeStoreItem & {
  installed: boolean;
  installedVersion: string | null;
  updateAvailable: boolean;
  sourceUrl: string;
};
export interface ThemeStoreRegistry { schema: 1; updatedAt?: string; themes: ThemeStoreItem[] }
export interface ThemeStoreSource { url: string; name?: string; enabled: boolean; builtin?: boolean }
export interface ThemeStoreError { url: string; error: string }

export const OFFICIAL_THEME_STORE_URL = 'https://raw.githubusercontent.com/XingLingQAQ/UptimePolaris-Themes/main/registry.json';
export const THEME_STORE_LIMITS = { registryBytes: 1024 * 1024, items: 200, customSources: 10, cacheMs: 15 * 60 * 1000 } as const;
const idPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const checksumPattern = /^[0-9a-fA-F]{64}$/;
const encoder = new TextEncoder();

export class ThemeStoreValidationError extends Error {
  constructor(readonly code: string) { super(code); }
}
function fail(code: string): never { throw new ThemeStoreValidationError(code); }
function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function known(value: Record<string, unknown>, fields: string[]): boolean { return Object.keys(value).every(key => fields.includes(key)); }
function text(value: unknown, max: number, required = false): value is string {
  return typeof value === 'string' && [...value].length <= max && (!required || !!value.trim());
}

export function themeStoreUrl(value: unknown, allowHttp = false): string {
  if (typeof value !== 'string' || value.length > 2048 || /[^\x21-\x7e]|\\|%(?![0-9a-f]{2})/i.test(value) || !/^https?:\/\//i.test(value)) return fail('theme_store_url_invalid');
  let url: URL;
  try { url = new URL(value); } catch { return fail('theme_store_url_invalid'); }
  const authority = value.slice(value.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  const host = url.hostname.toLowerCase();
  if (!/^[a-z0-9.-]+(?::\d*)?$/i.test(authority) || (!allowHttp && url.protocol !== 'https:') || url.username || url.password || value.includes('#') || url.port === '0' ||
      !host.includes('.') || host.length > 253 || !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      /(^|\.)(?:\d+|0x[0-9a-f]+)$/.test(host) || /(^|\.)(localhost|local|internal|home|arpa|invalid|test|example)$/.test(host) ||
      /(?:^|\/)\.{1,2}(?:\/|$)|%2e/i.test(value.slice(value.indexOf('://') + 3))) return fail('theme_store_url_invalid');
  if (!allowHttp && url.port) return fail('theme_store_url_invalid');
  return url.href;
}

export function themeInstallChecksum(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length !== 64 || !checksumPattern.test(value)) return fail('theme_checksum_invalid');
  return value.toLowerCase();
}

export function parseThemeStoreRegistry(value: unknown): ThemeStoreRegistry {
  if (!record(value) || !known(value, ['schema', 'updatedAt', 'themes'])) return fail('theme_store_registry_invalid');
  if (value.schema !== 1) return fail('theme_store_schema_unsupported');
  if (!Array.isArray(value.themes) || value.themes.length > THEME_STORE_LIMITS.items) return fail('theme_store_items_invalid');
  if (value.updatedAt !== undefined && !text(value.updatedAt, 64, true)) return fail('theme_store_metadata_invalid');
  if (encoder.encode(JSON.stringify(value)).length > THEME_STORE_LIMITS.registryBytes) return fail('theme_store_registry_too_large');
  const ids = new Set<string>(), shorts = new Set<string>();
  const themes = value.themes.map(raw => {
    if (!record(raw) || !known(raw, ['id', 'short', 'name', 'description', 'author', 'homepage', 'repository', 'version', 'downloadUrl', 'sha256', 'previewImage', 'screenshots', 'targets', 'tags', 'verified', 'minPolarisVersion', 'updatedAt'])) return fail('theme_store_item_invalid');
    if (typeof raw.id !== 'string' || raw.id !== raw.id.trim() || !idPattern.test(raw.id) || ids.has(raw.id)) return fail('theme_store_id_invalid');
    if (typeof raw.short !== 'string' || raw.short !== raw.short.trim() || !idPattern.test(raw.short) || ['admin', 'api', 'assets', 'login', 'setup'].includes(raw.short) || shorts.has(raw.short)) return fail('theme_store_short_invalid');
    if (!text(raw.name, 120, true)) return fail('theme_store_name_invalid');
    if (!text(raw.version, 95) || raw.version !== raw.version.trim() || !versionPattern.test(raw.version)) return fail('theme_store_version_invalid');
    ids.add(raw.id); shorts.add(raw.short);
    const item: Record<string, unknown> = { ...raw, downloadUrl: themeStoreUrl(raw.downloadUrl) };
    for (const key of ['homepage', 'repository', 'previewImage']) if (raw[key] !== undefined) item[key] = themeStoreUrl(raw[key], true);
    if (raw.sha256 !== undefined) {
      if (typeof raw.sha256 !== 'string' || raw.sha256.length !== 64 || !checksumPattern.test(raw.sha256)) return fail('theme_store_sha256_invalid');
      item.sha256 = raw.sha256.toLowerCase();
    }
    if (!Array.isArray(raw.targets) || !raw.targets.length || raw.targets.length > 3 || raw.targets.some(target => !['monitor', 'agent', 'ai'].includes(target)) || new Set(raw.targets).size !== raw.targets.length) return fail('theme_store_targets_invalid');
    for (const [key, max] of [['description', 500], ['author', 120], ['updatedAt', 64]] as const) if (raw[key] !== undefined && !text(raw[key], max)) return fail('theme_store_metadata_invalid');
    if (raw.minPolarisVersion !== undefined && (!text(raw.minPolarisVersion, 95) || raw.minPolarisVersion !== raw.minPolarisVersion.trim() || !versionPattern.test(raw.minPolarisVersion))) return fail('theme_store_version_invalid');
    if (raw.verified !== undefined && typeof raw.verified !== 'boolean') return fail('theme_store_metadata_invalid');
    if (raw.screenshots !== undefined) {
      if (!Array.isArray(raw.screenshots) || raw.screenshots.length > 10) return fail('theme_store_screenshots_invalid');
      item.screenshots = raw.screenshots.map(url => themeStoreUrl(url, true));
    }
    if (raw.tags !== undefined && (!Array.isArray(raw.tags) || raw.tags.length > 20 || raw.tags.some(tag => !text(tag, 40, true)) || new Set(raw.tags).size !== raw.tags.length)) return fail('theme_store_tags_invalid');
    return item as unknown as ThemeStoreItem;
  });
  return { schema: 1, ...(value.updatedAt === undefined ? {} : { updatedAt: value.updatedAt as string }), themes };
}

export function parseThemeStoreRegistryText(raw: string): ThemeStoreRegistry {
  if (encoder.encode(raw).length > THEME_STORE_LIMITS.registryBytes) return fail('theme_store_registry_too_large');
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return fail('theme_store_registry_invalid'); }
  return parseThemeStoreRegistry(value);
}

export function validateThemeStoreSources(value: unknown): ThemeStoreSource[] {
  if (!record(value) || !known(value, ['sources']) || !Array.isArray(value.sources)) return fail('theme_store_sources_invalid');
  if (value.sources.length > THEME_STORE_LIMITS.customSources + 1) return fail('theme_store_sources_limit');
  const seen = new Set<string>();
  let customCount = 0;
  const sources = value.sources.map(raw => {
    if (!record(raw) || !known(raw, ['url', 'name', 'enabled', 'builtin']) || typeof raw.enabled !== 'boolean' || raw.builtin !== undefined && typeof raw.builtin !== 'boolean' || raw.name !== undefined && !text(raw.name, 120, true)) return fail('theme_store_sources_invalid');
    const url = themeStoreUrl(raw.url);
    if (seen.has(url)) return fail('theme_store_source_duplicate');
    seen.add(url);
    if (url === OFFICIAL_THEME_STORE_URL) {
      if (raw.builtin === false) return fail('theme_store_sources_invalid');
      return { url, name: 'Uptime Polaris', enabled: raw.enabled, builtin: true };
    }
    if (raw.builtin === true) return fail('theme_store_sources_invalid');
    if (++customCount > THEME_STORE_LIMITS.customSources) return fail('theme_store_sources_limit');
    return { url, ...(raw.name === undefined ? {} : { name: raw.name as string }), enabled: raw.enabled };
  });
  return themeStoreSources(sources);
}

export function themeStoreSources(sources: ThemeStoreSource[]): ThemeStoreSource[] {
  const official = sources.find(source => source.url === OFFICIAL_THEME_STORE_URL);
  return [{ url: OFFICIAL_THEME_STORE_URL, name: 'Uptime Polaris', enabled: official?.enabled ?? true, builtin: true }, ...sources.filter(source => source.url !== OFFICIAL_THEME_STORE_URL)];
}

export function themeStoreCatalogItem(item: ThemeStoreItem, sourceUrl: string, installedVersion: string | null): ThemeStoreCatalogItem {
  return { ...item, installed: installedVersion !== null, installedVersion, updateAvailable: installedVersion !== null && installedVersion !== item.version, sourceUrl };
}
