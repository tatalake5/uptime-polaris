import { CountryFlag, countryOf, placeOf } from '@/admin/components/CountryFlag';
import { MULTI_NODE_COLORS, type MultiNodeSeriesItem } from '@/components/charts/MultiNodeLatencyChart';
import { StatusDot } from '@/components/ui/StatusDot';
import type { Tone } from '@/types/tone';
import clsx from 'clsx';
import { Server } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Suspense, lazy, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import type { CheckConsensus, ProbeNodeDetail, ProbeUnavailableReason } from '../../../../shared/monitor-consensus';

const MultiNodeLatencyChart = lazy(() =>
  import('@/components/charts/MultiNodeLatencyChart').then((m) => ({ default: m.MultiNodeLatencyChart })),
);

const CONSENSUS_KEY: Record<CheckConsensus, string> = {
  majority: 'detail.consensusMajority',
  all_down: 'detail.consensusAllDown',
  any_down: 'detail.consensusAnyDown',
};

const REASON_KEY: Record<ProbeUnavailableReason, string> = {
  agent_missing: 'detail.probeReason.agent_missing',
  agent_disabled: 'detail.probeReason.agent_disabled',
  probe_disabled: 'detail.probeReason.probe_disabled',
  capability_missing: 'detail.probeReason.capability_missing',
  agent_offline: 'detail.probeReason.agent_offline',
  no_sample: 'detail.probeReason.no_sample',
  sample_expired: 'detail.probeReason.sample_expired',
  monitor_paused: 'detail.probeReason.monitor_paused',
};

function nodeDisplayName(node: ProbeNodeDetail, t: ReturnType<typeof useTranslations>): string {
  if (node.node_id === 'server') return node.name || t('detail.multiProbeServer');
  if (node.node_id === 'worker') return node.name || t('detail.multiProbeWorker');
  return node.name || node.node_id;
}

