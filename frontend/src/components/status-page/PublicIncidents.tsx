import { useLocale } from '@/i18n/IntlProvider';
import { MotionDisclosure } from '@/components/ui/MotionDisclosure';
import { splitPublicIncidents, type PublicIncident } from '@/lib/status-operations';
import clsx from 'clsx';
import { ArrowUpRight, CheckCircle2, ChevronDown, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import type { IncidentImpact, IncidentStatus } from '../../../../shared/status-operations';

const IMPACT_BORDER: Record<IncidentImpact, string> = {
  critical: 'border-l-danger',
  major: 'border-l-orange-500',
  minor: 'border-l-warning',
  none: 'border-l-[var(--polaris-line-strong)]',
};

const IMPACT_BADGE: Record<IncidentImpact, string> = {
  critical: 'border-danger/30 bg-danger/10 text-danger-600 dark:text-danger-400',
  major: 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-400',
  minor: 'border-warning/35 bg-warning/12 text-warning-700 dark:text-warning-400',
  none: 'border-[var(--polaris-line)] bg-[var(--polaris-well)] text-[var(--polaris-ink-3)]',
};

const STATUS_DOT: Record<IncidentStatus, string> = {
  investigating: 'bg-danger',
  identified: 'bg-warning',
  monitoring: 'bg-primary',
  resolved: 'bg-success',
};

function IncidentCard({
  incident,
  defaultExpanded = false,
}: {
  incident: PublicIncident;
  defaultExpanded?: boolean;
}) {
  const t = useTranslations('incidents');
  const { locale } = useLocale();
  const [expanded, setExpanded] = useState(defaultExpanded);

  useEffect(() => {
    if (defaultExpanded) setExpanded(true);
  }, [defaultExpanded]);

  const orderedUpdates = useMemo(() => [...incident.updates].reverse(), [incident.updates]);
  const latest = orderedUpdates[0];
  const hasHistory = orderedUpdates.length > 1;

  const formatTime = (ts: number) =>
    new Date(ts * 1000).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <article
      id={`incident-${incident.id}`}
      className={clsx(
        'polaris-card scroll-mt-20 border-l-[3px] px-4 py-3.5 sm:px-5 sm:py-4',
        IMPACT_BORDER[incident.impact],
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={clsx(
            'inline-flex h-[21px] items-center rounded-full border px-2 text-[11px] font-medium',
            IMPACT_BADGE[incident.impact],
          )}
        >
          {t(`impact.${incident.impact}`)}
        </span>
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--polaris-ink-2)]">
          <span className={clsx('h-1.5 w-1.5 rounded-full', STATUS_DOT[incident.status])} aria-hidden="true" />
          {t(`status.${incident.status}`)}
        </span>
        <time className="polaris-num ml-auto text-[11.5px] text-[var(--polaris-ink-4)]">
          {formatTime(incident.updated_at)}
        </time>
      </div>

      <h3 className="mt-2 text-[15px] leading-snug font-semibold text-[var(--polaris-ink)]">
        {incident.title}
      </h3>

      {incident.monitors.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11.5px] text-[var(--polaris-ink-4)]">{t('affectedMonitors')}:</span>
          {incident.monitors.map((monitor) => (
            <Link
              key={monitor.id}
              to={`/monitor/${monitor.num_id}`}
              className="inline-flex h-5 items-center gap-0.5 rounded-md border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2 text-[11px] font-medium text-[var(--polaris-ink-2)] transition-colors hover:border-[var(--polaris-line-strong)] hover:text-[var(--polaris-ink)]"
            >
              {monitor.name}
              <ArrowUpRight size={10.5} className="text-[var(--polaris-ink-4)]" aria-hidden="true" />
            </Link>
          ))}
        </div>
      ) : null}

      {latest && !expanded ? (
        <p className="mt-2.5 whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--polaris-ink-2)]">
          {latest.message}
        </p>
      ) : null}

      <MotionDisclosure open={expanded && orderedUpdates.length > 0}>
        <ol className="mt-3.5 border-t border-[var(--polaris-line-soft)] pt-3.5">
          {orderedUpdates.map((update, idx) => {
            const isLast = idx === orderedUpdates.length - 1;
            return (
              <li key={update.id} className={clsx('relative pl-5', !isLast && 'pb-4')}>
                {!isLast ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-3 bottom-0 left-[4px] w-px bg-[var(--polaris-line)]"
                  />
                ) : null}
                <span
                  aria-hidden="true"
                  className={clsx(
                    'absolute top-1.5 left-0 h-[9px] w-[9px] rounded-full ring-2 ring-[var(--polaris-card)]',
                    STATUS_DOT[update.status],
                  )}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] font-semibold text-[var(--polaris-ink)]">
                    {t(`status.${update.status}`)}
                  </span>
                  <time className="polaris-num text-[11px] text-[var(--polaris-ink-4)]">
                    {formatTime(update.created_at)}
                  </time>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--polaris-ink-2)]">
                  {update.message}
                </p>
              </li>
            );
          })}
        </ol>
      </MotionDisclosure>

      {hasHistory ? (
        <div className="mt-2.5">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--polaris-ink-3)] transition-colors hover:text-[var(--polaris-ink)]"
          >
            <ChevronDown
              size={13}
              className={clsx('transition-transform', expanded && 'rotate-180')}
              aria-hidden="true"
            />
            {expanded
              ? t('hideTimeline')
              : t('showTimeline', { n: orderedUpdates.length })}
          </button>
        </div>
      ) : null}
    </article>
  );
}

