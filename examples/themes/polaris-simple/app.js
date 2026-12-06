(() => {
  const sdk = window.polarisTheme;
  if (!sdk) return;

  const target = document.body && document.body.dataset ? document.body.dataset.target || 'monitor' : 'monitor';
  const root = document.documentElement;
  const $ = (id) => (typeof document.getElementById === 'function' ? document.getElementById(id) : null);

  const state = {
    query: '',
    filter: 'all',
    items: [],
    historyById: new Map(),
    lastUpdated: null,
    options: {},
  };

  function readData(name) {
    try {
      if (typeof sdk.read === 'function') {
        return Promise.resolve(sdk.read(name)).catch(() => null);
      }
      if (typeof sdk.get === 'function') {
        return Promise.resolve(sdk.get('public.' + name)).catch(() => null);
      }
    } catch {
      return Promise.resolve(null);
    }
    return Promise.resolve(null);
  }

  function mergeOptions(config) {
    const fromConfig = (config && config.theme_settings && typeof config.theme_settings === 'object')
      ? config.theme_settings
      : {};
    const fromSdk = (sdk && sdk.options && typeof sdk.options === 'object')
      ? sdk.options
      : {};
    const merged = Object.assign({}, fromConfig, fromSdk);
    if (!merged.colorMode && config && config.presentation && typeof config.presentation.colorMode === 'string') {
      merged.colorMode = config.presentation.colorMode;
    }
    state.options = merged;
    return merged;
  }

  function clampNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  }

  function setAttr(el, key, value) {
    if (!el) return;
    if (el.dataset) el.dataset[key] = String(value);
    if (typeof el.setAttribute === 'function') {
      const attrName = 'data-' + key.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
      el.setAttribute(attrName, String(value));
    }
  }

  function applyOptions(options) {
    const opts = options && typeof options === 'object' ? options : state.options;
    const accent = typeof opts.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(opts.accent) ? opts.accent : '#E1251B';
    const colorMode = ['system', 'light', 'dark'].includes(opts.colorMode) ? opts.colorMode : 'system';
    const gridStyle = ['hairline', 'strong', 'ruled'].includes(opts.gridStyle) ? opts.gridStyle : 'hairline';
    const layout = ['grid', 'list'].includes(opts.layout) ? opts.layout : 'grid';
    const density = ['compact', 'normal', 'comfortable'].includes(opts.density) ? opts.density : 'normal';
    const columns = clampNumber(opts.columns, 1, 4, 3);
    const width = clampNumber(opts.width, 960, 1920, 1360);
    const radius = clampNumber(opts.radius, 0, 16, 0);
    const showIndexNumbers = opts.showIndexNumbers !== false;
    const brandKicker = typeof opts.brandKicker === 'string' && opts.brandKicker.trim()
      ? opts.brandKicker.trim()
      : 'POLARIS / LIVE STATUS';
    const footerNote = typeof opts.footerNote === 'string' ? opts.footerNote.trim() : '';

    if (root && root.style && typeof root.style.setProperty === 'function') {
      root.style.setProperty('--accent', accent);
      root.style.setProperty('--page-width', width + 'px');
      root.style.setProperty('--radius', radius + 'px');
      root.style.setProperty('--columns', String(columns));
    }
    setAttr(root, 'colorMode', colorMode);
    setAttr(root, 'gridStyle', gridStyle);
    setAttr(root, 'layout', layout);
    setAttr(root, 'density', density);
    setAttr(root, 'showIndex', showIndexNumbers ? 'true' : 'false');

    const kickerEl = $('brand-kicker');
    if (kickerEl) kickerEl.textContent = brandKicker;

    const noteEl = $('footer-note');
    if (noteEl) {
      noteEl.textContent = footerNote;
      noteEl.hidden = !footerNote;
    }

    return {
      showMetrics: opts.showMetrics !== false,
      showHistory: opts.showHistory !== false,
      pageLayout: opts.pageLayout,
    };
  }

  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeUrl(url) {
    const trimmed = String(url || '').trim();
    if (/^(https?:|mailto:|\/|#)/i.test(trimmed)) return trimmed;
    return '#';
  }

  function renderMarkdown(raw) {
    const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const inline = (str) => escapeHtml(str)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => `<a href="${escapeHtml(sanitizeUrl(href))}" target="_blank" rel="noopener noreferrer">${label}</a>`);
      if (trimmed.startsWith('### ')) out.push(`<h3>${inline(trimmed.slice(4))}</h3>`);
      else if (trimmed.startsWith('## ')) out.push(`<h2>${inline(trimmed.slice(3))}</h2>`);
      else if (trimmed.startsWith('# ')) out.push(`<h1>${inline(trimmed.slice(2))}</h1>`);
      else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) out.push(`<p>• ${inline(trimmed.slice(2))}</p>`);
      else out.push(`<p>${inline(trimmed)}</p>`);
    }
    return out.join('');
  }

  function sanitizeHtml(raw) {
    const html = String(raw || '');
    if (typeof DOMParser !== 'function') {
      return escapeHtml(html);
    }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const blocked = ['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'base', 'form'];
    for (const tag of blocked) {
      const nodes = doc.body.querySelectorAll(tag);
      for (const node of nodes) node.remove();
    }
    const all = doc.body.querySelectorAll('*');
    for (const el of all) {
      for (const attr of Array.from(el.attributes || [])) {
        const name = attr.name.toLowerCase();
        const val = String(attr.value || '').trim();
        if (name.startsWith('on') || ((name === 'href' || name === 'src' || name === 'xlink:href') && /^javascript:/i.test(val))) {
          el.removeAttribute(attr.name);
        }
      }
    }
    return doc.body.innerHTML;
  }

  function createCustomBlockElement(block) {
    const props = (block && block.props && typeof block.props === 'object') ? block.props : {};
    const section = document.createElement('section');
    section.className = 'block block-custom';
    setAttr(section, 'blockType', block.type);
    setAttr(section, 'customBlock', 'true');

    if (block.type === 'divider') {
      section.className = 'block block-divider';
      const inner = document.createElement('div');
      inner.className = 'divider-inner';
      const spacing = ['sm', 'md', 'lg'].includes(props.spacing) ? props.spacing : 'md';
      setAttr(inner, 'spacing', spacing);
      const left = document.createElement('span');
      left.className = 'divider-line';
      inner.append(left);
      if (typeof props.label === 'string' && props.label.trim()) {
        const label = document.createElement('span');
        label.textContent = props.label.trim();
        const right = document.createElement('span');
        right.className = 'divider-line';
        inner.append(label, right);
      }
      section.append(inner);
      return section;
    }

    const body = document.createElement('div');
    body.className = 'block-body custom-block-body';

    if (block.type === 'custom_notice') {
      const box = document.createElement('div');
      box.className = 'custom-notice';
      const tone = ['info', 'success', 'warning', 'danger'].includes(props.tone) ? props.tone : 'info';
      setAttr(box, 'tone', tone);
      const contentWrap = document.createElement('div');
      if (typeof props.title === 'string' && props.title.trim()) {
        const title = document.createElement('p');
        title.className = 'custom-notice-title';
        title.textContent = props.title.trim();
        contentWrap.append(title);
      }
      const p = document.createElement('p');
      p.className = 'custom-notice-text';
      p.textContent = String(props.content || '');
      contentWrap.append(p);
      box.append(contentWrap);
      if (props.dismissible) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'collapse-btn';
        btn.textContent = '×';
        btn.addEventListener('click', () => { section.hidden = true; });
        box.append(btn);
      }
      body.append(box);
    } else if (block.type === 'custom_markdown') {
      const wrap = document.createElement('div');
      wrap.className = 'custom-markdown' + (props.cardStyle === 'well' ? ' card-well' : '');
      if (typeof props.title === 'string' && props.title.trim()) {
        const h = document.createElement('h3');
        h.textContent = props.title.trim();
        wrap.append(h);
      }
      const content = document.createElement('div');
      content.innerHTML = renderMarkdown(props.content || '');
      wrap.append(content);
      body.append(wrap);
    } else if (block.type === 'custom_html') {
      const wrap = document.createElement('div');
      wrap.className = 'custom-html';
      if (typeof props.title === 'string' && props.title.trim()) {
        const h = document.createElement('h3');
        h.textContent = props.title.trim();
        wrap.append(h);
      }
      const content = document.createElement('div');
      content.innerHTML = sanitizeHtml(props.html || '');
      wrap.append(content);
      body.append(wrap);
    }

    section.append(body);
    return section;
  }

  function applyPageLayout(pageLayout) {
    const container = $('layout-root');
    if (!container || typeof container.querySelectorAll !== 'function') return;

    const existingCustom = container.querySelectorAll('[data-custom-block="true"]');
    for (const node of existingCustom) {
      if (typeof node.remove === 'function') node.remove();
    }

    const builtIns = new Map();
    const sections = container.querySelectorAll('section[data-block-type]');
    for (const sec of sections) {
      const type = sec.getAttribute('data-block-type');
      if (type) builtIns.set(type, sec);
    }

    const blocks = pageLayout && pageLayout.list && Array.isArray(pageLayout.list.blocks)
      ? pageLayout.list.blocks
      : null;
    if (!blocks || !blocks.length) return;

    const ordered = [];
    const seen = new Set();
    for (const block of blocks) {
      if (!block || typeof block.type !== 'string') continue;
      const isCustom = ['custom_notice', 'custom_markdown', 'custom_html', 'divider'].includes(block.type);
      let el = null;
      if (isCustom) {
        el = createCustomBlockElement(block);
      } else {
        el = builtIns.get(block.type) || null;
        if (el) seen.add(block.type);
      }
      if (!el) continue;
      el.hidden = block.visible === false;
      if (el.classList) {
        el.classList.toggle('is-collapsed', block.collapsed === true);
      }
      const btn = typeof el.querySelector === 'function' ? el.querySelector('[data-collapse-toggle]') : null;
      if (btn) {
        btn.setAttribute('aria-expanded', block.collapsed === true ? 'false' : 'true');
        btn.textContent = block.collapsed === true ? '+' : '−';
      }
      ordered.push(el);
    }

    for (const [type, sec] of builtIns.entries()) {
      if (!seen.has(type)) {
        sec.hidden = true;
        ordered.push(sec);
      }
    }

    if (typeof container.replaceChildren === 'function') {
      container.replaceChildren(...ordered);
    }
  }

  function wireCollapseButtons() {
    if (typeof document.querySelectorAll !== 'function') return;
    const buttons = document.querySelectorAll('[data-collapse-toggle]');
    for (const btn of buttons) {
      if (btn.dataset && btn.dataset.wired === '1') continue;
      if (btn.dataset) btn.dataset.wired = '1';
      btn.addEventListener('click', () => {
        const section = typeof btn.closest === 'function' ? btn.closest('section.block') : null;
        if (!section || !section.classList) return;
        const collapsed = section.classList.toggle('is-collapsed');
        btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        btn.textContent = collapsed ? '+' : '−';
      });
    }
  }

  function normalizeMonitorState(item) {
    if (item && (item.st === 1 || item.status === 'up')) return 'up';
    if (item && (item.st === 2 || item.status === 'warn' || item.status === 'degraded')) return 'warn';
    if (item && (item.st === 0 || item.status === 'down')) return 'down';
    return 'unknown';
  }

  function normalizeAgentState(item) {
    if (item && item.online === true) return 'up';
    if (item && item.online === false) return 'down';
    return 'unknown';
  }

  function stateLabel(st) {
    if (target === 'agent') {
      return st === 'up' ? 'ONLINE' : st === 'down' ? 'OFFLINE' : 'UNKNOWN';
    }
    return st === 'up' ? 'OPERATIONAL' : st === 'warn' ? 'DEGRADED' : st === 'down' ? 'OUTAGE' : 'UNKNOWN';
  }

  function formatPercent(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return '—';
    return num.toFixed(num >= 99.95 || num === 0 ? 0 : 1) + '%';
  }

  function formatLatency(val) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return '—';
    return Math.round(num) + ' ms';
  }

  function padIndex(i) {
    return String(i + 1).padStart(2, '0');
  }

  function renderKpis(items) {
    const container = $('kpi-grid');
    if (!container) return;

    const cells = [];
    const addCell = (label, value, sub, tone) => {
      const cell = document.createElement('div');
      cell.className = 'kpi-cell';
      const l = document.createElement('span');
      l.className = 'kpi-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'kpi-value' + (tone ? ' is-' + tone : '');
      v.textContent = value;
      const s = document.createElement('span');
      s.className = 'kpi-sub';
      s.textContent = sub;
      cell.append(l, v, s);
      cells.push(cell);
    };

    const total = items.length;
    if (target === 'agent') {
      const online = items.filter((i) => normalizeAgentState(i) === 'up').length;
      const offline = total - online;
      const avg = (fn) => {
        const vals = items.map(fn).filter((v) => Number.isFinite(v));
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : NaN;
      };
      const avgCpu = avg((i) => Number(i.cpu));
      const avgMem = avg((i) => Number(i.ram ?? i.mem));
      const avgDisk = avg((i) => Number(i.disk));
      addCell('ONLINE NODES', `${online}/${total}`, offline ? `${offline} OFFLINE` : 'ALL REPORTING', offline ? 'down' : 'ok');
      addCell('AVG CPU LOAD', formatPercent(avgCpu), 'FLEET MEAN', avgCpu > 85 ? 'accent' : '');
      addCell('AVG MEMORY', formatPercent(avgMem), 'ALLOCATED', avgMem > 85 ? 'warn' : '');
      addCell('AVG STORAGE', formatPercent(avgDisk), 'MOUNT USAGE', avgDisk > 90 ? 'down' : '');
    } else {
      const up = items.filter((i) => normalizeMonitorState(i) === 'up').length;
      const warn = items.filter((i) => normalizeMonitorState(i) === 'warn').length;
      const down = items.filter((i) => normalizeMonitorState(i) === 'down').length;
      const latencies = items.map((i) => Number(i.v ?? i.latency)).filter((v) => Number.isFinite(v) && v > 0);
      const avgLat = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null;
      const uptimes = items.map((i) => Number(i.uptime ?? i.uptime24h)).filter((v) => Number.isFinite(v));
      const avgUptime = uptimes.length ? (uptimes.reduce((a, b) => a + b, 0) / uptimes.length).toFixed(2) + '%' : (total ? ((up / total) * 100).toFixed(1) + '%' : '—');
      addCell('OPERATIONAL', `${up}/${total}`, down ? `${down} OUTAGE` : warn ? `${warn} DEGRADED` : 'ALL CLEAR', down ? 'down' : warn ? 'warn' : 'ok');
      addCell('AVAILABILITY', avgUptime, 'CURRENT WINDOW', '');
      addCell('MEAN LATENCY', avgLat !== null ? `${avgLat} ms` : '—', `${latencies.length} PROBES`, '');
      addCell('INCIDENTS', String(down + warn), down ? 'ACTION REQUIRED' : warn ? 'DEGRADED' : 'ZERO ACTIVE', down ? 'accent' : warn ? 'warn' : '');
    }

    container.replaceChildren(...cells);
  }

  function renderFilterTabs(items) {
    const tabsEl = $('filter-tabs');
    if (!tabsEl) return;

    const defs = target === 'agent'
      ? [
          { id: 'all', label: 'ALL', count: items.length },
          { id: 'up', label: 'ONLINE', count: items.filter((i) => normalizeAgentState(i) === 'up').length },
          { id: 'down', label: 'OFFLINE', count: items.filter((i) => normalizeAgentState(i) === 'down').length },
        ]
      : [
          { id: 'all', label: 'ALL', count: items.length },
          { id: 'up', label: 'UP', count: items.filter((i) => normalizeMonitorState(i) === 'up').length },
          { id: 'warn', label: 'WARN', count: items.filter((i) => normalizeMonitorState(i) === 'warn').length },
          { id: 'down', label: 'DOWN', count: items.filter((i) => normalizeMonitorState(i) === 'down').length },
        ];

    const nodes = defs.map((def) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-tab';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', state.filter === def.id ? 'true' : 'false');
      btn.textContent = `${def.label} (${def.count})`;
      btn.addEventListener('click', () => {
        state.filter = def.id;
        renderFilterTabs(state.items);
        renderItems();
      });
      return btn;
    });
    tabsEl.replaceChildren(...nodes);
  }

  function buildHistoryStrip(item, currentState) {
    const wrap = document.createElement('div');
    wrap.className = 'history-wrap';
    const strip = document.createElement('div');
    strip.className = 'history-strip';

    const rawHistory = state.historyById.get(String(item.id || item.name || ''))
      || (Array.isArray(item.history) ? item.history : null)
      || (Array.isArray(item.heartbeats) ? item.heartbeats : null);

    const slots = 24;
    const ticks = [];
    if (rawHistory && rawHistory.length) {
      const slice = rawHistory.slice(-slots);
      const pad = Math.max(0, slots - slice.length);
      for (let i = 0; i < pad; i++) {
        const t = document.createElement('span');
        t.className = 'history-tick';
        ticks.push(t);
      }
      for (const h of slice) {
        const t = document.createElement('span');
        const st = typeof h === 'number'
          ? (h === 1 ? 'up' : h === 2 ? 'warn' : h === 0 ? 'down' : '')
          : normalizeMonitorState(h);
        t.className = 'history-tick' + (st ? ' ' + st : '');
        ticks.push(t);
      }
    } else {
      for (let i = 0; i < slots; i++) {
        const t = document.createElement('span');
        t.className = 'history-tick ' + (currentState === 'unknown' ? '' : currentState);
        ticks.push(t);
      }
    }
    strip.append(...ticks);

    const cap = document.createElement('div');
    cap.className = 'history-caption';
    const left = document.createElement('span');
    left.textContent = '24H HEARTBEAT';
    const right = document.createElement('span');
    right.textContent = item.uptime !== undefined ? formatPercent(item.uptime) : stateLabel(currentState);
    cap.append(left, right);

    wrap.append(strip, cap);
    return wrap;
  }

  function buildMeterStack(item) {
    const stack = document.createElement('div');
    stack.className = 'bars-stack';
    const rows = [
      { label: 'CPU', val: Number(item.cpu) },
      { label: 'RAM', val: Number(item.ram ?? item.mem) },
      { label: 'DSK', val: Number(item.disk) },
    ];
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = 'meter-row';
      const lab = document.createElement('span');
      lab.className = 'meter-label';
      lab.textContent = r.label;
      const track = document.createElement('div');
      track.className = 'meter-track';
      const fill = document.createElement('div');
      const pct = Number.isFinite(r.val) ? Math.min(100, Math.max(0, r.val)) : 0;
      fill.className = 'meter-fill' + (pct >= 90 ? ' is-down' : pct >= 75 ? ' is-warn' : '');
      if (fill.style) fill.style.width = pct + '%';
      track.append(fill);
      const val = document.createElement('span');
      val.className = 'meter-pct';
      val.textContent = formatPercent(r.val);
      row.append(lab, track, val);
      stack.append(row);
    }
    return stack;
  }

  function renderItems() {
    const listEl = $('list');
    if (!listEl) return;
    const opts = state.options || {};
    const showMetrics = opts.showMetrics !== false;
    const showHistory = opts.showHistory !== false;

    const q = state.query.trim().toLowerCase();
    const filtered = state.items.filter((item) => {
      const st = target === 'agent' ? normalizeAgentState(item) : normalizeMonitorState(item);
      if (state.filter !== 'all' && st !== state.filter) return false;
      if (!q) return true;
      const hay = [item.name, item.group, item.groupName, item.region, item.country, item.type]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    const countEl = $('filter-count');
    if (countEl) {
      countEl.textContent = `${filtered.length} / ${state.items.length} ${target === 'agent' ? 'NODES' : 'ITEMS'}`;
    }
    const itemsMeta = $('items-meta');
    if (itemsMeta) {
      itemsMeta.textContent = `${filtered.length} SHOWN`;
    }

    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-cell';
      empty.textContent = state.items.length ? 'NO MATCHING ENTRIES' : 'NO DATA AVAILABLE';
      listEl.replaceChildren(empty);
      return;
    }

    const cells = filtered.map((item, idx) => {
      const st = target === 'agent' ? normalizeAgentState(item) : normalizeMonitorState(item);
      const cell = document.createElement('article');
      cell.className = 'item-cell';

      const head = document.createElement('div');
      head.className = 'item-head';
      const titleWrap = document.createElement('div');
      titleWrap.className = 'item-title-wrap';

      const indexSpan = document.createElement('span');
      indexSpan.className = 'item-index';
      indexSpan.textContent = padIndex(idx);

      const h3 = document.createElement('h3');
      h3.className = 'item-name';
      h3.textContent = item.name || 'Unnamed';

      titleWrap.append(indexSpan, h3);

      const groupLabel = item.groupName || item.group || item.region || item.type || '';
      if (groupLabel) {
        const g = document.createElement('p');
        g.className = 'item-group';
        g.textContent = String(groupLabel);
        titleWrap.append(g);
      }

      const tag = document.createElement('span');
      tag.className = 'status-tag ' + st;
      const dot = document.createElement('span');
      dot.className = 'status-tag-dot';
      tag.append(dot, document.createTextNode(stateLabel(st)));

      head.append(titleWrap, tag);
      cell.append(head);

      if (showMetrics) {
        const metrics = document.createElement('div');
        metrics.className = 'metrics-row';
        const pairs = target === 'agent'
          ? [
              ['CPU', formatPercent(item.cpu)],
              ['RAM', formatPercent(item.ram ?? item.mem)],
              ['DISK', formatPercent(item.disk)],
            ]
          : [
              ['LATENCY', formatLatency(item.v ?? item.latency)],
              ['UPTIME', item.uptime !== undefined ? formatPercent(item.uptime) : '—'],
              ['TYPE', String(item.type || 'HTTP').toUpperCase()],
            ];
        for (const [k, v] of pairs) {
          const pair = document.createElement('div');
          pair.className = 'metric-pair';
          const mk = document.createElement('span');
          mk.className = 'metric-k';
          mk.textContent = k;
          const mv = document.createElement('span');
          mv.className = 'metric-v';
          mv.textContent = v;
          pair.append(mk, mv);
          metrics.append(pair);
        }
        cell.append(metrics);
      }

      if (showHistory) {
        cell.append(target === 'agent' ? buildMeterStack(item) : buildHistoryStrip(item, st));
      }

      return cell;
    });

    listEl.replaceChildren(...cells);
  }

  function updateMastheadStatus(items) {
    const overallEl = $('overall');
    const sealEl = $('overall-seal');
    const metaEl = $('overall-meta');
    const total = items.length;
    const up = items.filter((i) => (target === 'agent' ? normalizeAgentState(i) : normalizeMonitorState(i)) === 'up').length;
    const down = items.filter((i) => (target === 'agent' ? normalizeAgentState(i) : normalizeMonitorState(i)) === 'down').length;
    const warn = target === 'agent' ? 0 : items.filter((i) => normalizeMonitorState(i) === 'warn').length;

    let overallState = 'unknown';
    let label = 'NO DATA';
    if (total > 0) {
      if (down > 0) {
        overallState = 'down';
        label = target === 'agent' ? `${down} OFFLINE` : `${down} OUTAGE`;
      } else if (warn > 0) {
        overallState = 'warn';
        label = `${warn} DEGRADED`;
      } else {
        overallState = 'up';
        label = target === 'agent' ? 'ALL NODES ONLINE' : 'ALL SYSTEMS OPERATIONAL';
      }
    }

    if (overallEl) overallEl.textContent = label;
    if (sealEl) setAttr(sealEl, 'state', overallState);
    if (metaEl) {
      metaEl.textContent = total
        ? `${up} OF ${total} ${target === 'agent' ? 'MACHINES ONLINE' : 'MONITORS HEALTHY'}`
        : 'Waiting for first telemetry sample';
    }
  }

  async function load() {
    const refreshBtn = $('refresh');
    if (refreshBtn) refreshBtn.disabled = true;

    applyOptions(mergeOptions(null));
    wireCollapseButtons();

    try {
      const [config, data] = await Promise.all([
        readData('config'),
        readData(target === 'agent' ? 'servers' : 'status'),
      ]);

      const { showHistory, pageLayout } = applyOptions(mergeOptions(config));
      applyPageLayout(pageLayout);
      wireCollapseButtons();

      const siteMeta = (config && config.siteMeta && typeof config.siteMeta === 'object') ? config.siteMeta : {};
      const title = siteMeta.title || (config && config.siteName) || (target === 'agent' ? 'Machines' : 'Status');
      document.title = title;
      const titleEl = $('title');
      if (titleEl) titleEl.textContent = title;
      const descEl = $('description');
      if (descEl) descEl.textContent = siteMeta.description || (config && config.description) || '';
      const customEl = $('custom-content');
      if (customEl) customEl.innerHTML = (config && (config.theme_content_html || config.customContent)) || '';

      state.historyById.clear();
      if (target === 'monitor' && showHistory) {
        const monitorsMeta = await readData('monitors');
        if (monitorsMeta && Array.isArray(monitorsMeta.monitors)) {
          for (const m of monitorsMeta.monitors) {
            const hist = m.history || m.heartbeats || m.bars || null;
            if (hist && Array.isArray(hist)) {
              state.historyById.set(String(m.id || m.name || ''), hist);
            }
          }
        }
      }

      state.items = target === 'agent'
        ? (Array.isArray(data && data.servers) ? data.servers : [])
        : (Array.isArray(data && data.monitors) ? data.monitors : []);

      updateMastheadStatus(state.items);
      renderKpis(state.items);
      renderFilterTabs(state.items);
      renderItems();

      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      state.lastUpdated = stamp;
      const updatedEl = $('updated');
      if (updatedEl) updatedEl.textContent = 'UPDATED ' + stamp;
      const colophonStamp = $('colophon-stamp');
      if (colophonStamp) colophonStamp.textContent = 'SYNC ' + stamp;
    } catch (error) {
      const overallEl = $('overall');
      if (overallEl) overallEl.textContent = 'LOAD ERROR';
      const metaEl = $('overall-meta');
      if (metaEl) metaEl.textContent = error && error.message ? error.message : 'Unable to load status';
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  const refreshBtn = $('refresh');
  if (refreshBtn) refreshBtn.addEventListener('click', load);

  const searchInput = $('search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.query = e && e.target ? String(e.target.value || '') : '';
      renderItems();
    });
  }

  load();
})();
