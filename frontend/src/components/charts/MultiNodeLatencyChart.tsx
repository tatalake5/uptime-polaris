import { useReducedMotion } from '@/lib/useReducedMotion';
import { useTheme } from 'next-themes';
import { useMemo } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';

export interface MultiNodeSeriesItem {
  id: string;
  label: string;
  colorLight: string;
  colorDark: string;
  hidden: boolean;
  history: { timestamp: number; status: 0 | 1 | 2; latency_ms: number }[];
}

export const MULTI_NODE_COLORS: ReadonlyArray<{ light: string; dark: string }> = [
  { light: '#2563eb', dark: '#60a5fa' },
  { light: '#059669', dark: '#34d399' },
  { light: '#d97706', dark: '#fbbf24' },
  { light: '#7c3aed', dark: '#a78bfa' },
  { light: '#db2777', dark: '#f472b6' },
  { light: '#0891b2', dark: '#22d3ee' },
  { light: '#ea580c', dark: '#fb923c' },
  { light: '#4f46e5', dark: '#818cf8' },
];

type ChartRow = { t: number } & Record<string, number | null>;

export function MultiNodeLatencyChart({
  series,
  label,
  formatX,
  formatTip,
  height = 240,
}: {
  series: MultiNodeSeriesItem[];
  label: string;
  formatX: (t: number) => string;
  formatTip?: (t: number) => string;
  height?: number;
}) {
  const { resolvedTheme } = useTheme();
  const reduced = useReducedMotion();
  const dark = resolvedTheme === 'dark';
  const cardBg = 'var(--polaris-card)';

  const visibleSeries = useMemo(() => series.filter((item) => !item.hidden), [series]);

  const data = useMemo<ChartRow[]>(() => {
    const byTime = new Map<number, ChartRow>();
    for (const item of series) {
      for (const point of item.history) {
        if (!Number.isFinite(point.timestamp)) continue;
        let row = byTime.get(point.timestamp);
        if (!row) {
          row = { t: point.timestamp };
          byTime.set(point.timestamp, row);
        }
        row[item.id] = point.status !== 0 && Number.isFinite(point.latency_ms) ? point.latency_ms : null;
      }
    }
    return [...byTime.values()].sort((a, b) => a.t - b.t);
  }, [series]);

  return (
    <div
      className="polaris-chart relative"
      style={{ height }}
      onPointerDownCapture={(event) => { event.currentTarget.dataset.pointerFocus = 'true'; }}
      onKeyDownCapture={(event) => { delete event.currentTarget.dataset.pointerFocus; }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) delete event.currentTarget.dataset.pointerFocus;
      }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} aria-label={label}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            domain={['dataMin', 'dataMax']}
            tickFormatter={formatX}
            tickLine={false}
            axisLine={false}
            minTickGap={48}
            tickMargin={8}
          />
          <YAxis
            width={52}
            tickFormatter={(v: number) => `${Math.round(v)}ms`}
            tickLine={false}
            axisLine={false}
            tickCount={4}
            domain={[0, 'auto']}
          />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: 'currentColor', strokeOpacity: 0.16, strokeWidth: 1, strokeDasharray: '3 3' }}
            content={(props: TooltipContentProps) => (
              <MultiNodeTooltip
                {...props}
                series={visibleSeries}
                dark={dark}
                formatX={formatTip ?? formatX}
              />
            )}
          />
          {visibleSeries.map((item) => {
            const stroke = dark ? item.colorDark : item.colorLight;
            return (
              <Line
                key={item.id}
                type="monotone"
                dataKey={item.id}
                name={item.label}
                stroke={stroke}
                strokeWidth={1.85}
                connectNulls={false}
                dot={false}
                activeDot={{ r: 3.5, strokeWidth: 2, stroke: cardBg, fill: stroke }}
                animationDuration={550}
                isAnimationActive={!reduced}
                animationEasing="ease-out"
              />
            );
          })}
        </LineChart>
      </ResponsiveContainer>

      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{label}</th>
              {visibleSeries.map((item) => (
                <th key={item.id} scope="col">{item.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row) => (
              <tr key={row.t}>
                <th scope="row">{(formatTip ?? formatX)(row.t)}</th>
                {visibleSeries.map((item) => {
                  const val = row[item.id];
                  return <td key={item.id}>{typeof val === 'number' ? `${Math.round(val)}ms` : '—'}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MultiNodeTooltip({
  active,
  payload,
  series,
  dark,
  formatX,
}: Omit<TooltipContentProps, 'label'> & {
  series: MultiNodeSeriesItem[];
  dark: boolean;
  formatX: (t: number) => string;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload as ChartRow | undefined;
  if (!row) return null;

  return (
    <div className="min-w-[11rem] rounded-[10px] border border-[var(--polaris-line)] bg-[var(--polaris-card)] px-3 py-2.5 shadow-[var(--polaris-shadow-float)]">
      <p className="polaris-num text-[11.5px] text-[var(--polaris-ink-4)]">{formatX(row.t)}</p>
      <div className="mt-1.5 flex flex-col gap-1">
        {series.map((item) => {
          const value = row[item.id];
          const color = dark ? item.colorDark : item.colorLight;
          return (
            <p key={item.id} className="flex items-center gap-2 text-[12px] text-[var(--polaris-ink-3)]">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-[3px]" style={{ backgroundColor: color }} />
              <span className="truncate">{item.label}</span>
              <span className="polaris-num ml-auto pl-3 text-[12.5px] font-semibold text-[var(--polaris-ink)]">
                {typeof value === 'number' && Number.isFinite(value) ? `${Math.round(value)}ms` : '—'}
              </span>
            </p>
          );
        })}
      </div>
    </div>
  );
}
