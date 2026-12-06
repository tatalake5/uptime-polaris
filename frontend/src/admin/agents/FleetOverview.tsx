import { loadTone, percentOf } from '@/lib/resource-metrics';
import { useLocale } from '@/i18n/IntlProvider';
import clsx from 'clsx';
import { motion } from 'framer-motion';
import { useReducedMotion } from '@/lib/useReducedMotion';
import {
  Activity,
  ArrowUpCircle,
  CheckCircle2,
  CircleSlash,
  Clock,
  Earth,
  Flame,
  Gauge,
  WifiOff,
} from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { AnimatedNumber } from '../../components/ui/MetricFigures';
import { Meter } from '../../components/ui/MetricMeters';
import type { Tone } from '../../types/tone';
import { CountryFlag, countryOf } from '../components/CountryFlag';

export { countryOf };
import { OsBadge, OsGlyph } from '../components/OsBadge';
import { PanelHeader } from '../components/Panel';
import { peakResourcePercent } from './resource-model';
import type { FleetAgent, FleetSummary } from './types';

/**
 * The fleet at a glance: six figures in one shared frame.
 *
 * All are derived from the fleet rows, so the strip and the table below cannot
 * disagree. Each cell has the same height and position, so the row reads as one
 * sentence rather than six widgets.
 * 所有数字来自同一批表格行，概览条与下方表格不会矛盾。
 */

/** The translator, as `useTranslations` returns it - accepts values for interpolation. / `useTranslations` 返回的翻译函数，接受插值参数。 */
type Translator = ReturnType<typeof useTranslations<'admin.agents'>>;

interface FleetOverviewProps {
  agents: FleetAgent[];
  summary: FleetSummary;
  now: number;
  stateFilter: string | null;
  onFilter: (bucket: string) => void;
  regionFilter?: string | null;
  onRegionFilter?: (code: string) => void;
}

type MachineState = 'online' | 'never' | 'offline' | 'paused';

function stateOf(agent: FleetAgent): MachineState {
  if (!agent.active) return 'paused';
  if (agent.online === true) return 'online';
  if (agent.last_reported_at === null) return 'never';
  return 'offline';
}

const STATE_ORDER: Record<MachineState, number> = { online: 0, never: 1, offline: 2, paused: 3 };

const STATE_FILL: Record<MachineState, string> = {
  online: 'bg-[var(--polaris-rail-up)]',
  never: 'bg-warning',
  offline: 'bg-danger',
  paused: 'bg-[var(--polaris-rail-empty)] ring-1 ring-inset ring-[var(--polaris-line)]',
};

const VALUE_INK: Record<'down' | 'warn' | 'none', string> = {
  down: 'text-danger-600',
  warn: 'text-warning-700',
  none: 'text-[var(--polaris-ink)]',
};

/** The family an OS string belongs to, for the mix: "Ubuntu 24.04" and "Ubuntu 22.04" are one row. / 系统字符串所属的系列，用于汇总；例如两个 Ubuntu 版本归为一行。 */
function familyOf(os: string | null): string {
  if (!os) return '?';
  const trimmed = os.trim().toLowerCase();
  if (!trimmed) return '?';
  // Multi-word distro names must not collapse into their generic first token.
  // 多词发行版名不能折叠成通用的第一个词。
  if (/^linux\s+mint\b/.test(trimmed)) return 'linux-mint';
  if (/^raspberry\s+pi\b/.test(trimmed)) return 'raspberry-pi';
  return trimmed.split(/[\s/_-]+/)[0] || '?';
}

/** Coarsest useful "time ago"; under 90s uses seconds, matching the table's report column. / 最粗但仍有意义的时间单位；90 秒内用秒，与表格上报列一致。 */
function formatAgo(seconds: number, t: Translator): string {
  if (seconds < 90) return t('agoSeconds', { n: Math.max(0, Math.round(seconds)) });
  if (seconds < 5400) return t('agoMinutes', { n: Math.round(seconds / 60) });
  if (seconds < 172800) return t('agoHours', { n: Math.round(seconds / 3600) });
  return t('agoDays', { n: Math.round(seconds / 86400) });
}