export function MultiNodeProbeCard({
  consensus,
  nodes,
}: {
  consensus: CheckConsensus | null;
  nodes: ProbeNodeDetail[];
}) {
  const t = useTranslations();
  const locale = useLocale();
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());

  const toggleNode = (nodeId: string) => {
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else if (next.size >= nodes.length - 1) {
        // Clicking the last remaining visible series resets visibility to all nodes.
        return new Set();
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  const validCount = useMemo(() => nodes.filter((n) => n.available).length, [nodes]);
  const unreachableCount = nodes.length - validCount;

  const series = useMemo<MultiNodeSeriesItem[]>(
    () =>
      nodes.map((node, index) => {
        const swatch = MULTI_NODE_COLORS[index % MULTI_NODE_COLORS.length];
        return {
          id: node.node_id,
          label: nodeDisplayName(node, t),
          colorLight: swatch.light,
          colorDark: swatch.dark,
          hidden: hiddenIds.has(node.node_id),
          history: node.history ?? [],
        };
      }),
    [nodes, hiddenIds, t],
  );

  const hasHistory = useMemo(
    () => series.some((item) => item.history.some((point) => point.status !== 0 && Number.isFinite(point.latency_ms))),
    [series],
  );

  const clock = (sec: number) => new Date(sec * 1000).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

  return (
    <section className="polaris-card mt-5 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[14px] font-semibold text-[var(--polaris-ink)]">{t('detail.multiProbeTitle')}</h2>
        {consensus ? (
          <span className="inline-flex h-5 items-center rounded-full border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2 text-[11px] font-medium text-[var(--polaris-ink-2)]">
            {t(CONSENSUS_KEY[consensus])}
          </span>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-[12px] text-[var(--polaris-ink-3)]">
          <span className="polaris-num inline-flex items-center gap-1.5">
            <StatusDot tone="up" size={6} />
            {t('detail.multiProbeValidNodes', { count: validCount })}
          </span>
          {unreachableCount > 0 ? (
            <span className="polaris-num inline-flex items-center gap-1.5 text-[var(--polaris-ink-4)]">
              <StatusDot tone="idle" size={6} />
              {t('detail.multiProbeUnreachableNodes', { count: unreachableCount })}
            </span>
          ) : null}
        </div>
      </div>

      {/* Node status grid / 节点状态网格 */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {nodes.map((node, index) => {
          const swatch = MULTI_NODE_COLORS[index % MULTI_NODE_COLORS.length];
          const color = dark ? swatch.dark : swatch.light;
          const hidden = hiddenIds.has(node.node_id);
          const unreachable = !node.available || node.reason !== null;
          const tone: Tone = unreachable
            ? 'idle'
            : node.status === 1
              ? 'up'
              : node.status === 2
                ? 'warn'
                : node.status === 4
                  ? 'pending'
                  : 'down';
          const statusText = unreachable
            ? t('detail.multiProbeNodeUnreachable')
            : node.status === 1
              ? t('node.online')
              : node.status === 2
                ? t('common.status.warn')
                : node.status === 4
                  ? t('node.pending')
                  : t('node.offline');
          const country = node.country ?? countryOf(node.region);
          const place = placeOf(node.region) ?? node.region;
          const isLocal = node.node_id === 'server' || node.node_id === 'worker';

          return (
            <button
              key={node.node_id}
              type="button"
              onClick={() => toggleNode(node.node_id)}
              aria-pressed={!hidden}
              className={clsx(
                'polaris-well flex flex-col gap-1.5 rounded-xl border px-3.5 py-3 text-left transition-all',
                hidden
                  ? 'border-[var(--polaris-line-soft)] opacity-50'
                  : 'border-[var(--polaris-line)] hover:border-[var(--polaris-line-strong)]',
              )}
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: color, opacity: hidden ? 0.35 : 1 }}
                />
                {isLocal ? (
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--polaris-active)] text-[var(--polaris-ink-3)]">
                    <Server size={11} />
                  </span>
                ) : (
                  <CountryFlag code={country} size={16} />
                )}
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--polaris-ink)]">
                  {nodeDisplayName(node, t)}
                </span>
                <span className="polaris-num shrink-0 text-[13px] font-semibold text-[var(--polaris-ink)]">
                  {!unreachable && node.status !== 0 && node.latency_ms !== null && Number.isFinite(node.latency_ms)
                    ? `${Math.round(node.latency_ms)}ms`
                    : '—'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px]">
                <span
                  className={clsx(
                    'inline-flex items-center gap-1 font-medium',
                    tone === 'down'
                      ? 'text-danger-600'
                      : tone === 'warn'
                        ? 'text-warning-700'
                        : tone === 'pending'
                          ? 'text-orange-700 dark:text-orange-400'
                          : tone === 'up'
                            ? 'text-success-700'
                            : 'text-[var(--polaris-ink-4)]',
                  )}
                >
                  <StatusDot tone={tone} size={5} />
                  {statusText}
                </span>
                {node.reason ? (
                  <span className="truncate text-[var(--polaris-ink-4)]">{t(REASON_KEY[node.reason])}</span>
                ) : place ? (
                  <span className="truncate text-[var(--polaris-ink-3)]">{place}</span>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>

      {/* Regional / per-node latency comparison line chart / 地区与节点延迟对比折线图 */}
      <div className="mt-5 border-t border-[var(--polaris-line-soft)] pt-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[13px] font-medium text-[var(--polaris-ink-2)]">{t('detail.multiProbeChartTitle')}</h3>
          <span className="text-[11.5px] text-[var(--polaris-ink-4)]">{t('detail.multiProbeChartHint')}</span>
        </div>
        {hasHistory ? (
          <Suspense fallback={<div className="polaris-well h-[240px] animate-pulse rounded-xl" aria-hidden="true" />}>
            <MultiNodeLatencyChart
              series={series}
              label={t('detail.multiProbeChartTitle')}
              formatX={clock}
              formatTip={(v) => new Date(v * 1000).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}
              height={240}
            />
          </Suspense>
        ) : (
          <div className="polaris-well polaris-grid-bg flex h-[180px] items-center justify-center rounded-xl text-[12.5px] text-[var(--polaris-ink-3)]">
            {t('detail.multiProbeNoHistory')}
          </div>
        )}
      </div>
    </section>
  );
}
