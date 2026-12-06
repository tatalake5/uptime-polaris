import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: ['shared/theme-store.ts'], bundle: true, write: false, format: 'esm', platform: 'neutral' });
const contract = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const { parseThemeStoreRegistry, parseThemeStoreRegistryText, validateThemeStoreSources, themeStoreSources, themeStoreUrl, themeInstallChecksum, themeStoreCatalogItem } = contract;
const fixture = JSON.parse(readFileSync('test/fixtures/theme-store.json', 'utf8'));
for (const row of fixture.registryCases) {
  const value = structuredClone(fixture.registry);
  if (row.field) value[row.field] = row.value;
  if (row.itemField) value.themes[0][row.itemField] = row.value;
  if (row.remove) delete value.themes[0][row.remove];
  if (row.error) assert.throws(() => parseThemeStoreRegistryText(JSON.stringify(value)), { code: row.error }, row.name);
  else assert.equal(parseThemeStoreRegistry(value).schema, 1, row.name);
}
for (const row of fixture.urlCases) {
  if (row.normalized) assert.equal(themeStoreUrl(row.value), row.normalized);
  else assert.throws(() => themeStoreUrl(row.value), { code: 'theme_store_url_invalid' }, row.value);
}
assert.equal(themeStoreUrl('http://themes.polaris.dev:8080/a', true), 'http://themes.polaris.dev:8080/a');
const item = fixture.registry.themes[0];
assert.equal(parseThemeStoreRegistry(fixture.registry).themes[0].sha256, item.sha256.toLowerCase());
assert.throws(() => parseThemeStoreRegistryText('{'), { code: 'theme_store_registry_invalid' });
assert.throws(() => parseThemeStoreRegistryText(' '.repeat(1024 * 1024 + 1)), { code: 'theme_store_registry_too_large' });
for (const [field, max, error] of [['id', 63, 'theme_store_id_invalid'], ['short', 63, 'theme_store_short_invalid'], ['name', 120, 'theme_store_name_invalid'], ['description', 500, 'theme_store_metadata_invalid'], ['author', 120, 'theme_store_metadata_invalid']]) {
  const value = structuredClone(fixture.registry);
  value.themes[0][field] = 'a'.repeat(max + 1);
  assert.throws(() => parseThemeStoreRegistry(value), { code: error });
}
for (const [field, count, error] of [['screenshots', 11, 'theme_store_screenshots_invalid'], ['tags', 21, 'theme_store_tags_invalid']]) {
  const value = structuredClone(fixture.registry);
  value.themes[0][field] = Array.from({ length: count }, (_, i) => field === 'tags' ? String(i) : `https://themes.polaris.dev/${i}`);
  assert.throws(() => parseThemeStoreRegistry(value), { code: error });
}
const registry = count => ({ schema: 1, themes: Array.from({ length: count }, (_, i) => ({ ...item, id: `item-${i}`, short: `item-${i}` })) });
assert.equal(parseThemeStoreRegistry(registry(200)).themes.length, 200);
assert.throws(() => parseThemeStoreRegistry(registry(201)), { code: 'theme_store_items_invalid' });
assert.throws(() => parseThemeStoreRegistry({ schema: 1, themes: [item, item] }), { code: 'theme_store_id_invalid' });
assert.throws(() => parseThemeStoreRegistry({ schema: 1, themes: [item, { ...item, id: 'different' }] }), { code: 'theme_store_short_invalid' });
const custom = { url: 'https://themes.polaris.dev/catalog.json', name: 'Custom', enabled: true };
assert.deepEqual(validateThemeStoreSources({ sources: [custom] }), themeStoreSources([custom]));
assert.equal(contract.OFFICIAL_THEME_STORE_URL, 'https://raw.githubusercontent.com/XingLingQAQ/UptimePolaris-Themes/main/registry.json');
assert.equal(themeStoreSources([])[0].url, contract.OFFICIAL_THEME_STORE_URL);
assert.equal(validateThemeStoreSources({ sources: Array.from({ length: 10 }, (_, i) => ({ ...custom, url: `https://themes.polaris.dev/${i}` })) }).length, 11);
assert.equal(validateThemeStoreSources({ sources: [{ url: contract.OFFICIAL_THEME_STORE_URL, enabled: false, builtin: true }] })[0].enabled, false);
for (const [sources, code] of [
  [[custom, custom], 'theme_store_source_duplicate'],
  [[{ ...custom, url: contract.OFFICIAL_THEME_STORE_URL }, { ...custom, url: 'HTTPS://RAW.GITHUBUSERCONTENT.COM:443/XingLingQAQ/UptimePolaris-Themes/main/registry.json' }], 'theme_store_source_duplicate'],
  [[{ ...custom, builtin: true }], 'theme_store_sources_invalid'],
  [[{ ...custom, enabled: 1 }], 'theme_store_sources_invalid'],
  [[{ ...custom, url: 'https://127.0.0.1/a' }], 'theme_store_url_invalid'],
  [Array.from({ length: 11 }, (_, i) => ({ ...custom, url: `https://themes.polaris.dev/${i}` })), 'theme_store_sources_limit'],
]) assert.throws(() => validateThemeStoreSources({ sources }), { code });
for (const value of [null, [], {}, { sources: null }, { sources: [], extra: 1 }]) assert.throws(() => validateThemeStoreSources(value), { code: 'theme_store_sources_invalid' });
for (const value of [undefined, null, '']) assert.equal(themeInstallChecksum(value), null);
assert.equal(themeInstallChecksum(item.sha256), item.sha256.toLowerCase());
for (const value of [1, {}, 'ab', 'g'.repeat(64), 'a'.repeat(64) + '\n']) assert.throws(() => themeInstallChecksum(value), { code: 'theme_checksum_invalid' });
assert.equal(themeStoreCatalogItem(item, custom.url, null).installed, false);
assert.equal(themeStoreCatalogItem(item, custom.url, '2.0.0').updateAvailable, false);
assert.equal(themeStoreCatalogItem(item, custom.url, '3.0.0').updateAvailable, true);
const example = parseThemeStoreRegistryText(readFileSync('test/fixtures/theme-store-example.json', 'utf8'));
const manifest = JSON.parse(readFileSync('examples/themes/polaris-simple/polaris-theme.json', 'utf8'));
assert.equal(example.themes[0].id, manifest.id);
assert.equal(example.themes[0].version, manifest.version);
assert.deepEqual(example.themes[0].targets, [...new Set(manifest.themes.map(row => row.target))]);
assert.equal(example.themes[0].sha256, createHash('sha256').update(readFileSync('examples/themes/polaris-simple/polaris-simple.zip')).digest('hex'));
console.log(`PASS shared theme store: ${fixture.registryCases.length} registry cases, ${fixture.urlCases.length} URL cases, bounds, sources, checksums and example ZIP`);
