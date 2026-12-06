/* 验证清单行 GPU 摘要：单卡与多卡聚合、缺失读数、温度阈值、空值与错误数据，以及徽章渲染。
 * Check the fleet-row GPU summary: single and multi-GPU aggregation, missing readings, temperature thresholds, empty and malformed input, and badge rendering. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { createTranslator } = require('use-intl');
async function load(path) {
  const compiled = await build({ entryPoints: [path], bundle: true, write: false, format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);
}
const { gpuSummary, gpuTemperatureTone } = await load('frontend/src/admin/agents/gpuSummary.ts');
const { formatBytes, formatOneDecimal } = await load('frontend/src/admin/format.ts');

// Parsing and aggregation
for (const value of [undefined, null, '', '[]', 'null', '{bad', '{}', '"x"', '[{"index":-1,"name":"GPU"}]', '[{"index":0}]', '[{"index":0,"name":"","util_pct":1}]']) {
  assert.equal(gpuSummary(value), null, `no summary for ${JSON.stringify(value)}`);
}
const single = gpuSummary(JSON.stringify([{ index: 0, name: 'NVIDIA RTX 4090', vendor: 'NVIDIA', util_pct: 37.25, mem_used_bytes: 6 * 1024 ** 3, mem_total_bytes: 24 * 1024 ** 3, temp_c: 64.4, power_w: 180 }]));
assert.deepEqual(single, {
  count: 1, util_pct: 37.25, mem_used_bytes: 6 * 1024 ** 3, mem_total_bytes: 24 * 1024 ** 3, temp_c: 64.4,
  lines: [{ index: 0, name: 'NVIDIA RTX 4090', util_pct: 37.25, mem_used_bytes: 6 * 1024 ** 3, mem_total_bytes: 24 * 1024 ** 3, temp_c: 64.4 }],
});
const multi = gpuSummary(JSON.stringify([
  { index: 0, name: 'GPU 0', util_pct: 10, mem_used_bytes: 100, mem_total_bytes: 1000, temp_c: 70 },
  { index: 1, name: 'GPU 1', util_pct: 95.5, mem_used_bytes: 200, mem_total_bytes: 1000, temp_c: 88 },
  { index: 2, name: 'GPU 2', util_pct: 50, mem_used_bytes: 300, mem_total_bytes: 1000, temp_c: 40 },
]));
assert.equal(multi.count, 3);
assert.equal(multi.util_pct, 95.5, 'peak utilization across GPUs');
assert.equal(multi.mem_used_bytes, 600, 'sum of reported used bytes');
assert.equal(multi.mem_total_bytes, 3000, 'sum of reported total bytes');
assert.equal(multi.temp_c, 88, 'peak temperature across GPUs');
assert.equal(multi.lines.length, 3);
// Partial metrics: each aggregate ignores GPUs that did not report that metric.
const partial = gpuSummary(JSON.stringify([
  { index: 0, name: 'Has util', util_pct: 12.5, temp_c: 60 },
  { index: 1, name: 'Has memory', mem_used_bytes: 5, mem_total_bytes: 10 },
  { index: 2, name: 'Minimal' },
]));
assert.deepEqual(
  { util: partial.util_pct, used: partial.mem_used_bytes, total: partial.mem_total_bytes, temp: partial.temp_c },
  { util: 12.5, used: 5, total: 10, temp: 60 },
);
assert.deepEqual(partial.lines[2], { index: 2, name: 'Minimal', util_pct: null, mem_used_bytes: null, mem_total_bytes: null, temp_c: null });
const nullable = gpuSummary(JSON.stringify([{ index: 1, name: 'Unknown metrics', util_pct: null, temp_c: null, mem_used_bytes: null, mem_total_bytes: null }]));
assert.deepEqual([nullable.util_pct, nullable.mem_used_bytes, nullable.mem_total_bytes, nullable.temp_c], [null, null, null, null]);
assert.equal(nullable.count, 1, 'a GPU with no readings still counts');
// Temperature thresholds match the hardware cards: 85 warning, 95 danger.
for (const [temp, expected] of [[null, 'normal'], [-100, 'normal'], [84.9, 'normal'], [85, 'warning'], [94.9, 'warning'], [95, 'danger'], [250, 'danger']]) {
  assert.equal(gpuTemperatureTone(temp), expected, `tone at ${temp}`);
}
// Invalid payloads, as rejected by the shared contract, read as no summary.
for (const gpus of [
  [{ index: 0, name: 'GPU', util_pct: 101 }], [{ index: 0, name: 'GPU', mem_used_bytes: 2, mem_total_bytes: 1 }],
  [{ index: 0, name: 'GPU' }, { index: 0, name: 'GPU' }], [{ index: 0.5, name: 'GPU' }], [{ index: 0, name: 'GPU', vendor: null }],
  Array.from({ length: 17 }, (_, index) => ({ index, name: 'GPU' })),
]) assert.equal(gpuSummary(JSON.stringify(gpus)), null);

// Badge rendering
const source = readFileSync('frontend/src/admin/agents/AgentsPage.tsx', 'utf8');
const start = source.indexOf('function GpuSummaryBadge(');
const end = source.indexOf('\nfunction AgentRow(', start);
assert.ok(start > 0 && end > start);
const compiled = await build({ stdin: { contents: source.slice(start, end) + '\nexport { GpuSummaryBadge };', resolveDir: process.cwd(), loader: 'tsx' }, write: false, format: 'cjs', jsx: 'transform' });
const catalogs = Object.fromEntries(['en-US', 'zh-CN', 'zh-HK', 'zh-TW', 'ja-JP', 'ko-KR', 'fr-FR', 'pt-BR', 'ru-RU'].map(locale => [locale, JSON.parse(readFileSync(`frontend/src/locales/admin/${locale}.json`, 'utf8'))]));
let locale = 'en-US';
let tooltipContent;
const icon = () => null;
const bindings = {
  React, useMemo: fn => fn(),
  useTranslations: () => createTranslator({ locale, messages: { admin: catalogs[locale] }, namespace: 'admin.agents' }),
  Gpu: icon, AlertTriangle: icon, clsx: require('clsx'), gpuTemperatureTone, formatBytes, formatOneDecimal,
  Tooltip: props => { tooltipContent = props.content; return props.children; },
};
const module = { exports: {} };
Function('module', 'exports', ...Object.keys(bindings), compiled.outputFiles[0].text)(module, module.exports, ...Object.values(bindings));
const agent = { id: 'a', name: 'gpu-host' };
const render = summary => renderToStaticMarkup(module.exports.GpuSummaryBadge({ agent, summary, t: bindings.useTranslations() }));
const tooltip = summary => { render(summary); return renderToStaticMarkup(tooltipContent); };

let html = render(single);
assert.match(html, /aria-label="GPU summary for gpu-host"/);
assert.match(html, /flex-wrap/);
assert.match(html, /GPU<\/span><span class="whitespace-nowrap">37\.3%<\/span><span aria-hidden="true">·<\/span><span class="whitespace-nowrap">6\.0 GB \/ 24\.0 GB<\/span>/);
assert.match(html, /·<\/span><span class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-default-500">64\.4 °C/);
assert.doesNotMatch(html, /×|High temperature|text-warning-700|text-danger-600|AlertTriangle/);
assert.match(tooltip(single), /NVIDIA RTX 4090/);
assert.match(tooltip(single), /37\.3% · 6\.0 GB \/ 24\.0 GB · 64\.4 °C/);
assert.doesNotMatch(tooltip(single), /NVIDIA NVIDIA| · NVIDIA/, 'vendor is not part of the fleet tooltip');

html = render(multi);
assert.match(html, /GPU 3×<\/span><span class="whitespace-nowrap">95\.5%<\/span><span aria-hidden="true">·<\/span><span class="whitespace-nowrap">600 B \/ 2\.9 KB<\/span>/, '3000 bytes formats with the shared byte formatter');
assert.match(html, /text-warning-700 dark:text-warning-400/);
assert.match(html, /class="sr-only">High temperature/);
assert.match(html, /88 °C/);
assert.match(tooltip(multi), /GPU 0[\s\S]*GPU 1[\s\S]*GPU 2/);
assert.match(tooltip(multi), /GPU 1<\/span><span[^>]*>95\.5% · 200 B \/ 1000 B · 88 °C/);
html = render({ ...multi, temp_c: 96.25 });
assert.match(html, /text-danger-600 dark:text-danger-400/);
assert.match(html, /96\.3 °C/);
html = render({ ...multi, temp_c: 84.9 });
assert.doesNotMatch(html, /High temperature|text-warning-700|text-danger-600/);
html = render(partial);
assert.match(html, /GPU 3×<\/span><span class="whitespace-nowrap">12\.5%<\/span><span aria-hidden="true">·<\/span><span class="whitespace-nowrap">5 B \/ 10 B<\/span><span aria-hidden="true">·<\/span><span class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-default-500">60 °C/);
assert.match(tooltip(partial), /Minimal<\/span><span[^>]*>No readings</);
assert.match(tooltip(partial), /Has memory<\/span><span[^>]*>5 B \/ 10 B/);assert.match(tooltip(partial), /Has util<\/span><span[^>]*>12\.5% · 60 °C/);
html = render(nullable);
assert.match(html, /GPU<\/span><\/span>$/, 'no readings render no empty metric span');
assert.doesNotMatch(html, /°C| \/ /);
const tempOnly = gpuSummary(JSON.stringify([{ index: 0, name: 'Thermal Only', temp_c: 68 }]));
html = render(tempOnly);
assert.doesNotMatch(html, /·/, 'temperature-only GPU omits leading dot separator');
assert.match(html, /GPU<\/span><span class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-default-500">68 °C/);
const identicalDual = gpuSummary(JSON.stringify([{ index: 0, name: 'RTX 4090', util_pct: 20 }, { index: 1, name: 'RTX 4090', util_pct: 80 }]));
assert.deepEqual(identicalDual.lines.map(line => line.index), [0, 1]);
assert.match(tooltip(identicalDual), /RTX 4090[\s\S]*20\.0%[\s\S]*RTX 4090[\s\S]*80\.0%/);

for (locale of Object.keys(catalogs)) {
  html = render(multi);
  assert.ok(html.includes(catalogs[locale].agents.gpuSummaryLabel));
  assert.ok(html.includes(catalogs[locale].agents.hardwareHighTemperature));
  assert.ok(html.includes(catalogs[locale].agents.gpuSummaryFor.replace('{name}', 'gpu-host')));
  const tip = tooltip(partial);
  assert.ok(tip.includes(catalogs[locale].agents.gpuSummaryNone));
  assert.doesNotMatch(html + tip, /admin\.agents\.|\?\?\?/);
}
const page = readFileSync('frontend/src/admin/agents/AgentsPage.tsx', 'utf8');
const row = page.slice(page.indexOf('function AgentRow('), page.indexOf('function AgentRow(') + 16000);
assert.match(row, /gpuSummary\(agent\.gpus_json\)/);
assert.match(row, /\{gpu \? <GpuSummaryBadge agent=\{agent\} t=\{t\} summary=\{gpu\} \/> : null\}/, 'rows without GPU data render nothing');
console.log('PASS fleet GPU summary: parsing via shared contract, single and multi-GPU aggregation, partial metrics, temperature thresholds, badge and tooltip in nine locales');