export function FleetOverview({
  agents,
  summary,
  now,
  stateFilter,
  onFilter,
  regionFilter,
  onRegionFilter,
}: FleetOverviewProps) {
  const t = useTranslations('admin.agents');
  const { locale } = useLocale();

  const derived = useMemo(() => {
    const active = agents.filter((a) => a.active);
    const reporting = active.filter((a) => a.online === true);

    const cpus = reporting.map((a) => a.cpu_usage).filter((v): v is number => v !== null);
    const mems = reporting.map((a) => percentOf(a.mem_used, a.mem_total)).filter((v): v is number => v !== null);
    const disks = reporting.map((a) => percentOf(a.disk_used, a.disk_total)).filter((v): v is number => v !== null);
    const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

    // The single machine closest to a limit, named under the load figure. / 最接近资源上限的单台机器，名称显示在负载指标下。
    let busiest: { name: string; peak: number } | null = null;
    for (const agent of reporting) {
      const peak = peakResourcePercent(agent);
      if (peak !== null && (!busiest || peak > busiest.peak)) busiest = { name: agent.name, peak };
    }

    /*
      Report recency, bucketed by silence rather than by wall-clock: "how long
      ago" is the question, and absolute buckets would need relabelling hourly.

      上报新近程度按静默时长而非绝对时钟分桶：关注的是“多久以前”，
      而绝对时间桶需要每小时重新标注。
    */
    const buckets = [
      { key: '<1m', max: 60, count: 0 },
      { key: '1-5m', max: 300, count: 0 },
      { key: '5-30m', max: 1800, count: 0 },
      { key: '>30m', max: Infinity, count: 0 },
    ];
    let newestReport: { id: string; name: string; sec: number } | null = null;
    let oldestReport: { id: string; name: string; sec: number } | null = null;
    for (const agent of active) {
      // Same silence measure as the table's “最后上报” column: the server's
      // `stale_for_sec` when present, the client clock only as a fallback.
      // 与表格“最后上报”列同一静默度量：优先用服务端 `stale_for_sec`，
      // 仅在其缺失时回退到客户端时钟。
      const reportedSec =
        agent.stale_for_sec ?? (agent.last_reported_at === null ? null : Math.max(0, now - agent.last_reported_at));
      const silence = reportedSec ?? Infinity;
      const bucket = buckets.find((b) => silence < b.max) ?? buckets[buckets.length - 1];
      bucket.count += 1;
      if (reportedSec !== null) {
        if (!newestReport || reportedSec < newestReport.sec) newestReport = { id: agent.id, name: agent.name, sec: reportedSec };
        if (!oldestReport || reportedSec > oldestReport.sec) oldestReport = { id: agent.id, name: agent.name, sec: reportedSec };
      }
    }

    const versions = { current: 0, behind: 0, unknown: 0 };
    const behindNames: string[] = [];
    for (const agent of agents) {
      if (agent.version_state === 'current') versions.current += 1;
      else if (agent.version_state === 'behind') {
        versions.behind += 1;
        behindNames.push(agent.name);
      } else versions.unknown += 1;
    }

    const regionNames = (() => {
      try {
        return new Intl.DisplayNames([locale], { type: 'region' });
      } catch {
        return null;
      }
    })();
    const regionCounts = new Map<string, { code: string | null; online: number; total: number }>();
    for (const agent of agents) {
      const code = countryOf(agent.region);
      const key = code ?? '?';
      const row = regionCounts.get(key) ?? { code, online: 0, total: 0 };
      row.total += 1;
      if (agent.active && agent.online === true) row.online += 1;
      regionCounts.set(key, row);
    }
    const regions = [...regionCounts]
      .map(([key, row]) => ({
        key,
        code: row.code,
        online: row.online,
        total: row.total,
        name: row.code ? (regionNames?.of(row.code) ?? row.code) : t('regionUnknown'),
      }))
      .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));

    const mix = new Map<string, { os: string | null; n: number }>();
    for (const agent of agents) {
      const family = familyOf(agent.os);
      const row = mix.get(family) ?? { os: agent.os, n: 0 };
      row.n += 1;
      mix.set(family, row);
    }

    return {
      activeCount: active.length,
      meanCpu: mean(cpus),
      meanMem: mean(mems),
      meanDisk: mean(disks),
      busiest,
      buckets,
      newestReport,
      oldestReport,
      versions,
      behindNames,
      osMix: [...mix.values()].sort((a, b) => b.n - a.n),
      regions,
    };
  }, [agents, now, locale, t]);

  const fresh = derived.buckets[0].count;

  /*
    The status pills shared by the health card: counts come straight from the
    summary, and each pill is its own filter button, so the card itself must
    stay a <div> to avoid nesting buttons.
    健康卡共用的状态药丸：计数直接来自 summary，每个药丸是独立的筛选按钮，
    因此卡片本身保持 <div>，避免按钮嵌套。
  */
  const statusPills = [
    { key: 'offline', label: t('stateOffline'), value: summary.offline, icon: <WifiOff />, ink: 'text-danger-600' },
    { key: 'never', label: t('stateNever'), value: summary.neverReported, icon: <Clock />, ink: 'text-warning-700' },
    { key: 'paused', label: t('statePaused'), value: summary.paused, icon: <CircleSlash />, ink: 'text-[var(--polaris-ink-2)]' },
  ] as const;

  return (
    <div className="polaris-card overflow-hidden">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
      <FleetCell
        icon={<Activity />}
        label={t('statHealth')}
        value={<AnimatedNumber value={summary.online} />}
        suffix={`/ ${summary.total}`}
        tone={summary.offline ? 'down' : summary.neverReported ? 'warn' : 'up'}
        active={stateFilter === 'online' || stateFilter === 'offline' || stateFilter === 'never' || stateFilter === 'paused'}
        visual={
          <button
            type="button"
            onClick={() => onFilter('online')}
            aria-pressed={stateFilter === 'online'}
            aria-label={t('stateOnline')}
            className="block h-full w-full rounded-md text-left transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <MachineDots agents={agents} t={t} />
          </button>
        }
        sub={
          <span className="flex min-w-0 items-center gap-1.5">
            {statusPills.map((row) => {
              const on = stateFilter === row.key;
              return (
                <button
                  key={row.key}
                  type="button"
                  title={row.label}
                  aria-label={`${row.label}: ${row.value}`}
                  aria-pressed={on}
                  onClick={() => onFilter(row.key)}
                  className={clsx(
                    'inline-flex h-6 min-w-0 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors [&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0',
                    on
                      ? 'border-[var(--polaris-ink)]/50 bg-[var(--polaris-active)]'
                      : 'border-[var(--polaris-line)] hover:border-[var(--polaris-line-strong)] hover:bg-[var(--polaris-hover)]',
                    row.value > 0 ? row.ink : 'text-[var(--polaris-ink-4)]',
                  )}
                >
                  {row.icon}
                  <span className="polaris-num font-semibold">{row.value}</span>
                </button>
              );
            })}
          </span>
        }
      />

      <FleetCell
        icon={<Clock />}
        label={t('statRecency')}
        value={<AnimatedNumber value={fresh} />}
        suffix={`/ ${derived.activeCount}`}
        visual={<RecencyBars buckets={derived.buckets} />}
        sub={
          !derived.newestReport || !derived.oldestReport ? (
            t('statRecencyEmpty')
          ) : derived.newestReport.id === derived.oldestReport.id ? (
            <span className="truncate" title={`${derived.newestReport.name} · ${formatAgo(derived.newestReport.sec, t)}`}>
              {t('statRecencySingle', { time: formatAgo(derived.newestReport.sec, t) })}
            </span>
          ) : (
            <span
              className="truncate"
              title={`${derived.newestReport.name} · ${formatAgo(derived.newestReport.sec, t)} / ${derived.oldestReport.name} · ${formatAgo(derived.oldestReport.sec, t)}`}
            >
              {t('statRecencyRange', {
                newest: formatAgo(derived.newestReport.sec, t),
                oldest: formatAgo(derived.oldestReport.sec, t),
              })}
            </span>
          )
        }
      />

      <FleetCell
        icon={<Gauge />}
        label={t('statLoad')}
        aside={<span className="font-mono text-[10.5px] tracking-wide text-[var(--polaris-ink-4)]">CPU</span>}
        value={derived.meanCpu === null ? '—' : `${Math.round(derived.meanCpu)}%`}
        tone={loadTone(derived.meanCpu)}
        visual={
          <span className="grid h-full grid-cols-2 items-end gap-4">
            {[
              { key: 'mem', label: t('colMemory'), value: derived.meanMem },
              { key: 'disk', label: t('colDisk'), value: derived.meanDisk },
            ].map((metric) => (
              <span key={metric.key} className="flex min-w-0 flex-col gap-1.5">
                <span className="flex items-baseline justify-between gap-2 text-[11px] leading-none">
                  <span className="truncate text-[var(--polaris-ink-4)]">{metric.label}</span>
                  <span className="polaris-num font-medium text-[var(--polaris-ink-2)]">
                    {metric.value === null ? '—' : `${Math.round(metric.value)}%`}
                  </span>
                </span>
                <Meter
                  value={metric.value}
                  tone={loadTone(metric.value) === 'up' ? 'primary' : loadTone(metric.value)}
                />
              </span>
            ))}
          </span>
        }
        sub={
          derived.busiest ? (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Flame size={12} className="shrink-0 text-[var(--polaris-ink-4)]" />
              <span className="truncate">{derived.busiest.name} · {Math.round(derived.busiest.peak)}%</span>
            </span>
          ) : (
            t('busyEmpty')
          )
        }
      />

      <FleetCell
        icon={<ArrowUpCircle />}
        label={t('statVersion')}
        aside={
          derived.versions.behind > 0 && summary.latestVersion ? (
            <span className="rounded-[5px] bg-warning/15 px-1.5 py-px font-mono text-[10.5px] text-warning-700 dark:text-warning-400">
              {t('versionLatestBadge', { version: summary.latestVersion })}
            </span>
          ) : derived.versions.behind === 0 && derived.versions.unknown === 0 && summary.latestVersion ? (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-success-700 dark:text-success-400">
              <CheckCircle2 size={11} aria-hidden="true" />
              {t('versionAllCurrent')}
            </span>
          ) : undefined
        }
        value={
          derived.versions.behind > 0 ? (
            <>
              <AnimatedNumber value={derived.versions.behind} />
              <span className="polaris-num text-[15px] font-semibold">/{agents.length}</span>
            </>
          ) : summary.latestVersion && derived.versions.behind === 0 && derived.versions.unknown === 0 ? (
            <span className="polaris-num font-mono">v{summary.latestVersion}</span>
          ) : (
            <AnimatedNumber value={derived.versions.behind} />
          )
        }
        tone={derived.versions.behind ? 'warn' : 'up'}
        heroClass={summary.latestVersion && derived.versions.behind === 0 && derived.versions.unknown === 0 ? 'text-[22px]' : undefined}
        onPress={derived.versions.behind ? () => onFilter('behind') : undefined}
        active={stateFilter === 'behind'}
        visual={<VersionBar counts={derived.versions} t={t} />}
        sub={
          derived.behindNames.length ? (
            <span data-full-text={derived.behindNames.join(', ')} className="truncate">
              {derived.behindNames.slice(0, 2).join(', ')}
              {derived.behindNames.length > 2 ? ` +${derived.behindNames.length - 2}` : ''}
            </span>
          ) : summary.latestVersion === null ? (
            t('versionNoLatest')
          ) : (
            <VersionLegend counts={derived.versions} t={t} />
          )
        }
      />

      </div>
      {derived.regions.length > 0 || derived.osMix.length > 0 ? (
        <FleetMetaBar
          regions={derived.regions}
          osMix={derived.osMix}
          regionFilter={regionFilter}
          onRegionFilter={onRegionFilter}
          t={t}
        />
      ) : null}
    </div>
  );
}

