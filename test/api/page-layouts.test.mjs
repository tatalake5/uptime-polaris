import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { applyD1Migrations } from '../helpers/apply-d1-migrations.mjs';
import { workerBundlePlugins } from '../helpers/bundle-worker.mjs';
import { fixture, layoutCases, pageLayoutApiScenario, presentationLayoutScenario, layout, block, layoutToken } from './page-layout-scenario.mjs';

const bundle = await build({ stdin: { contents: "export * from './shared/page-layout'; export * from './shared/presentation'; export * from './shared/builtin-theme';", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, format: 'esm' });
const shared = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
assert.deepEqual(shared.PAGE_LAYOUT_BUILTINS, fixture.builtins);
let count = 0;
for (const row of layoutCases()) {
  assert.equal(shared.validatePageLayout(row.kind, row.value), row.valid, `${row.kind}: ${row.name}`);
  if (row.valid) assert.deepEqual(shared.parsePageLayout(row.kind, row.value), row.value);
  else assert.throws(() => shared.parsePageLayout(row.kind, row.value), { code: row.kind.startsWith('admin_') ? 'invalid_panel_layout' : 'invalid_page_layout' });
  if (['agent', 'monitor', 'ai'].includes(row.kind)) {
    assert.equal(shared.validateBuiltinThemeOptions(row.kind, { pageLayout: row.value }), row.valid || row.value === null);
    const config = shared.defaultPresentation(); config.pages[row.kind].themeOptions.pageLayout = row.value;
    assert.equal(shared.parsePresentation(config) !== null, row.valid || row.value === null);
  }
  count++;
}
for (const kind of Object.keys(fixture.builtins)) {
  const value = shared.defaultPageLayout(kind);
  assert.ok(shared.validatePageLayout(kind, value));
  assert.deepEqual(shared.pageLayoutPresets(kind), { default: value });
}
for (const kind of ['agent', 'monitor', 'ai']) {
  const config = shared.defaultPresentation();
  assert.equal(shared.resolveBuiltinPageView(kind, config.pages[kind]).pageLayout, null);
  const value = layout('list', [block('custom_html', { html: '<h1>😀</h1>' })]);
  config.pages[kind].themeOptions.pageLayout = value;
  assert.deepEqual(shared.resolveBuiltinPageView(kind, config.pages[kind]).pageLayout, value);
  assert.ok(shared.parsePresentation(config));
  config.pages[kind].themeOptions.pageLayout = null;
  assert.equal(shared.resolveBuiltinPageView(kind, config.pages[kind]).pageLayout, null);
  const full = { version: 1, ...Object.fromEntries(['list', 'detail'].map(view => [view, { blocks: Array.from({ length: 30 }, (_, i) => ({ ...block('custom_html', { html: '\u0000'.repeat(8000) }), id: String(i) })) }])) };
  config.pages[kind].themeOptions.pageLayout = full;
  assert.ok(shared.parsePresentation(config), 'full legal layout exceeds old 32KB cap');
}
const sizeSample = { html: '<>&\u2028\u2029😀\\u2028' };
assert.equal(shared.themeOptionsSize(sizeSample), 52);
for (const delta of [0, 1]) {
  const config = shared.defaultPresentation();
  const options = { payload: 'x'.repeat(shared.THEME_OPTIONS_MAX_BYTES - 14 + delta) };
  config.pages.monitor.theme = { short: 'fixture', theme: 'fixture', version: '1' };
  config.pages.monitor.themeOptions = options;
  assert.equal(shared.themeOptionsSize(options), shared.THEME_OPTIONS_MAX_BYTES + delta);
  assert.equal(shared.parsePresentation(config) !== null, delta === 0);
}
console.log(`PASS shared page layouts: ${count} cases, presets, theme passthrough and size limits`);

const worker = await build({ entryPoints: ['backends/worker/src/api.ts'], bundle: true, write: false, format: 'esm', target: 'es2022', logLevel: 'error', plugins: workerBundlePlugins(), footer: { js: 'export default { fetch: api.fetch.bind(api) };' } });
const mf = new Miniflare({ modules: true, script: worker.outputFiles[0].text, compatibilityDate: '2025-01-01', compatibilityFlags: ['nodejs_compat'], d1Databases: { DB: 'page-layouts' }, kvNamespaces: { CONFIG: 'page-layouts-config' }, bindings: { DATABASE_TYPE: 'd1', ADMIN_TOKEN: layoutToken } });
try {
  await applyD1Migrations(await mf.getD1Database('DB'));
  const request = (path, init) => mf.dispatchFetch('https://layout.test' + path, init);
  await pageLayoutApiScenario(request, async () => (await mf.getKVNamespace('CONFIG')).get('admin_panel_layouts', 'json'));
  await presentationLayoutScenario(request);
  console.log('PASS Worker D1 panel layouts and presentation API');
} finally { await mf.dispose(); }
