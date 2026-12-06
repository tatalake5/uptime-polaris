import clsx from 'clsx';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslations } from 'use-intl';
import type { IncidentImpact, IncidentStatus } from '../../../../shared/status-operations';

const IMPACT_STYLE: Record<IncidentImpact, string> = {
  critical: 'border-danger/30 bg-danger/10 text-danger-600 dark:text-danger-400',
  major: 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-400',
  minor: 'border-warning/35 bg-warning/12 text-warning-700 dark:text-warning-400',
  none: 'border-[var(--polaris-line)] bg-[var(--polaris-well)] text-[var(--polaris-ink-3)]',
};

const IMPACT_DOT: Record<IncidentImpact, string> = {
  critical: 'bg-danger',
  major: 'bg-orange-500',
  minor: 'bg-warning',
  none: 'bg-default-400',
};

const STATUS_STYLE: Record<IncidentStatus, string> = {
  investigating: 'border-danger/25 bg-danger/[0.07] text-danger-600 dark:text-danger-400',
  identified: 'border-warning/30 bg-warning/10 text-warning-700 dark:text-warning-400',
  monitoring: 'border-primary/25 bg-primary/10 text-primary-600 dark:text-primary-400',
  resolved: 'border-success/25 bg-success/10 text-success-700 dark:text-success-400',
};

const STATUS_DOT: Record<IncidentStatus, string> = {
  investigating: 'bg-danger',
  identified: 'bg-warning',
  monitoring: 'bg-primary',
  resolved: 'bg-success',
};

export function IncidentImpactBadge({ impact }: { impact: IncidentImpact }) {
  const t = useTranslations('admin.incidents');
  return (
    <span
      className={clsx(
        'inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-[11.5px] font-medium whitespace-nowrap',
        IMPACT_STYLE[impact],
      )}
    >
      <span className={clsx('h-1.5 w-1.5 rounded-full', IMPACT_DOT[impact])} aria-hidden="true" />
      {t(`impact.${impact}`)}
    </span>
  );
}

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const t = useTranslations('admin.incidents');
  return (
    <span
      className={clsx(
        'inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-[11.5px] font-medium whitespace-nowrap',
        STATUS_STYLE[status],
      )}
    >
      <span className={clsx('h-1.5 w-1.5 rounded-full', STATUS_DOT[status])} aria-hidden="true" />
      {t(`status.${status}`)}
    </span>
  );
}

export function IncidentVisibilityBadge({ isPublic }: { isPublic: boolean }) {
  const t = useTranslations('admin.incidents');
  return (
    <span
      className={clsx(
        'inline-flex h-[22px] items-center gap-1 rounded-full border px-2 text-[11.5px] font-medium whitespace-nowrap',
        isPublic
          ? 'border-[var(--polaris-line)] bg-[var(--polaris-card)] text-[var(--polaris-ink-2)]'
          : 'border-[var(--polaris-line-soft)] bg-[var(--polaris-well)] text-[var(--polaris-ink-4)]',
      )}
    >
      {isPublic ? <Eye size={11} aria-hidden="true" /> : <EyeOff size={11} aria-hidden="true" />}
      {t(isPublic ? 'visibility.public' : 'visibility.private')}
    </span>
  );
}

export function incidentStatusDotClass(status: IncidentStatus): string {
  return STATUS_DOT[status];
}