/** Compact two-column region & OS distribution strip anchored to the bottom of the KPI frame, split along its 50% centerline. / 贴合在 KPI 卡片底部的双列地区与系统分布信息条，中线对齐上方 50% 中轴。 */
function FleetMetaBar({
  regions,
  osMix,
  regionFilter,
  onRegionFilter,
  t,
}: {
  regions: Array<{ key: string; code: string | null; name: string; online: number; total: number }>;
  osMix: Array<{ os: string | null; n: number }>;
  regionFilter?: string | null;
  onRegionFilter?: (region: string) => void;
  t: Translator;
}) {
  const visibleRegions = regions.length > 8 ? regions.slice(0, 7) : regions;
  const extraRegions = regions.length > 8 ? regions.slice(7) : [];
  const visibleOs = osMix.length > 8 ? osMix.slice(0, 7) : osMix;
  const extraOs = osMix.length > 8 ? osMix.slice(7) : [];
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2">
      <div className="-ml-px flex min-w-0 items-center gap-3 border-t border-l border-[var(--polaris-line-soft)] px-5 py-2.5">
        <span className="shrink-0 text-[11.5px] text-[var(--polaris-ink-4)]">{t('fieldRegion')}</span>
        <span className="flex min-w-0 flex-wrap items-center gap-1">
          {visibleRegions.map((row) =>
            onRegionFilter ? (
              <button
                key={row.key}
                type="button"
                title={`${row.name} · ${row.online}/${row.total}`}
                aria-pressed={regionFilter === row.key}
                onClick={() => onRegionFilter(row.key)}
                className={clsx(
                  'inline-flex h-6 items-center gap-1.5 rounded-md border px-1.5 transition-colors',
                  regionFilter === row.key
                    ? 'border-[var(--polaris-ink)]/40 bg-[var(--polaris-active)]'
                    : 'border-transparent hover:border-[var(--polaris-line)] hover:bg-[var(--polaris-hover)]',
                )}
              >
                <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                  <CountryFlag code={row.code} size={13} />
                </span>
                <span
                  className={clsx(
                    'polaris-num text-[12px] leading-none',
                    row.online < row.total ? 'font-semibold text-danger-600' : 'text-[var(--polaris-ink-2)]',
                  )}
                >
                  {row.total}
                </span>
              </button>
            ) : (
              <span
                key={row.key}
                title={`${row.name} · ${row.online}/${row.total}`}
                className="inline-flex h-6 items-center gap-1.5 px-1.5"
              >
                <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                  <CountryFlag code={row.code} size={13} />
                </span>
                <span
                  className={clsx(
                    'polaris-num text-[12px] leading-none',
                    row.online < row.total ? 'font-semibold text-danger-600' : 'text-[var(--polaris-ink-2)]',
                  )}
                >
                  {row.total}
                </span>
              </span>
            ),
          )}
          {extraRegions.length > 0 ? (
            <span
              title={extraRegions.map((row) => `${row.name} · ${row.online}/${row.total}`).join('\n')}
              className="polaris-num inline-flex h-6 items-center px-1 text-[11.5px] leading-none text-[var(--polaris-ink-4)]"
            >
              +{extraRegions.length}
            </span>
          ) : null}
        </span>
      </div>
      <div className="-ml-px flex min-w-0 items-center gap-3 border-t border-l border-[var(--polaris-line-soft)] px-5 py-2.5">
        <span className="shrink-0 text-[11.5px] text-[var(--polaris-ink-4)]">{t('fieldOs')}</span>
        <span className="flex min-w-0 flex-wrap items-center gap-3">
          {visibleOs.map((row) => (
            <span
              key={familyOf(row.os)}
              title={`${row.os ?? t('osUnknown')} · ${row.n}`}
              className="inline-flex h-6 items-center gap-1.5"
            >
              <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                <OsGlyph os={row.os} size={13} />
              </span>
              <span className="polaris-num text-[12px] leading-none text-[var(--polaris-ink-2)]">{row.n}</span>
            </span>
          ))}
          {extraOs.length > 0 ? (
            <span
              title={extraOs.map((row) => `${row.os ?? t('osUnknown')} · ${row.n}`).join(' · ')}
              className="polaris-num inline-flex h-6 items-center text-[11.5px] leading-none text-[var(--polaris-ink-4)]"
            >
              +{extraOs.length}
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
}

/** One strip cell; draws its own hairlines and keeps a fixed 28px picture slot. / 概览条单元格；自绘细线，图片槽固定 28px。 */
function FleetCell({
  icon,
  label,
  aside,
  value,
  suffix,
  tone,
  visual,
  sub,
  onPress,
  active,
  heroClass,
}: {
  icon: ReactNode;
  label: string;
  aside?: ReactNode;
  value: ReactNode;
  suffix?: string;
  tone?: Tone;
  visual: ReactNode;
  sub: ReactNode;
  onPress?: () => void;
  active?: boolean;
  /** Extra classes for the hero value, e.g. a smaller size for long version strings. / 主数值的额外类，例如长版本号使用更小字号。 */
  heroClass?: string;
}) {
  const Tag = onPress ? 'button' : 'div';
  const ink = tone === 'down' ? VALUE_INK.down : tone === 'warn' ? VALUE_INK.warn : VALUE_INK.none;
  return (
    <Tag
      type={onPress ? 'button' : undefined}
      onClick={onPress}
      aria-pressed={onPress ? Boolean(active) : undefined}
      className={clsx(
        'relative -mt-px -ml-px flex min-w-0 flex-col border-t border-l border-[var(--polaris-line-soft)] px-5 pt-4 pb-4 text-left transition-colors',
        onPress && 'cursor-pointer hover:bg-[var(--polaris-hover)]',
        active && 'bg-[var(--polaris-hover)]',
      )}
    >
      {active ? (
        <span aria-hidden="true" className="absolute inset-x-5 bottom-0 h-0.5 rounded-full bg-[var(--polaris-ink)]" />
      ) : null}
      <span className="flex h-5 min-w-0 items-center gap-1.5 text-[12px] text-[var(--polaris-ink-3)]">
        <span aria-hidden="true" className="inline-flex text-[var(--polaris-ink-4)] [&>svg]:h-3.5 [&>svg]:w-3.5">
          {icon}
        </span>
        <span className="truncate">{label}</span>
        {aside ? <span className="ml-auto flex shrink-0 items-center">{aside}</span> : null}
      </span>
      <span className="mt-2 flex h-7 min-w-0 items-end">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className={clsx('polaris-num leading-none font-semibold tracking-[-0.02em]', ink, heroClass ?? 'text-[26px]')}>{value}</span>
          {suffix ? <span className="polaris-num truncate text-[13px] leading-none text-[var(--polaris-ink-4)]">{suffix}</span> : null}
        </span>
      </span>
      <span className="mt-4 block h-7 min-w-0">{visual}</span>
      <span className="mt-3 flex h-6 min-w-0 items-center text-[12px] text-[var(--polaris-ink-3)]">
        {typeof sub === 'string' ? <span className="truncate">{sub}</span> : sub}
      </span>
    </Tag>
  );
}

/** Lights in the 28px slot fit two rows of ten; past that a proportional bar keeps its shape. / 28px 区域可容纳两行、每行十个状态灯；超过后改用比例条保持形状。 */
const DOT_LIMIT = 20;

/** One light per machine in state order; large fleets collapse to one bar. / 每台机器一个状态灯；大集群折叠为一个条。 */
function MachineDots({ agents, t }: { agents: FleetAgent[]; t: Translator }) {
  const reduced = useReducedMotion();
  const label: Record<MachineState, string> = {
    online: t('stateOnline'),
    never: t('stateNever'),
    offline: t('stateOffline'),
    paused: t('statePaused'),
  };
  const sorted = useMemo(
    () =>
      agents
        .map((agent) => ({ agent, state: stateOf(agent) }))
        .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]),
    [agents],
  );

  if (sorted.length === 0) {
    return <span className="flex h-full items-end"><span className="h-1.5 w-full rounded-full bg-[var(--polaris-rail-empty)]" /></span>;
  }

  if (sorted.length > DOT_LIMIT) {
    const counts = (['online', 'never', 'offline', 'paused'] as const)
      .map((state) => ({ state, n: sorted.filter((row) => row.state === state).length }))
      .filter((row) => row.n > 0);
    return (
      <span className="flex h-full items-end">
        <span className="flex h-1.5 w-full gap-[2px] overflow-hidden rounded-full">
          {counts.map((row) => (
            <span
              key={row.state}
              title={`${label[row.state]} · ${row.n}`}
              className={clsx('h-full first:rounded-l-full last:rounded-r-full', STATE_FILL[row.state])}
              style={{ width: `${(row.n / sorted.length) * 100}%` }}
            />
          ))}
        </span>
      </span>
    );
  }

  return (
    <span className="flex h-full flex-wrap content-end gap-[3px]">
      {sorted.map(({ agent, state }, index) => (
        <motion.span
          key={agent.id}
          title={`${agent.name} · ${label[state]}`}
          className={clsx('h-3 w-3 rounded-[3px]', STATE_FILL[state])}
          initial={reduced ? false : { opacity: 0, scale: 0.4 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25, delay: index * 0.025, ease: [0.22, 1, 0.36, 1] }}
        />
      ))}
    </span>
  );
}

