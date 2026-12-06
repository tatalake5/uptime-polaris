import { formatBytes } from '@/admin/format';
import { useLocale } from '@/i18n/IntlProvider';
import {
  billingExpiryInfo,
  formatCurrencyAmount,
  hasPublicBilling,
  type AgentTelemetryExtension,
  type BillingCycle,
  type TrafficQuotaMode,
} from '@/types/agent-telemetry';
import type { Tone } from '@/types/tone';
import clsx from 'clsx';
import { ArrowDownUp, CalendarClock, CreditCard } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { IpStackBadges, SegmentedBar } from './SegmentedBar';

const CYCLE_SHORT_KEY: Record<BillingCycle, string> = {
  monthly: 'cycleMonthly',
  quarterly: 'cycleQuarterly',
  semiannual: 'cycleSemiannual',
  annual: 'cycleAnnual',
  biennial: 'cycleBiennial',
  triennial: 'cycleTriennial',
  one_time: 'cycleOneTime',
  free: 'cycleFree',
};

const QUOTA_MODE_KEY: Record<TrafficQuotaMode, string> = {
  both: 'quotaModeBoth',
  tx: 'quotaModeTx',
  rx: 'quotaModeRx',
};

export function formatBillingPriceLabel(
  data: AgentTelemetryExtension,
  locale: string,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  if (data.billing_cycle === 'free') return t('cycleFree');
  if (typeof data.billing_amount === 'number' && Number.isFinite(data.billing_amount)) {
    const formatted = formatCurrencyAmount(data.billing_amount, data.billing_currency, locale);
    if (!data.billing_cycle || data.billing_cycle === 'one_time') return formatted;
    return `${formatted}/${t(CYCLE_SHORT_KEY[data.billing_cycle])}`;
  }
  return data.billing_cycle ? t(CYCLE_SHORT_KEY[data.billing_cycle]) : '—';
}

export function formatBillingExpiryLabel(
  data: AgentTelemetryExtension,
  t: (key: string, values?: Record<string, string | number>) => string,
): { text: string; tone: Tone } {
  if (data.billing_cycle === 'one_time' || (data.billing_cycle === 'free' && !data.billing_expires_at)) {
    return { text: t('billingPermanent'), tone: 'up' };
  }
  const info = billingExpiryInfo(data.billing_expires_at);
  if (info.daysLeft === null) return { text: t('billingPermanent'), tone: 'idle' };
  if (info.expired) return { text: t('billingExpired'), tone: 'down' };
  const alertDays = data.billing_alert_days ?? 7;
  const tone: Tone = info.daysLeft <= alertDays ? 'warn' : 'up';
  return { text: t('billingDaysLeft', { days: info.daysLeft }), tone };
}

export function ServerBillingQuotaCard({
  data,
  className,
}: {
  data: AgentTelemetryExtension;
  className?: string;
}) {
  const t = useTranslations('presentation');
  const { locale } = useLocale();
  const showBilling = hasPublicBilling(data);
  const hasTraffic =
    data.traffic_quota_bytes != null ||
    data.traffic_used_bytes != null ||
    data.traffic_tx_bytes != null ||
    data.traffic_rx_bytes != null;
  const hasStack = Boolean(data.has_ipv4 || data.has_ipv6);

  if (!showBilling && !hasTraffic && !hasStack) return null;

  const usedBytes = data.traffic_used_bytes ?? ((data.traffic_tx_bytes ?? 0) + (data.traffic_rx_bytes ?? 0));
  const quotaBytes = data.traffic_quota_bytes ?? null;
  const usedPct =
    data.traffic_used_percent != null
      ? data.traffic_used_percent
      : quotaBytes && quotaBytes > 0
        ? Math.min(100, (usedBytes / quotaBytes) * 100)
        : null;
  const alertPct = data.traffic_alert_percent ?? 85;
  const quotaTone: Tone =
    usedPct == null
      ? 'idle'
      : usedPct >= 95
        ? 'down'
        : usedPct >= alertPct
          ? 'warn'
          : 'up';

  const expiry = formatBillingExpiryLabel(data, t);
  const priceLabel = formatBillingPriceLabel(data, locale, t);
  const quotaMode = data.traffic_quota_mode ?? 'both';

  return (
    <section className={clsx('polaris-card p-5', className)}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold tracking-[-0.01em] text-[var(--polaris-ink)]">
          <CreditCard size={15} className="text-[var(--polaris-ink-4)]" aria-hidden="true" />
          {t('billingAndQuota')}
        </h2>
        <IpStackBadges hasIpv4={data.has_ipv4} hasIpv6={data.has_ipv6} />
      </div>

      <div className={clsx('grid grid-cols-1 gap-4', showBilling && hasTraffic && 'lg:grid-cols-2')}>
        {showBilling ? (
          <div className="polaris-well flex flex-col gap-3 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--polaris-ink-3)]">{t('billingInfo')}</span>
              {data.billing_auto_renew ? (
                <span className="inline-flex h-5 items-center rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  {t('billingAutoRenew')}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <span className="polaris-num text-[20px] font-semibold tracking-tight text-[var(--polaris-ink)]">
                {priceLabel}
              </span>
              <span
                className={clsx(
                  'inline-flex items-center gap-1.5 text-[12.5px] font-medium',
                  expiry.tone === 'down'
                    ? 'text-danger-600'
                    : expiry.tone === 'warn'
                      ? 'text-warning-700'
                      : 'text-[var(--polaris-ink-2)]',
                )}
              >
                <CalendarClock size={13} aria-hidden="true" />
                {expiry.text}
              </span>
            </div>
            {data.billing_expires_at ? (
              <p className="polaris-num text-[11.5px] text-[var(--polaris-ink-4)]">
                {t('billingExpiresAt', { date: billingExpiryInfo(data.billing_expires_at).dateLabel ?? data.billing_expires_at })}
              </p>
            ) : null}
          </div>
        ) : null}

        {hasTraffic ? (
          <div className="polaris-well flex flex-col gap-3 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--polaris-ink-3)]">
                <ArrowDownUp size={13} aria-hidden="true" />
                {t('monthlyTraffic')}
              </span>
              <span className="rounded-md bg-[var(--polaris-active)] px-2 py-0.5 text-[11px] text-[var(--polaris-ink-2)]">
                {t(QUOTA_MODE_KEY[quotaMode])}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-[13px]">
              <span className="polaris-num font-semibold text-[var(--polaris-ink)]">
                {formatBytes(usedBytes)} / {quotaBytes ? formatBytes(quotaBytes) : '∞'}
              </span>
              {usedPct != null ? (
                <span
                  className={clsx(
                    'polaris-num text-[12.5px] font-semibold',
                    quotaTone === 'down' ? 'text-danger-600' : quotaTone === 'warn' ? 'text-warning-700' : 'text-[var(--polaris-ink-2)]',
                  )}
                >
                  {usedPct.toFixed(1)}%
                </span>
              ) : null}
            </div>
            <SegmentedBar
              percent={quotaBytes ? usedPct : usedBytes > 0 ? 18 : 0}
              tone={quotaBytes ? quotaTone : 'up'}
              segments={20}
              height="h-2"
              label={t('monthlyTraffic')}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--polaris-ink-4)]">
              <span className="polaris-num">
                ↑ {formatBytes(data.traffic_tx_bytes ?? 0)} · ↓ {formatBytes(data.traffic_rx_bytes ?? 0)}
              </span>
              {data.traffic_reset_day ? (
                <span className="polaris-num">{t('quotaResetDay', { day: data.traffic_reset_day })}</span>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
