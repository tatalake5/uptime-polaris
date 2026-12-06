import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export const fixture = JSON.parse(readFileSync('test/fixtures/page-layout.json', 'utf8'));
export const clone = value => structuredClone(value);
export const layoutToken = 'layout-fixture';
export const layout = (view, blocks) => ({ version: 1, [view]: { blocks } });
export const block = (type, props = {}) => ({ id: type, type, visible: true, props });

export function layoutCases() {
  const cases = [];
  const add = (kind, value, valid, name) => cases.push({ kind, value, valid, name });
  for (const [kind, views] of Object.entries(fixture.builtins)) {
    add(kind, { version: 1 }, true, 'minimal');
    for (const [view, types] of Object.entries(views)) {
      for (const type of types) add(kind, layout(view, [block(type)]), true, type);
      for (const custom of fixture.custom) {
        add(kind, layout(view, [{ ...block(custom.type, custom.props), collapsed: false }]), true, custom.type);
        add(kind, layout(view, [{ id: 'missing', type: custom.type, visible: true }]), custom.type === 'divider', 'missing props');
        const required = custom.type === 'custom_html' ? { html: 'x' } : custom.type === 'divider' ? {} : { content: 'x' };
        add(kind, layout(view, [block(custom.type, required)]), true, 'minimal props');
      }
      for (const [type, key, values] of [['custom_notice', 'tone', ['info', 'success', 'warning', 'danger']], ['custom_markdown', 'cardStyle', ['card', 'well', 'plain']], ['divider', 'spacing', ['sm', 'md', 'lg']]]) {
        for (const value of values) add(kind, layout(view, [block(type, { ...fixture.custom.find(row => row.type === type).props, [key]: value })]), true, 'enum value');
      }
      for (const [type, props] of Object.entries(fixture.invalid_props)) {
        for (const value of props) add(kind, layout(view, [block(type, value)]), false, 'invalid props');
      }
      for (const row of fixture.invalid_blocks) add(kind, layout(view, [row]), false, 'invalid block');
      for (const type of Object.values(fixture.builtins).flatMap(Object.values).flat()) {
        if (!types.includes(type)) add(kind, layout(view, [block(type)]), false, 'wrong whitelist');
      }
      const b = block(types[0]);
      add(kind, layout(view, [b, b]), false, 'duplicate id');
      for (const count of [30, 31]) add(kind, layout(view, Array.from({ length: count }, (_, i) => ({ ...b, id: String(i) }))), count === 30, 'block count');
      for (const length of [1, 64, 65]) add(kind, layout(view, [{ ...b, id: '😀'.repeat(length) }]), length <= 64, 'id code points');
      for (const length of [64, 65]) add(kind, { ...layout(view, [b]), preset: '😀'.repeat(length) }, length <= 64, 'preset code points');
      for (const boundary of fixture.boundaries) {
        const props = fixture.custom.find(row => row.type === boundary.type).props;
        for (const n of [boundary.max, boundary.max + 1]) add(kind, layout(view, [block(boundary.type, { ...props, [boundary.field]: '😀'.repeat(n) })]), n === boundary.max, 'props code points');
      }
    }
    for (const view of ['list', 'detail']) if (!views[view]) add(kind, layout(view, []), false, 'unsupported view');
  }
  for (const value of fixture.invalid_configs) add('agent', value, false, 'invalid config');
  add('unknown', { version: 1 }, false, 'unknown kind');
  return cases;
}