const RECENCY_FILL = ['bg-[var(--polaris-rail-up)]', 'bg-warning/60', 'bg-warning', 'bg-danger'];

/** Up to sixteen per-machine lights per region; larger regions collapse to a proportional bar. / 每个地区最多十六个逐机状态灯；超过后折叠为比例条。 */
const REGION_DOT_LIMIT = 16;

/** One region's machines as discrete lights (or one proportional bar), so an all-green row never reads as partial downtime. / 一个地区的机器用逐机灯（或比例条）表示，全绿的一行不会被误读为部分停机。 */
function RegionRow({
  row,
  maxTotal,
  totalAgents,
  t,
}: {
  row: { code: string | null; name: string; online: number; total: number; agents: FleetAgent[] };
  maxTotal: number;
  totalAgents: number;
  t: Translator;
}) {
  const label: Record<MachineState, string> = {
    online: t('stateOnline'),
    never: t('stateNever'),
    offline: t('stateOffline'),
    paused: t('statePaused'),
  };
  const sorted = row.agents
    .map((agent) => ({ agent, state: stateOf(agent) }))
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
  const share = totalAgents > 0 ? Math.round((row.total / totalAgents) * 100) : 0;

  return (
    <li className="flex items-center gap-3 rounded-lg px-1.5 py-2">
      <CountryFlag code={row.code} size={18} />
      <span className="w-28 shrink-0 truncate text-[13px] text-[var(--polaris-ink)]">{row.name}</span>
      {row.total <= REGION_DOT_LIMIT ? (
        <span className="flex min-w-0 flex-1 items-center gap-1">
          {sorted.map(({ agent, state }) => (
            <span key={agent.id} title={`${agent.name} · ${label[state]}`} className={clsx('h-3 w-2 rounded-[3px]', STATE_FILL[state])} />
          ))}
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center">
          {/* No grey track behind the segments: the bar's own length already carries the region's size. / 段后无灰色轨道：条长本身已表达地区规模。 */}
          <span
            className="flex h-1.5 gap-[2px] overflow-hidden rounded-full first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(row.total / maxTotal) * 100}%` }}
          >
            {(['online', 'never', 'offline', 'paused'] as const)
              .map((state) => ({ state, n: sorted.filter((entry) => entry.state === state).length }))
              .filter((entry) => entry.n > 0)
              .map((entry) => (
                <span key={entry.state} className={clsx('h-full', STATE_FILL[entry.state])} style={{ width: `${(entry.n / row.total) * 100}%` }} />
              ))}
          </span>
        </span>
      )}
      <span className="polaris-num shrink-0 text-right text-[12px] text-[var(--polaris-ink-4)]">
        {row.online === row.total ? (
          <span>
            <span className="font-semibold text-[var(--polaris-ink)]">{row.total}</span>
            <span className="ml-1">{share}%</span>
          </span>
        ) : (
          <span>
            <span className="font-semibold text-danger-600">{row.online}</span>
            <span>/{row.total}</span>
          </span>
        )}
      </span>
    </li>
  );
}

