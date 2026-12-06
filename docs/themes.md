# 主题使用与开发手册

[English](#english)

Uptime Polaris 的主题系统负责定制 3 个公开页面：监控状态页（`/`）、机器展示页（`/servers`）和 AI 模型页（`/ai`）。管理后台（`/admin`）、登录页（`/login`）和初始化页（`/setup`）始终使用内置界面，不受主题影响。

---

## 1. 安装、切换、升级与回退

### 存储前提

- **Cloudflare Worker**：在部署配置中绑定 `THEMES` R2 存储桶。未绑定时无法安装第三方主题。
- **Go 服务端**：确保数据目录下的 `themes/` 可写且持久化。

### 两种安装方式

1. **主题商店安装**：进入后台 **主题管理 → 主题商店**，搜索或筛选目标页面类型，直接点安装。商店默认读取官方源 `https://raw.githubusercontent.com/XingLingQAQ/UptimePolaris-Themes/main/registry.json`，也可以在「商店源管理」中添加或开关自定义 JSON 源。
2. **手动安装**：在 **主题管理** 拖入/上传 `.zip` 文件，或粘贴 `.zip` 下载链接（可选填 64 位小写 SHA-256 校验值）。

### 切换、升级与回退

- **应用主题**：安装后先点「预览」确认效果，再点「应用」。系统会按子主题声明的 `target` 自动匹配到监控页、机器页或 AI 页。使用机器页或 AI 页主题前，需要先在展示设置里启用对应独立页面。
- **升级**：重新安装同 `id` 的新版 ZIP（或从商店点击更新），正在使用该主题的页面会自动切到新版，保留仍然合法的 `themeOptions`、`pageLayout`、`headCode` 和 `contentHtml`。如果新版删掉了正在使用的子主题 `id`，更新会被拒绝（返回 `409 theme_unavailable`）。
- **回退与删除**：要回退到旧版，重新上传旧版 ZIP 或在页面看板恢复内置主题。删除主题时，系统会先自动把引用该主题的页面切回内置主题，再清理静态文件。

---

## 2. 制作一个主题包

主题包是一个标准 ZIP 压缩包（最大 32 MiB），根目录必须包含 `polaris-theme.json`，其余 HTML、CSS、JS、图片和字体文件按相对路径放好即可。

最小目录结构示例：

```text
my-theme.zip
├── polaris-theme.json
├── monitor.html
├── agent.html
├── style.css
└── app.js
```

### `polaris-theme.json`（schema 2）顶层字段

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `schema` | `2` | 是 | 固定填数字 `2` |
| `id` | `string` | 是 | 主题包唯一标识，正则 `/^[a-z0-9][a-z0-9-]{0,63}$/` |
| `short` | `string` | 否 | 短标识，默认与 `id` 相同，正则同 `id` |
| `name` | `string` | 是 | 显示名称（1–120 字符） |
| `version` | `string` | 是 | 语义化版本号（如 `1.0.0`） |
| `description` | `string` | 否 | 简短介绍 |
| `author` | `string` | 否 | 作者名称 |
| `themes` | `ThemeDefinition[]` | 是 | 子主题列表（1–20 项） |

### 子主题项 `themes[]` 字段

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | `string` | 是 | 子主题 ID，同一包内唯一 |
| `name` | `string` | 是 | 子主题名称（1–120 字符） |
| `target` | `'monitor' \| 'agent' \| 'ai'` | 是 | 目标公开页类型 |
| `entry` | `string` | 是 | 入口 HTML 相对路径（如 `monitor.html` 或 `dist/index.html`） |
| `capabilities` | `string[]` | 是 | 需要调用的公开数据权限列表，未声明的方法会被 SDK 拒绝 |
| `options` | `ThemeOption[]` | 是 | 主题自定义配置项（可为空数组 `[]`） |
| `layout` | `ThemeLayoutDeclaration` | 否 | 可选。声明后，后台统一画布会自动生成该主题的可视化排版编辑器 |

---

## 3. 声明 `options`、`capabilities` 与读取数据

### 配置项 `options[]`

支持 8 种类型：`string`、`textarea`、`color`（`#RRGGBB`）、`number`（支持 `min`/`max`/`step`）、`boolean`、`select`（需提供 `choices`）、`monitor`（引用公开监控 ID）、`agent`（引用公开机器 ID）。

```json
"options": [
  { "key": "accent", "label": "强调色", "type": "color", "default": "#386be8" },
  { "key": "width", "label": "页面宽度 (px)", "type": "number", "default": 1000, "min": 720, "max": 1920, "step": 1 },
  { "key": "density", "label": "内容密度", "type": "select", "default": "normal", "choices": ["compact", "normal", "comfortable"] },
  { "key": "showMetrics", "label": "显示指标", "type": "boolean", "default": true }
]
```

### 公开数据权限与 `polarisTheme.read(...)`

页面渲染时，Uptime Polaris 会自动向 `<head>` 注入 `<base>`、`/polaris-theme-sdk.js` 和当前页面的 `window.polarisTheme.options`。主题 JS 通过 `window.polarisTheme.read(method, params)` 读取公开数据，**不要自己硬编码 `/api/...` 路径**，否则后台沙箱预览里会因 CSP `connect-src 'none'` 失败。

| `capabilities` 声明 | `read()` 方法名 | 可用参数 | 用途 |
| --- | --- | --- | --- |
| `public.config` | `config` | `{ pageId? }` | 站点元信息、`theme_settings`、`theme_content_html`、配色模式与语言 |
| `public.status` | `status` | 无 | 监控页实时状态列表 |
| `public.monitors` | `monitors` | `{ pageId? }` | 监控分组、心跳与可用率历史 |
| `public.monitor-detail` | `monitor-detail` | `{ id }` | 单个监控项详情 |
| `public.servers` | `servers` | 无 | 机器页公开服务器列表 |
| `public.server-detail` | `server-detail` | `{ id }` | 单台机器详情 |
| `public.agent-detail` | `agent-detail` | `{ id, minutes? }` | Agent 类型监控的细粒度指标 |
| `public.ai-models` | `ai-models` | 无 | AI 模型公开状态列表 |
| `public.ai-history` | `ai-history` | `{ id, days? }` | AI 模型历史探测记录（`days` 1–90） |
| `public.subscriptions` | `subscriptions` | `{ category, offset?, limit?, pageId? }` | 订阅监控列表（`category`: `'website' \| 'model'`） |
| `public.subscription-history` | `subscription-history` | `{ id, pageId? }` | 单条订阅历史快照 |

> 展示外部订阅数据时请保留来源标签，不要把第三方快照和本地探测 SLA 混在一起计算。

---

## 4. 声明排版配置 `layout`（接入后台可视化画布）

如果你希望用户在后台 **可视化画布** 里拖拽排序、隐藏/折叠区块、切换一键预设，或者插入通用自定义内容块（公告横幅、Markdown、自定义 HTML、分隔线），只需在子主题中加上 `layout` 字段。不声明 `layout` 的主题不会显示可视化排版面板，只显示 `options` 和自定义代码。

### `layout` 字段表

| 字段 | 类型 | 必填 | 默认值 | 校验规则与限制 |
| --- | --- | --- | --- | --- |
| `allowCustomBlocks` | `boolean` | 否 | `true` | 为 `true` 时允许插入 4 种通用自定义块：`custom_notice`、`custom_markdown`、`custom_html`、`divider` |
| `blocks` | `ThemeLayoutBlockDeclaration[]` | 是 | — | 1–32 项。声明主题自己支持的区块 |
| `defaults` | `{ list?: BlockRef[]; detail?: BlockRef[] }` | 否 | 按 `blocks` 顺序 | 每个视图最多 30 项；必须包含该视图所有 `removable: false` 的块且 `visible !== false` |
| `presets` | `ThemeLayoutPresetDeclaration[]` | 否 | `[]` | 最多 12 套。`id` 匹配 `/^[a-z0-9][a-z0-9_-]{0,47}$/` 且唯一，`label` 1–80 字符，`description` 0–200 字符 |

### `blocks[]` 单项字段

| 字段 | 类型 | 必填 | 默认值 | 校验规则 |
| --- | --- | --- | --- | --- |
| `type` | `string` | 是 | — | 匹配 `/^[a-z][a-z0-9_]{1,47}$/`，不可重复，不可与 4 个内置自定义块重名 |
| `label` | `string` | 是 | — | 1–80 字符，非纯空白，显示在后台区块列表 |
| `description` | `string` | 否 | — | 0–200 字符 |
| `views` | `Array<'list' \| 'detail'>` | 是 | — | 非空且去重。只声明 `["list"]` 时后台隐藏列表/详情切换 |
| `collapsible` | `boolean` | 否 | `true` | 为 `false` 时后台隐藏折叠按钮，且保存 `collapsed: true` 会被后端拒绝 |
| `removable` | `boolean` | 否 | `true` | 为 `false` 时后台禁止隐藏或移除，且必须出现在默认布局与所有预设中 |
| `repeatable` | `boolean` | 否 | `false` | 为 `true` 时允许在画布中多次添加同一区块 |

`defaults` 和 `presets` 里的每一项（`BlockRef`）支持字符串简写（如 `"summary"`）或对象写法 `{ "type": "header", "visible": false, "collapsed": true, "props": { ... } }`。单块 `props` 序列化后不能超过 `64 KiB`。

### 完整 `layout` 声明示例

```json
"layout": {
  "allowCustomBlocks": true,
  "blocks": [
    {
      "type": "header",
      "label": "页面头部",
      "description": "站点标题与简介",
      "views": ["list"],
      "collapsible": false,
      "removable": true
    },
    {
      "type": "summary",
      "label": "状态概览",
      "views": ["list"],
      "collapsible": true,
      "removable": true
    },
    {
      "type": "items",
      "label": "监控列表",
      "views": ["list"],
      "collapsible": true,
      "removable": false
    }
  ],
  "defaults": {
    "list": ["header", "summary", "items"]
  },
  "presets": [
    {
      "id": "standard",
      "label": "标准布局",
      "list": ["header", "summary", "items"]
    },
    {
      "id": "compact",
      "label": "精简首屏",
      "list": [{ "type": "header", "visible": false }, "summary", "items"]
    }
  ]
}
```

### 在主题 JS 中读取 `pageLayout` 并渲染

Uptime Polaris 在页面加载时会把保存的配置注入到 `window.polarisTheme.options`（在沙箱预览里也会实时注入最新草稿）。排版数据位于 `window.polarisTheme?.options?.pageLayout`：

```js
const pageLayout = window.polarisTheme?.options?.pageLayout;
const blocks = Array.isArray(pageLayout?.list?.blocks)
  ? pageLayout.list.blocks
  : [
      { id: 'header', type: 'header', visible: true },
      { id: 'summary', type: 'summary', visible: true },
      { id: 'items', type: 'items', visible: true }
    ];

const root = document.getElementById('layout-root');
for (const block of blocks) {
  const section = document.querySelector(`[data-block-type="${block.type}"]`);
  if (section) {
    section.hidden = block.visible === false;
    section.classList.toggle('is-collapsed', block.collapsed === true);
    root.append(section);
    continue;
  }
  if (block.visible === false) continue;
  // 按 block.type 渲染 custom_notice / custom_markdown / custom_html / divider
  // 注意：渲染 custom_html 前必须清理 <script>、<iframe>、on* 事件属性和 javascript: 链接
}
```

**4 种通用自定义块的 `props` 结构**：

- `custom_notice`：`{ title?, content, tone?: 'info' | 'success' | 'warning' | 'danger', dismissible?: boolean }`
- `custom_markdown`：`{ title?, content, cardStyle?: 'card' | 'well' | 'plain' }`
- `custom_html`：`{ title?, html }`（渲染前务必用 `DOMParser` 清理危险标签与事件属性）
- `divider`：`{ label?, spacing?: 'sm' | 'md' | 'lg' }`

完整可运行代码可直接参考自带示例主题：[Polaris Simple](../examples/themes/polaris-simple/README.md)。

---

## 5. 提交主题到主题商店仓库

官方主题商店索引托管在独立公开仓库：[XingLingQAQ/UptimePolaris-Themes](https://github.com/XingLingQAQ/UptimePolaris-Themes)。

提交流程：
1. Fork 该仓库，把你的主题源码与打包好的 `.zip` 放到 `themes/<your-theme-id>/` 目录。
2. 计算 `.zip` 文件的真实 64 位小写十六进制 SHA-256（Linux/macOS 用 `sha256sum`，Windows PowerShell 用 `(Get-FileHash my-theme.zip -Algorithm SHA256).Hash.ToLower()`）。
3. 在仓库根目录的 `registry.json`（`schema: 1`）的 `themes` 数组中追加一条记录并提交 PR：

```json
{
  "id": "my-theme",
  "short": "my-theme",
  "name": "My Theme",
  "description": "一句话说明主题用途与风格。",
  "author": "your-github-name",
  "version": "1.0.0",
  "downloadUrl": "https://raw.githubusercontent.com/XingLingQAQ/UptimePolaris-Themes/main/themes/my-theme/my-theme.zip",
  "sha256": "<64 位小写十六进制 SHA-256>",
  "homepage": "https://github.com/your-name/my-theme",
  "repository": "https://github.com/your-name/my-theme",
  "targets": ["monitor", "agent"],
  "tags": ["minimal", "dark"]
}
```

> `sha256` 必须与 `downloadUrl` 下载到的 ZIP 字节完全一致，否则用户从商店安装时会触发 `theme_checksum_mismatch`（HTTP 422）并中止安装。

---

## 6. 安全注意项与 ZIP 打包避坑

- **同源脚本风险**：第三方主题的 JS、`headCode`（上限 `16 KiB` UTF-8）和 `contentHtml`（上限 `32 KiB` UTF-8）都会在访客浏览器中以本站同源权限运行，且内容对所有访客公开。**只安装来源可信的主题，绝不要在 `headCode` 或 `contentHtml` 里写 Token、密码或内网密钥。**
- **ZIP 根目录不要多套一层文件夹**：`polaris-theme.json` 必须在压缩包根路径，而不是 `my-theme/polaris-theme.json`。
- **路径与编码**：压缩包内不要包含 `../`、反斜杠路径、符号链接或非 UTF-8 编码的 `polaris-theme.json`；不要把旧的 `.zip` 自己打进新的 `.zip` 里。
- **静态资源引用**：HTML/CSS 中用相对路径（如 `style.css`、`assets/logo.svg`）即可，系统会自动注入 `<base>` 指向受控静态路径，不要自己在 HTML 里写 `<base>`（会被移除）。
- **预览复核**：后台预览运行在受限沙箱 iframe 里，应用主题后请用无痕窗口直接访问公开页面复核实际表现。

管理接口（`/api/themes`、`/api/themes/store` 等）定义见 [API 参考](api.md#展示与主题)。

---

## English

Uptime Polaris themes customize three public pages: the monitor status page (`/`), the machine page (`/servers`), and the AI models page (`/ai`). Admin (`/admin`), login (`/login`), and setup (`/setup`) pages always use the built-in UI.

### 1. Install, switch, upgrade, and roll back

- **Storage**: bind a `THEMES` R2 bucket on Cloudflare Worker, or ensure `themes/` inside the data directory is writable and persistent on Go.
- **Install from Theme Store**: open **Themes → Store**, filter by page target, and install directly. The default registry is `https://raw.githubusercontent.com/XingLingQAQ/UptimePolaris-Themes/main/registry.json`. You can add or toggle custom JSON registry URLs under store sources.
- **Manual install**: drop/upload a `.zip` package or provide a `.zip` URL (with an optional 64-char lowercase hex SHA-256 checksum).
- **Apply & upgrade**: preview child themes, click **Apply** (matched automatically by each child theme's `target`), then configure options. Re-installing a package with the same `id` upgrades active pages and keeps valid `themeOptions`, `pageLayout`, `headCode`, and `contentHtml` (rejected with `409 theme_unavailable` if an active child theme `id` is removed).
- **Roll back & delete**: upload the older `.zip` or restore the built-in theme. Deleting a theme automatically resets any pages referencing it back to built-in first.

### 2. Package layout and `polaris-theme.json` (schema 2)

A theme package is a standard ZIP archive (max 32 MiB) with `polaris-theme.json` at the archive root:

```text
my-theme.zip
├── polaris-theme.json
├── monitor.html
├── agent.html
├── style.css
└── app.js
```

Top-level fields: `schema` (`2`), `id` (`/^[a-z0-9][a-z0-9-]{0,63}$/`), `short` (optional, defaults to `id`), `name` (1–120 chars), `version`, `description` (optional), `author` (optional), and `themes` (1–20 child theme definitions).

Each item in `themes[]` supports: `id`, `name`, `target` (`'monitor' | 'agent' | 'ai'`), `entry` (relative HTML path), `capabilities` (allowed SDK read scopes), `options` (array of option definitions), and optional `layout` (`ThemeLayoutDeclaration`).

### 3. Options, capabilities, and `polarisTheme.read(...)`

- **Option types**: `string`, `textarea`, `color` (`#RRGGBB`), `number` (`min`/`max`/`step`), `boolean`, `select` (`choices`), `monitor`, and `agent`.
- **SDK reads**: always read public data via `window.polarisTheme.read(method, params)` instead of hardcoding `/api/...` fetch calls (sandbox preview enforces `connect-src 'none'`).
- **Capabilities**: `public.config` (`config`), `public.status` (`status`), `public.monitors` (`monitors`), `public.monitor-detail` (`monitor-detail`), `public.servers` (`servers`), `public.server-detail` (`server-detail`), `public.agent-detail` (`agent-detail`), `public.ai-models` (`ai-models`), `public.ai-history` (`ai-history`), `public.subscriptions` (`subscriptions`), and `public.subscription-history` (`subscription-history`). Keep source attribution when rendering subscription snapshots; do not blend them into local SLA numbers.

### 4. Declaring `layout` for the visual canvas editor

Add an optional `layout` object to a child theme in `polaris-theme.json` to enable block reordering, collapse toggles, presets, and custom content blocks in the admin canvas editor. Themes without `layout` only show their declared `options` and custom code fields.

| Field | Type | Required | Rules & limits |
| --- | --- | --- | --- |
| `allowCustomBlocks` | `boolean` | No (default `true`) | Enables the 4 built-in custom blocks: `custom_notice`, `custom_markdown`, `custom_html`, `divider` |
| `blocks` | `BlockDeclaration[]` | Yes | 1–32 items. `type` matches `/^[a-z][a-z0-9_]{1,47}$/` (unique, no collision with the 4 custom block types); `label` 1–80 chars; `description` 0–200 chars; `views` non-empty unique subset of `['list', 'detail']`; optional booleans `collapsible` (default `true`), `removable` (default `true`), `repeatable` (default `false`) |
| `defaults` | `{ list?: BlockRef[]; detail?: BlockRef[] }` | No | Max 30 refs per view; must include every `removable: false` block for that view with `visible !== false` |
| `presets` | `PresetDeclaration[]` | No | Max 12 presets; `id` matches `/^[a-z0-9][a-z0-9_-]{0,47}$/` (unique), `label` 1–80 chars, `description` 0–200 chars |

Each `BlockRef` is either a block `type` string or `{ type, visible?, collapsed?, props? }`. Serialized `props` per block must not exceed `64 KiB`.

At runtime (and inside the live sandbox preview), read `window.polarisTheme?.options?.pageLayout`:

```js
const blocks = window.polarisTheme?.options?.pageLayout?.list?.blocks ?? [
  { id: 'header', type: 'header', visible: true },
  { id: 'summary', type: 'summary', visible: true },
  { id: 'items', type: 'items', visible: true }
];
```

Render blocks in array order, respect `visible === false` and `collapsed === true`, and sanitize `custom_html` (`<script>`, `<iframe>`, `on*` attributes, and `javascript:` URLs) before inserting into the DOM. See the working reference in [Polaris Simple](../examples/themes/polaris-simple/README.md#english).

### 5. Submitting to the Theme Store repository

Open a pull request against [XingLingQAQ/UptimePolaris-Themes](https://github.com/XingLingQAQ/UptimePolaris-Themes):
1. Place your source files and packaged `.zip` under `themes/<your-theme-id>/`.
2. Compute the 64-character lowercase hex SHA-256 of the `.zip`.
3. Add an entry (`id`, `short`, `name`, `description`, `author`, `version`, `downloadUrl`, `sha256`, `targets`, `tags`, optional `homepage`/`repository`) to the root `registry.json` (`schema: 1`). Installations fail with `422 theme_checksum_mismatch` if `sha256` does not match the downloaded ZIP bytes.

### 6. Security and ZIP packaging pitfalls

- **Same-origin execution**: theme JS, `headCode` (≤`16 KiB` UTF-8), and `contentHtml` (≤`32 KiB` UTF-8) are public and run with your site's origin. Install trusted packages only and never place tokens or secrets in custom code.
- **No wrapper folder in ZIP**: put `polaris-theme.json` at the root of the archive, not inside a nested folder.
- **Clean paths**: avoid `../`, backslashes, symlinks, or nested `.zip` files. Use relative asset paths; custom `<base>` tags in your HTML are stripped and replaced automatically.
- **Verify signed out**: preview runs in a restricted sandbox iframe, so verify applied themes in an incognito window. See [API reference](api.md#public-presentation-and-themes) for management endpoints.