export async function pageLayoutApiScenario(request, inspect) {
  const path = '/api/admin/panel-layouts';
  async function call(method, value, auth = true, raw) {
    const response = await request(path, {
      method,
      headers: { 'content-type': 'application/json', ...(auth ? { authorization: 'Bearer ' + layoutToken } : {}) },
      ...(method === 'GET' ? {} : { body: raw ?? JSON.stringify(value) }),
    });
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'same-origin');
    return { status: response.status, data: await response.json() };
  }
  for (const method of ['GET', 'PUT']) assert.deepEqual(await call(method, {}, false), { status: 401, data: { error: 'unauthorized' } });
  assert.deepEqual(await call('GET'), { status: 200, data: { layouts: {} } });
  const layouts = Object.fromEntries(Object.entries(fixture.builtins).filter(([kind]) => kind.startsWith('admin_')).map(([kind, views]) => [kind, {
    version: 1, preset: 'default', ...Object.fromEntries(Object.entries(views).map(([view, types]) => [view, { blocks: [...types.map(type => block(type)), ...fixture.custom.map(row => block(row.type, row.props))] }])),
  }]));
  const saved = { layouts };
  assert.deepEqual(await call('PUT', saved), { status: 200, data: saved });
  assert.deepEqual(await call('GET'), { status: 200, data: saved });
  assert.deepEqual(await inspect(), layouts);
  const invalid = [...fixture.invalid_requests, ...layoutCases().filter(row => row.kind.startsWith('admin_') && !row.valid).map(row => ({ layouts: { [row.kind]: row.value } }))];
  for (const value of invalid) {
    assert.deepEqual(await call('PUT', value), { status: 400, data: { error: 'invalid_panel_layout' } });
  }
  for (const raw of ['{', '{"layouts":{}} {}', 'null', '[]']) assert.deepEqual(await call('PUT', null, true, raw), { status: 400, data: { error: 'invalid_panel_layout' } });
  assert.deepEqual(await call('GET'), { status: 200, data: saved });
  assert.deepEqual(await inspect(), layouts);
  const only = { layouts: { admin_ai: layouts.admin_ai } };
  assert.deepEqual(await call('PUT', only), { status: 200, data: only });
  assert.deepEqual(await call('GET'), { status: 200, data: only });
  assert.deepEqual(await call('PUT', { layouts: {} }), { status: 200, data: { layouts: {} } });
  assert.deepEqual(await call('GET'), { status: 200, data: { layouts: {} } });
}

export async function presentationLayoutScenario(request) {
  const auth = { authorization: 'Bearer ' + layoutToken, 'content-type': 'application/json' };
  const read = async path => (await request(path, { headers: auth })).json();
  let state = await read('/api/admin/presentation');
  for (const kind of ['agent', 'monitor', 'ai']) {
    assert.equal((await read('/api/public/config?preview=' + kind)).presentation.pageLayout, null);
    const views = fixture.builtins[kind];
    state.config.pages[kind].themeOptions.pageLayout = { version: 1, ...Object.fromEntries(Object.entries(views).map(([view, types]) => [view, { blocks: types.map(type => block(type)) }])) };
  }
  const save = async config => {
    const response = await request('/api/admin/presentation', { method: 'PUT', headers: auth, body: JSON.stringify({ config, revision: state.revision }) });
    return { status: response.status, data: await response.json() };
  };
  let response = await save(state.config);
  assert.equal(response.status, 200); state = response.data;
  for (const kind of ['agent', 'monitor', 'ai']) {
    const expected = clone(state.config.pages[kind].themeOptions.pageLayout);
    assert.deepEqual((await read('/api/public/config?preview=' + kind)).presentation.pageLayout, expected);
    const bad = clone(state.config);
    bad.pages[kind].themeOptions.pageLayout.version = 2;
    assert.deepEqual(await save(bad), { status: 400, data: { error: 'invalid_presentation' } });
    assert.deepEqual((await read('/api/admin/presentation')).config, state.config);
  }
  for (const kind of ['agent', 'monitor', 'ai']) state.config.pages[kind].themeOptions.pageLayout = null;
  response = await save(state.config); assert.equal(response.status, 200);
  for (const kind of ['agent', 'monitor', 'ai']) assert.equal((await read('/api/public/config?preview=' + kind)).presentation.pageLayout, null);
}