/** How long ago each machine last reported, in four buckets with their labels under them. / 各机器距上次上报的时间分为四个桶，标签显示在下方。 */
function RecencyBars({ buckets }: { buckets: Array<{ key: string; count: number }> }) {
  const reduced = useReducedMotion();
  // Scale to the tallest bucket, never below 1, so one machine still draws a column. / 按最高桶缩放，下限为 1，确保只有一台机器时仍绘制柱形。
  const max = Math.max(1, ...buckets.map((b) => b.count));
  return (
    <span className="grid h-full grid-cols-4 gap-2">
      {buckets.map((bucket, index) => (
        <span key={bucket.key} className="flex min-w-0 flex-col justify-end gap-1" title={`${bucket.key} · ${bucket.count}`}>
          <span className="flex h-[14px] items-end">
            <motion.span
              className={clsx('block w-full rounded-[3px]', bucket.count > 0 ? RECENCY_FILL[index] : 'bg-[var(--polaris-rail-empty)]')}
              initial={reduced ? false : { height: 0 }}
              animate={{ height: bucket.count > 0 ? Math.max(4, (bucket.count / max) * 14) : 2 }}
              transition={{ duration: 0.45, delay: index * 0.05, ease: [0.22, 1, 0.36, 1] }}
            />
          </span>
          <span className="truncate text-center font-mono text-[10px] leading-none text-[var(--polaris-ink-4)]">
            {bucket.key}
            {bucket.count ? <span className="ml-0.5 text-[var(--polaris-ink-2)]">{bucket.count}</span> : null}
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * Version state as one proportional bar with a current/total mini row, the same
 * grammar as the load card's meters. The full three-dot legend lives in the
 * card's sub row instead of being printed twice.
 * 版本状态汇总为一条比例条加当前/总数小行，与负载卡的仪表盘语法一致；
 * 完整的三点图例显示在卡片 sub 行，不再重复两次。
 */
function VersionBar({ counts, t }: { counts: { current: number; behind: number; unknown: number }; t: Translator }) {
  const segments = [
    { key: 'current', n: counts.current, fill: 'bg-[var(--polaris-rail-up)]' },
    { key: 'behind', n: counts.behind, fill: 'bg-warning' },
    { key: 'unknown', n: counts.unknown, fill: 'bg-default-300' },
  ];
  const sum = counts.current + counts.behind + counts.unknown;
  const total = Math.max(1, sum);
  const pct = sum > 0 ? `${Math.round((counts.current / sum) * 100)}%` : '—';
  return (
    <span className="flex h-full flex-col justify-end gap-1.5">
      <span className="flex items-baseline justify-between gap-2 text-[11px] leading-none">
        <span className="truncate text-[var(--polaris-ink-4)]">{t('versionCurrent')}</span>
        <span className="polaris-num font-medium text-[var(--polaris-ink-2)]">{pct}</span>
      </span>
      <span className="flex h-1.5 w-full gap-[2px] overflow-hidden rounded-full bg-[var(--polaris-rail-empty)]">
        {segments.map((segment) =>
          segment.n > 0 ? (
            <span
              key={segment.key}
              className={clsx('h-full first:rounded-l-full last:rounded-r-full', segment.fill)}
              style={{ width: `${(segment.n / total) * 100}%` }}
            />
          ) : null,
        )}
      </span>
    </span>
  );
}

/** The three-state dot legend that used to sit under the bar, now the card's sub row. / 原本显示在条形下方的三态圆点图例，现在作为卡片 sub 行。 */
function VersionLegend({ counts, t }: { counts: { current: number; behind: number; unknown: number }; t: Translator }) {
  const segments = [
    { key: 'current', n: counts.current, fill: 'bg-[var(--polaris-rail-up)]', label: t('versionCurrent') },
    { key: 'behind', n: counts.behind, fill: 'bg-warning', label: t('versionBehind') },
    { key: 'unknown', n: counts.unknown, fill: 'bg-default-300', label: t('versionUnknown') },
  ];
  return (
    <span className="flex min-w-0 items-center gap-3 text-[11.5px] leading-none text-[var(--polaris-ink-3)]">
      {segments.map((segment) => (
        <span key={segment.key} className={clsx('flex min-w-0 items-center gap-1', segment.n === 0 && 'opacity-50')}>
          <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', segment.fill)} />
          <span className="truncate">{segment.label}</span>
          <span className="polaris-num font-medium text-[var(--polaris-ink-2)]">{segment.n}</span>
        </span>
      ))}
    </span>
  );
}

/** Region and proximity-to-limit row; country comes from the agent's own report. / 地区和接近上限的机器；国家来自 Agent 自报。 */
export function FleetInsights({ agents, onOpen }: { agents: FleetAgent[]; onOpen: (agent: FleetAgent) => void }) {
  const t = useTranslations('admin.agents');
  const { locale } = useLocale();

  const regions = useMemo(() => {
    const names = (() => {
      try {
        return new Intl.DisplayNames([locale], { type: 'region' });
      } catch {
        return null;
      }
    })();
    const counts = new Map<string, { code: string | null; online: number; total: number; agents: FleetAgent[] }>();
    for (const agent of agents) {
      const code = countryOf(agent.region);
      const key = code ?? '?';
      const row = counts.get(key) ?? { code, online: 0, total: 0, agents: [] };
      row.total += 1;
      row.agents.push(agent);
      if (agent.active && agent.online === true) row.online += 1;
      counts.set(key, row);
    }
    return [...counts.values()]
      .sort((a, b) => b.total - a.total || (a.code ?? 'zz').localeCompare(b.code ?? 'zz'))
      .map((row) => ({ ...row, name: row.code ? (names?.of(row.code) ?? row.code) : t('regionUnknown') }));
  }, [agents, locale, t]);

  const busiest = useMemo(
    () =>
      agents
        .filter((a) => a.active && a.online === true)
        .map((a) => {
          const cpu = a.cpu_usage;
          const mem = percentOf(a.mem_used, a.mem_total);
          const disk = percentOf(a.disk_used, a.disk_total);
          return { agent: a, cpu, mem, disk, peak: peakResourcePercent(a) };
        })
        .filter((row): row is typeof row & { peak: number } => row.peak !== null)
        .sort((a, b) => b.peak - a.peak)
        .slice(0, 4),
    [agents],
  );

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <section className="polaris-card p-5">
        <PanelHeader icon={<Earth />} title={t('regionTitle')} description={t('regionHint')} className="mb-3" />
        <ul className="flex flex-col">
          {regions.slice(0, 6).map((row) => (
            <RegionRow key={row.code ?? 'unknown'} row={row} maxTotal={Math.max(...regions.map((r) => r.total), 1)} totalAgents={agents.length} t={t} />
          ))}
        </ul>
      </section>

      <section className="polaris-card p-5">
        <PanelHeader icon={<Flame />} title={t('busyTitle')} description={t('busyHint')} className="mb-3" />
        {busiest.length === 0 ? (
          <p className="py-6 text-center text-[12.5px] text-[var(--polaris-ink-4)]">{t('busyEmpty')}</p>
        ) : (
          <ul className="flex flex-col">
            {busiest.map(({ agent, cpu, mem, disk }) => (
              <li key={agent.id}>
                <button
                  type="button"
                  onClick={() => onOpen(agent)}
                  className="flex w-full items-center gap-3 rounded-lg px-1.5 py-2 text-left transition-colors hover:bg-[var(--polaris-hover)]"
                >
                  <OsBadge os={agent.os} size="sm" />
                  <span className="w-28 shrink-0 truncate text-[13px] font-medium text-[var(--polaris-ink)]">{agent.name}</span>
                  <span className="grid flex-1 grid-cols-3 gap-4">
                    {[
                      { key: 'cpu', label: 'CPU', value: cpu },
                      { key: 'mem', label: t('colMemory'), value: mem },
                      { key: 'disk', label: t('colDisk'), value: disk },
                    ].map((metric) => (
                      <span key={metric.key} className="flex min-w-0 flex-col gap-1.5">
                        <span className="flex items-baseline justify-between gap-1 text-[11px] leading-none">
                          <span className="truncate text-[var(--polaris-ink-4)]">{metric.label}</span>
                          <span className="polaris-num font-medium text-[var(--polaris-ink-2)]">
                            {metric.value === null ? '—' : `${Math.round(metric.value)}%`}
                          </span>
                        </span>
                        <Meter value={metric.value} tone={loadTone(metric.value) === 'up' ? 'primary' : loadTone(metric.value)} />
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
