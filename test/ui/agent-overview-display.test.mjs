/* 验证 Agent 概览条的三处修复：OS 汇总截断、上报新鲜度口径、地区条比例。
 * Check the three fleet-overview fixes: OS mix truncation, recency bucket source, and region bar scaling. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const esbuild = require('esbuild');

const source = readFileSync('frontend/src/admin/agents/FleetOverview.tsx', 'utf8');
const compiled = await esbuild.build({
  stdin: { contents: source.replace(/^import[\s\S]*?;\r?\n/gm, ''), resolveDir: process.cwd(), loader: 'tsx' },
  write: false, format: 'cjs', jsx: 'transform',
});

// The motion stub keeps framer-motion props out of the static markup so width assertions see only style widths.
// motion 替身把 framer-motion 的属性挡在静态标记外，宽度断言只看 style 宽度。
const motionSpan = (props) => {
  const { initial, animate, transition, ...rest } = props ?? {};
  return React.createElement('span', rest);
};
const lucideIcons = new Proxy({}, { get: (_, key) => () => React.createElement('i', { 'data-icon': String(key) }) });

const minAgent = (over) => ({
  id: 'a', name: 'A', os: 'Debian 12', active: true, online: true, last_reported_at: 1, stale_for_sec: null,
  version_state: 'current', probe_target_count: 0, probe_enabled: true, capabilities: [], cpu_usage: null,
  mem_used: null, mem_total: null, disk_used: null, disk_total: null, cpu_cores: null, region: null, ...over,
});
const agentId = (agent, index) => ({ ...minAgent({}), ...agent, id: `a${index}`, name: `A${index}` });

const catalog = JSON.parse(readFileSync('frontend/src/locales/admin/en-US.json', 'utf8'));const bindings = {
  React,
  clsx: require('clsx'),
  useMemo: (fn) => fn(),
  useTranslations: (ns) => {
    const scope = ns || 'admin.agents';
    const tree = scope.split('.').reduce((acc, part) => acc?.[part], { admin: catalog });
    const translate = (key, values) => {
      const template = tree?.[key] ?? key;
      return typeof template === 'string' && values
        ? template.replace(/\{(\w+)[^}]*\}/g, (_, name) => String(values[name]))
        : String(template);
    };
    return translate;
  },
  AnimatedNumber: ({ value }) => React.createElement('span', null, value),
  Meter: ({ value }) => React.createElement('meter', { value }),
  motion: { span: motionSpan },
  useReducedMotion: () => true,
  useLocale: () => ({ locale: 'en-US' }),
  StatBand: ({ children }) => React.createElement('div', null, children),
  OsBadge: ({ os }) => React.createElement('span', null, `[${os}]`),
  OsGlyph: ({ os }) => React.createElement('span', { 'data-os-glyph': os }, `[${os}]`),
  ...Object.fromEntries(['Activity', 'ArrowUpCircle', 'CheckCircle2', 'CircleSlash', 'Clock', 'Earth', 'Flame', 'Gauge', 'Layers', 'ShieldAlert', 'WifiOff'].map((name) => [name, lucideIcons[name]])),
  CountryFlag: ({ code }) => React.createElement('span', { 'data-flag': code }),
  PanelHeader: ({ title }) => React.createElement('h3', null, title),
  peakResourcePercent: () => null,
  countryOf: (region) => {
    const last = typeof region === 'string' ? (region.split(',').pop()?.trim() ?? '') : '';
    return /^[A-Za-z]{2}$/.test(last) ? last.toUpperCase() : null;
  },
  formatBytes: (v) => `${v} B`,
  percentOf: () => null,
  loadTone: () => 'up',
};
const module = { exports: {} };
Function('module', 'exports', ...Object.keys(bindings), compiled.outputFiles[0].text)(module, module.exports, ...Object.values(bindings));
const { FleetOverview, FleetInsights } = module.exports;

const summary = (over) => ({ online: 0, offline: 0, neverReported: 0, paused: 0, total: 0, latestVersion: null, ...over });
const overview = (agents, summ = summary({ total: agents.length })) =>
  renderToStaticMarkup(React.createElement(FleetOverview, { agents, summary: summ, now: 1000, stateFilter: null, onFilter: () => {} }));

// 1. OS mix in FleetMetaBar: up to eight OS families render inline; beyond eight, seven render plus a +N overflow badge whose tooltip lists the rest.
{
  const os = (family, index) => agentId({ os: `${family} 1`, name: family }, index);
  const families = ['Debian', 'Ubuntu', 'Alpine', 'CentOS', 'Fedora', 'Rocky', 'Alma', 'Arch', 'Void'];
  const nine = families.map((family, index) => os(family, index));
  const html = overview(nine, summary({ total: 9 }));
  const osSection = html.slice(html.indexOf('>OS</span>'));
  const glyphs = [...osSection.matchAll(/data-os-glyph="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(glyphs.length, 7, 'seven OS glyphs render before overflow');
  assert.match(osSection, /\+2/, 'overflow badge shows the hidden count');
  const badge = /title="([^"]*)"[^>]*>\+2/.exec(osSection)?.[1] ?? '';
  assert.match(badge, /Arch 1 · 1/, 'overflow tooltip lists the remaining OS and count');
  assert.match(badge, /Void 1 · 1/, 'overflow tooltip lists all remaining OS families');

  const eight = families.slice(0, 8).map((family, index) => os(family, index));
  const eightSection = overview(eight, summary({ total: 8 }));
  assert.doesNotMatch(eightSection.slice(eightSection.indexOf('>OS</span>')), /\+\d/, 'no overflow badge when eight or fewer families');
}

// 2. Recency: stale_for_sec wins over the client clock; null falls back to now - last_reported_at.
{
  // Both report last_reported_at=400s ago (would bucket as 5-30m), but the server
  // says one machine is 120s stale and the other 45s.
  // 两台的 last_reported_at 都是 400 秒前（按客户端时钟应落在 5-30m 桶），
  // 但服务端 stale_for_sec 分别是 120 秒和 45 秒。
  const stale = [agentId({ stale_for_sec: 120, last_reported_at: 400 }, 0), agentId({ stale_for_sec: 45, last_reported_at: 400 }, 1)];
  const byStale = overview(stale, summary({ online: 2, total: 2 }));
  assert.match(byStale, /1-5m<span[^>]*>1<\/span>/, 'server stale_for_sec drives the bucket');
  assert.match(byStale, /&lt;1m<span[^>]*>1<\/span>/);
  assert.doesNotMatch(byStale, /5-30m<span[^>]*>[12]<\/span>/, 'client clock no longer overrides the server figure');

  const noStale = [agentId({ stale_for_sec: null, last_reported_at: 950 }, 0)];
  assert.match(overview(noStale), /&lt;1m<span[^>]*>1<\/span>/, 'client clock fallback still buckets');

  const never = [agentId({ stale_for_sec: null, last_reported_at: null, online: null }, 0)];
  assert.match(overview(never), /&gt;30m<span[^>]*>1<\/span>/, 'never-reported stays in the oldest bucket');

  const paused = [agentId({ active: false, online: null, last_reported_at: null, stale_for_sec: null }, 0)];
  assert.match(overview(paused), /Report recency/, 'paused agents still render the card');
}

// 3. Region rows: discrete per-machine lights (no grey track), counts without "2/2" when all online.
{
  const region = (code, total, online) =>
    Array.from({ length: total }, (_, i) =>
      agentId({ region: `City, ${code}`, online: i < online, stale_for_sec: 10, name: `${code}${i}` }, total * 100 + i));
  const agents = [...region('JP', 3, 3), ...region('SG', 2, 2), ...region('US', 2, 1)];
  const html = renderToStaticMarkup(React.createElement(FleetInsights, { agents, onOpen: () => {} }));
  assert.doesNotMatch(html, /polaris-rail-empty/, 'no full-width grey track behind the region lights');
  const rowHtml = (code, next) => html.slice(html.indexOf(`data-flag="${code}"`), next ? html.indexOf(`data-flag="${next}"`) : undefined);
  const lightTitles = (code, next) => [...rowHtml(code, next).matchAll(/title="[^"]* · (Online|Offline|Never reported|Paused)"/g)].map((m) => m[0]);
  const jp = lightTitles('JP', 'SG');
  assert.equal(jp.length, 3, 'one light per machine with a status tooltip');
  assert.ok(jp.every((title) => title.endsWith('Online"')), 'all-online region lights are all green');
  assert.ok(rowHtml('SG', 'US').match(/title="[^" ]+0 · Online"/) !== null, 'lights keep their machine names');
  const us = lightTitles('US', null);
  assert.equal(us.length, 2, 'partial regions keep one light per machine including offline ones');
  assert.ok(us.some((title) => title.endsWith('Offline"')), 'offline machines show their own red light');

  // Counts: all-online regions read as count + share; partial ones as red online/total.
  assert.match(html, /<span class="font-semibold text-\[var\(--polaris-ink\)\]">3<\/span><span class="ml-1">43%<\/span>/, 'all-online region shows count and fleet share');
  assert.match(html, /<span class="font-semibold text-danger-600">1<\/span><span>\/2<\/span>/, 'partial region shows red online/total');
  assert.doesNotMatch(html, /font-semibold text-\[var\(--polaris-ink\)\]">\d+<\/span><span>\//, 'all-online regions never render n/n');

  // Large regions collapse to a trackless proportional bar sized against the largest region.
  const many = region('DE', 20, 18);
  const big = renderToStaticMarkup(React.createElement(FleetInsights, { agents: many, onOpen: () => {} }));
  assert.doesNotMatch(big, /polaris-rail-empty/, 'collapsed bar also has no grey track');
  assert.match(big, /width:100%/, 'largest region spans the full width');
  const partial = renderToStaticMarkup(React.createElement(FleetInsights, { agents: [...region('DE', 20, 18), ...region('FR', 17, 17)], onOpen: () => {} }));
  assert.match(partial, /width:85%/, 'smaller region scales against the largest');
  assert.match(partial, /width:90%/, 'green plus danger segments carry the online share');
}

// 4. familyOf: multi-word distros keep their own row instead of folding into "linux".
{
  const mix = ['Linux Mint 21', 'Raspberry Pi OS', 'Ubuntu 22.04', 'Ubuntu 24.04', 'Debian 12'].map((os, i) => agentId({ os, name: os }, i));
  const html = overview(mix, summary({ total: 5 }));
  const osStart = html.indexOf('>OS</span>');
  assert.ok(osStart > -1, 'FleetMetaBar renders the OS mix section');
  const cell = html.slice(osStart);
  const mixRows = [...cell.matchAll(/title="([^"]*) · (\d+)"/g)].map((m) => [m[1], Number(m[2])]);
  assert.deepEqual(mixRows, [['Ubuntu 22.04', 2], ['Linux Mint 21', 1], ['Raspberry Pi OS', 1], ['Debian 12', 1]], 'Linux Mint and Raspberry Pi stay separate from other linux families');
}

// 5. New OS marks: Armbian draws its own emblem; Mint/Raspberry/Proxmox/NixOS/Kali/Void/Synology/Unraid resolve before generic linux.
{
  const source = readFileSync('frontend/src/admin/components/OsBadge.tsx', 'utf8');
  const compiledOs = await esbuild.build({
    stdin: { contents: source.replace(/^import[\s\S]*?;\r?\n/gm, '').replace('export function', 'function') + '\nexport { OsBadge };', resolveDir: process.cwd(), loader: 'tsx' },
    write: false, format: 'cjs', jsx: 'transform',
  });
  const osBindings = {
    React,
    Server: () => null,
    SimpleMark: ({ icon }) => React.createElement('span', { 'data-mark': icon.title }),
    GlyphTile: ({ children }) => React.createElement('span', null, children),
    ...require('simple-icons'),
  };
  const osModule = { exports: {} };
  Function('module', 'exports', ...Object.keys(osBindings), compiledOs.outputFiles[0].text)(osModule, osModule.exports, ...Object.values(osBindings));
  const { OsBadge } = osModule.exports;
  const markOf = (os) => {
    const html = renderToStaticMarkup(React.createElement(OsBadge, { os }));
    return /data-mark="([^"]*)"/.exec(html)?.[1] ?? (/aria-label="Armbian"/.test(html) ? 'Armbian' : null);
  };
  assert.equal(markOf('Armbian 24'), 'Armbian', 'Armbian renders its custom emblem');
  assert.match(renderToStaticMarkup(React.createElement(OsBadge, { os: 'Armbian 24' })), /#D83A2E/, 'Armbian emblem uses its coral red');
  assert.equal(markOf('Linux Mint 21.3'), 'Linux Mint', 'multi-word distro names resolve before generic linux');
  assert.equal(markOf('Raspberry Pi OS'), 'Raspberry Pi');
  assert.equal(markOf('Proxmox VE 8'), 'Proxmox');
  assert.equal(markOf('pve 8.2'), 'Proxmox');
  assert.equal(markOf('NixOS 24.11'), 'NixOS');
  assert.equal(markOf('Raspbian 12'), 'Raspberry Pi');
  assert.equal(markOf('Kali Linux 2025.1'), 'Kali Linux');
  assert.equal(markOf('Void Linux'), 'Void Linux');
  assert.equal(markOf('Synology DSM 7.2'), 'Synology');
  assert.equal(markOf('Unraid 7.0'), 'Unraid');
  assert.equal(markOf('Ubuntu 24.04'), 'Ubuntu', 'generic distros still resolve');
  assert.equal(markOf('Linux 6.1'), 'Linux', 'plain linux still falls through to the generic mark');
}

// 6. SimpleMark lifts mid-dark brand marks (e.g. Debian #A81D33) in HSL in dark mode so saturation stays crisp.
{
  const source = readFileSync('frontend/src/admin/notifications/ProviderLogo.tsx', 'utf8');
  const compiledLogo = await esbuild.build({
    stdin: {
      contents: source
        .replace(/^import[\s\S]*?;\r?\n/gm, '')
        .replace(/^export type .*?;\r?\n/gm, '')
        .replace(/export function /g, 'function ') + '\nexport { SimpleMark };',
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    write: false, format: 'cjs', jsx: 'transform',
  });
  let currentTheme = 'dark';
  const logoBindings = {
    React,
    Bird: () => null,
    Megaphone: () => null,
    Webhook: () => null,
    useTheme: () => ({ resolvedTheme: currentTheme }),
    GlyphTile: ({ children }) => React.createElement('span', null, children),
    ...require('simple-icons'),
  };
  const logoModule = { exports: {} };
  Function('module', 'exports', ...Object.keys(logoBindings), compiledLogo.outputFiles[0].text)(logoModule, logoModule.exports, ...Object.values(logoBindings));
  const { SimpleMark } = logoModule.exports;
  const { siDebian, siApple, siUbuntu } = require('simple-icons');

  currentTheme = 'dark';
  const darkDebian = renderToStaticMarkup(React.createElement(SimpleMark, { icon: siDebian, px: 17 }));
  assert.match(darkDebian, /fill="#e6425c"/i, 'Debian lifts to vivid crimson-rose in dark mode instead of desaturated dusty pink');
  const darkUbuntu = renderToStaticMarkup(React.createElement(SimpleMark, { icon: siUbuntu, px: 17 }));
  assert.match(darkUbuntu, /fill="#E95420"/i, 'bright brand colours stay untouched in dark mode');
  const darkApple = renderToStaticMarkup(React.createElement(SimpleMark, { icon: siApple, px: 17 }));
  assert.match(darkApple, /fill="currentColor"/, 'near-black marks still use currentColor ink');

  currentTheme = 'light';
  const lightDebian = renderToStaticMarkup(React.createElement(SimpleMark, { icon: siDebian, px: 17 }));
  assert.match(lightDebian, /fill="#A81D33"/i, 'light mode keeps Debian vendor colour untouched');
}

console.log('PASS fleet overview: OS mix truncation, stale_for_sec recency, discrete region lights, and new OS marks');
