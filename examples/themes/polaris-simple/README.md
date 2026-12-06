# Polaris Simple (Swiss Grid Edition)

A clean reference theme package for Uptime Polaris, styled around International Typographic Style (Swiss Grid): 1px hairline structure, tabular numerals, high-contrast status tags, and full visual layout customization.

## Included Targets

- **Monitor (`monitor.html`)**: Live status page with 24-slot heartbeat history strips, latency/uptime metrics, KPI overview, and instant search/filter.
- **Machines (`agent.html`)**: Fleet telemetry page with precision CPU, memory, and disk progress bars, online/offline filtering, and fleet averages.

## Theme Options

All 13 options defined in `polaris-theme.json` take effect live in both the Theme Studio preview and published pages:

- `accent`: Swiss signal accent color (default `#E1251B`).
- `colorMode`: `system`, `light` (`#F6F5F0` paper), or `dark` (`#0D0D0C` charcoal).
- `gridStyle`: `hairline` (1px subtle grid), `strong` (high-contrast 1px rules), or `ruled` (horizontal editorial rules).
- `layout`: `grid` (multi-column matrix) or `list` (tabular ledger).
- `density`: `compact`, `normal`, or `comfortable`.
- `columns`: `1`–`4` columns in grid layout.
- `width`: Page max-width in pixels (`960`–`1920`).
- `radius`: Corner radius in pixels (`0`–`16`, default `0`).
- `showIndexNumbers`: Toggle Swiss section index numbers (`01 /`, `02 /`, etc.).
- `showMetrics`: Toggle latency/uptime or CPU/RAM/Disk readouts.
- `showHistory`: Toggle uptime heartbeat strips (Monitor) or resource meters (Machines).
- `brandKicker`: Top-left masthead kicker text.
- `footerNote`: Optional colophon note rendered at the bottom of the page.

## Visual Layout Blocks & Presets

Both targets declare `layout` with `allowCustomBlocks: true` and 5 blocks (`masthead`, `kpi_strip`, `filter_bar`, `items_grid`, `colophon`), plus 3 presets:

- `swiss_editorial`: Full five-section grid.
- `compact_ledger`: Masthead, filters, and items only.
- `wallboard`: Masthead, KPI strip, and items without interactive filters.

Custom blocks (`custom_notice`, `custom_markdown`, sanitized `custom_html`, `divider`) are rendered in the same Swiss Grid system.

## Repackaging `polaris-simple.zip`

Zip the root files directly (without a parent directory):

```bash
cd examples/themes/polaris-simple
python -c "import zipfile; z=zipfile.ZipFile('polaris-simple.zip','w',zipfile.ZIP_DEFLATED); [z.write(f) for f in ['polaris-theme.json','monitor.html','agent.html','style.css','app.js']]; z.close()"
```