export function PublicActiveIncidents({ incidents }: { incidents: PublicIncident[] }) {
  const t = useTranslations('incidents');
  const { active } = useMemo(() => splitPublicIncidents(incidents), [incidents]);
  const [hashId, setHashId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const match = window.location.hash.match(/^#incident-(.+)$/);
    if (match) setHashId(match[1]);
  }, []);

  if (active.length === 0) return null;

  return (
    <section aria-label={t('activeTitle')} className="mb-6 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <TriangleAlert size={14} className="text-warning" aria-hidden="true" />
        <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--polaris-ink)]">
          {t('activeTitle')}
        </h2>
        <span className="polaris-num rounded-full bg-[var(--polaris-active)] px-2 py-0.5 text-[11px] font-medium text-[var(--polaris-ink-3)]">
          {active.length}
        </span>
      </div>
      <div className="flex flex-col gap-3">
        {active.map((incident) => (
          <IncidentCard
            key={incident.id}
            incident={incident}
            defaultExpanded={hashId === incident.id}
          />
        ))}
      </div>
    </section>
  );
}

export function PublicResolvedIncidents({ incidents }: { incidents: PublicIncident[] }) {
  const t = useTranslations('incidents');
  const { resolved } = useMemo(() => splitPublicIncidents(incidents), [incidents]);
  const [open, setOpen] = useState(false);
  const [hashId, setHashId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const match = window.location.hash.match(/^#incident-(.+)$/);
    if (match && resolved.some((item) => item.id === match[1])) {
      setHashId(match[1]);
      setOpen(true);
    }
  }, [resolved]);

  if (resolved.length === 0) return null;

  return (
    <section aria-label={t('resolvedTitle')} className="mt-8">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-xl border border-[var(--polaris-line)] bg-[var(--polaris-card)] px-4 py-3 text-left transition-colors hover:bg-[var(--polaris-hover)]"
      >
        <CheckCircle2 size={14.5} className="shrink-0 text-success" aria-hidden="true" />
        <span className="text-[13.5px] font-semibold text-[var(--polaris-ink)]">
          {t('resolvedTitle')}
        </span>
        <span className="polaris-num rounded-full bg-[var(--polaris-active)] px-2 py-0.5 text-[11px] font-medium text-[var(--polaris-ink-3)]">
          {resolved.length}
        </span>
        <ChevronDown
          size={15}
          className={clsx('ml-auto shrink-0 text-[var(--polaris-ink-4)] transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>

      <MotionDisclosure open={open}>
        <div className="mt-3 flex flex-col gap-3">
          {resolved.map((incident) => (
            <IncidentCard
              key={incident.id}
              incident={incident}
              defaultExpanded={hashId === incident.id}
            />
          ))}
        </div>
      </MotionDisclosure>
    </section>
  );
}
