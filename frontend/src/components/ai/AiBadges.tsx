import clsx from 'clsx';
import { useTranslations } from 'use-intl';
import type { AiCheckType } from '../../../../shared/ai-check';

const BADGE_CLASS =
  'inline-flex h-[18px] shrink-0 items-center rounded-[5px] border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-1.5 text-[10.5px] font-medium leading-none text-[var(--polaris-ink-2)]';

/** Subtle micro-badges for non-default check types and SSE streaming. / 非默认检查类型与 SSE 流式探测的克制微徽标。 */
export function AiCheckBadges({ checkType, stream, className }: { checkType: AiCheckType; stream: boolean; className?: string }) {
  const t = useTranslations('ai');
  const showType = checkType !== 'chat';
  const showStream = stream && checkType !== 'embeddings';
  if (!showType && !showStream) return null;
  return (
    <span className={clsx('inline-flex shrink-0 items-center gap-1', className)}>
      {showType ? <span className={BADGE_CLASS}>{t(`checkTypes.${checkType}`)}</span> : null}
      {showStream ? <span className={clsx(BADGE_CLASS, 'text-[var(--polaris-ink-3)]')}>{t('sseBadge')}</span> : null}
    </span>
  );
}
