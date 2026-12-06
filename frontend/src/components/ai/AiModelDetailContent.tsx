import { requestJson } from '@/api/client';
import { ApiError, isRetryableApiError } from '@/api/errors';
import { publicApiUrl } from '@/api/public-url';
import { AiCheckBadges } from '@/components/ai/AiBadges';
import { AiHistory } from '@/components/ai/AiHistory';
import { AiRail } from '@/components/ai/AiRail';
import { effectiveCheckType, effectiveStream, formatTpsValue, formatTtftMs } from '@/components/ai/performance';
import { aiLiveLabelKey, aiLiveTone } from '@/components/ai/status';
import { usePageConfig } from '@/components/context/PageConfigContext';
import { usePresentationView } from '@/components/context/PresentationViewContext';
import { CustomLayoutBlock } from '@/components/layout/CustomLayoutBlocks';
import { LayoutBlockWrapper } from '@/components/layout/LayoutBlockWrapper';
import { GlyphTile } from '@/components/ui/GlyphTile';
import { TONE_TEXT } from '@/components/ui/StatusDot';
import { usePreviewInteraction } from '@/config/preview-draft';
import { useTimeAgo } from '@/hooks/useTimeAgo';
import { isCustomBlockType, normalizePageLayout, type PageLayoutBlock } from '@/lib/page-layout';
import clsx from 'clsx';
import { ArrowLeft, Bot, CloudOff, RotateCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import useSWR from 'swr';
import { useFormatter, useTranslations } from 'use-intl';
import type { PublicAiModel } from '../../../../shared/ai-management';

function availabilityInk(value: number | null) {
  if (value === null) return 'text-[var(--polaris-ink-4)]';
  if (value >= 99) return 'text-[var(--polaris-ink)]';
  if (value >= 95) return 'text-warning-700';
  return 'text-danger-600';
}

export function AiModelDetailContent({ modelId }: { modelId: string }) {
  const t = useTranslations('ai');
  const p = useTranslations('presentation');
  const format = useFormatter();
  const ago = useTimeAgo();
  const navigate = useNavigate();
  const location = useLocation();
  const { pageId } = usePageConfig();
  const presentation = usePresentationView();
  const preview = usePreviewInteraction('ai');
  const [refreshing, setRefreshing] = useState(false);

  const layout = useMemo(
    () => normalizePageLayout('ai', preview.draft?.pageLayout ?? presentation?.pageLayout),
    [preview.draft?.pageLayout, presentation?.pageLayout],
  );
  const blocks = layout.detail?.blocks ?? [];

  const detailUrl = modelId ? publicApiUrl(`/api/public/ai/models/${encodeURIComponent(modelId)}`, pageId) : null;
  const resource = useSWR<{ model: PublicAiModel }>(
    detailUrl,
    requestJson<{ model: PublicAiModel }>,
    { revalidateOnFocus: false, shouldRetryOnError: isRetryableApiError, errorRetryCount: 1 },
  );

  const fromState = (location.state as { from?: string } | null)?.from;
  const fallbackListHref = `/ai${location.search}`;

  const handleBack = () => {
    if (fromState) {
      void navigate(fromState);
    } else if (window.history.state?.idx > 0) {
      void navigate(-1);
    } else {
      void navigate(fallbackListHref);
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await resource.mutate();
    } catch {
      // SWR holds the error state for the inline alert.
    } finally {
      setRefreshing(false);
    }
  };

  const backButton = (
    <button
      type="button"
      onClick={handleBack}
      className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-[var(--polaris-ink-3)] transition-colors hover:text-[var(--polaris-ink)]"
    >
      <ArrowLeft size={14} aria-hidden="true" />
      {t('backToList')}
    </button>
  );

  const notFound = resource.error instanceof ApiError && [401, 403, 404].includes(resource.error.status);
  const model = notFound ? undefined : resource.data?.model;

  if (resource.isLoading && !model) {
    return (
      <div className="pt-8 pb-6">
        {backButton}
        <div className="flex items-center gap-4">
          <span className="polaris-shimmer h-12 w-12 rounded-xl" />
          <span className="flex flex-col gap-2">
            <span className="polaris-shimmer h-6 w-56 rounded" />
            <span className="polaris-shimmer h-4 w-40 rounded" />
          </span>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="polaris-shimmer h-20 rounded-xl" />
          ))}
        </div>
        <span className="polaris-shimmer mt-6 block h-48 rounded-xl" />
      </div>
    );
  }

  if (notFound || (!resource.error && !model)) {
    return (
      <div className="pt-8 pb-6">
        {backButton}
        <div className="polaris-card flex flex-col items-center px-6 py-14 text-center">
          <Bot size={24} className="text-[var(--polaris-ink-4)]" aria-hidden="true" />
          <p className="mt-3 text-[15px] font-semibold text-[var(--polaris-ink)]">{t('modelNotFound')}</p>
          <p className="mt-1 max-w-md text-[13px] text-[var(--polaris-ink-3)]">{t('historyHidden')}</p>
          <Link
            to={fallbackListHref}
            className="mt-5 inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--polaris-line-strong)] bg-[var(--polaris-card)] px-3.5 text-[12.5px] font-medium text-[var(--polaris-ink-2)] transition-colors hover:text-[var(--polaris-ink)]"
          >
            <ArrowLeft size={13} aria-hidden="true" />
            {t('backToList')}
          </Link>
        </div>
      </div>
    );
  }

  if (resource.error && !model) {
    return (
      <div className="pt-8 pb-6">
        {backButton}
        <div role="alert" className="polaris-card flex flex-col items-center px-6 py-14 text-center">
          <CloudOff size={24} className="text-[var(--polaris-ink-4)]" aria-hidden="true" />
          <p className="mt-3 text-[14px] font-semibold text-[var(--polaris-ink)]">{t('loadFailed')}</p>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--polaris-line-strong)] bg-[var(--polaris-card)] px-3.5 text-[12.5px] font-medium text-[var(--polaris-ink-2)] transition-colors hover:text-[var(--polaris-ink)]"
          >
            <RotateCw size={13} className={clsx(refreshing && 'animate-spin')} aria-hidden="true" />
            {t('retry')}
          </button>
        </div>
      </div>
    );
  }

  if (!model) return null;

  const { live } = model;
  const tone = aiLiveTone(live, Boolean(resource.error));
  const showLatency = presentation?.showLatency !== false;
  const showAvailability = presentation?.showAvailability !== false;
  const ttft = formatTtftMs(live.ttftMs);
  const tps = formatTpsValue(live.tps);
  const isStream = effectiveStream(model);

  const kpis: Array<{ label: string; value: string; sub?: string; ink?: string }> = [];
  if (showAvailability) {
    kpis.push({
      label: t('observedAvailability'),
      value: live.availabilityPct === null ? '—' : `${format.number(live.availabilityPct, { maximumFractionDigits: 2 })}%`,
      ink: availabilityInk(live.availabilityPct),
    });
  }
  if (showLatency) {
    kpis.push({
      label: t('latestLatency'),
      value: live.latencyMs === null ? '—' : `${format.number(Math.round(live.latencyMs))} ms`,
    });
    if (isStream || ttft !== null) {
      kpis.push({
        label: t('latestTtft'),
        value: ttft === null ? '—' : `${ttft} ms`,
      });
    }
    if (isStream || tps !== null) {
      kpis.push({
        label: t('latestTps'),
        value: tps === null ? '—' : t('metricTps', { value: tps }),
      });
    }
  }
  kpis.push({
    label: t('latestCheck'),
    value: live.checkedAt ? ago(live.checkedAt) : t('noChecks'),
    sub: live.checkedAt
      ? format.dateTime(new Date(live.checkedAt * 1000), { dateStyle: 'medium', timeStyle: 'short' })
      : undefined,
  });

  const blockLabel = (block: PageLayoutBlock) => {
    if (typeof block.props?.title === 'string' && block.props.title.trim()) return block.props.title.trim();
    if (typeof block.props?.label === 'string' && block.props.label.trim()) return block.props.label.trim();
    switch (block.type) {
      case 'ai_model_header': return model.name;
      case 'ai_latency_charts': return t('recentTitle');
      case 'ai_specialized_checks': return p('layoutBlockAiSpecializedChecks');
      case 'ai_check_history': return p('layoutBlockAiCheckHistory');
      case 'custom_notice': return p('layoutBlockNotice');
      case 'custom_markdown': return p('layoutBlockMarkdown');
      case 'custom_html': return p('layoutBlockHtml');
      case 'divider': return p('layoutBlockDivider');
      default: return block.type;
    }
  };

  const renderBlock = (block: PageLayoutBlock) => {
    if (!block.visible) return null;

    if (isCustomBlockType(block.type)) {
      return (
        <LayoutBlockWrapper
          key={block.id}
          block={block}
          label={blockLabel(block)}
          isPreview={preview.isPreview}
          selectedBlockId={preview.selectedBlockId}
          hoveredBlockId={preview.hoveredBlockId}
          onSelectBlock={preview.selectBlock}
        >
          <CustomLayoutBlock block={block} isPreview={preview.isPreview} />
        </LayoutBlockWrapper>
      );
    }

    if (block.type === 'ai_model_header') {
      return (
        <LayoutBlockWrapper
          key={block.id}
          block={block}
          label={blockLabel(block)}
          collapsible={false}
          isPreview={preview.isPreview}
          selectedBlockId={preview.selectedBlockId}
          hoveredBlockId={preview.hoveredBlockId}
          onSelectBlock={preview.selectBlock}
        >
          <header className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-4">
              <GlyphTile size="lg" badge={tone}>
                <Bot size={22} />
              </GlyphTile>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-[24px] leading-tight font-semibold tracking-[-0.025em] text-[var(--polaris-ink)] sm:text-[28px]">
                    {model.name}
                  </h1>
                  <AiCheckBadges checkType={effectiveCheckType(model)} stream={isStream} />
                </div>
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--polaris-ink-3)]">
                  <span className={clsx('inline-flex items-center gap-1.5 font-medium', tone === 'idle' ? 'text-[var(--polaris-ink-3)]' : TONE_TEXT[tone])}>
                    <span
                      aria-hidden="true"
                      className={clsx(
                        'h-2 w-2 rounded-full',
                        tone === 'up' ? 'bg-success' : tone === 'down' ? 'bg-danger' : tone === 'warn' ? 'bg-warning' : 'bg-default-300',
                      )}
                    />
                    {t(aiLiveLabelKey(live, Boolean(resource.error)))}
                  </span>
                  <span aria-hidden="true" className="text-[var(--polaris-ink-4)]">·</span>
                  <span className="truncate text-[var(--polaris-ink-2)]">{model.channel.name}</span>
                  {live.checkedAt ? (
                    <>
                      <span aria-hidden="true" className="text-[var(--polaris-ink-4)]">·</span>
                      <span className="polaris-num text-[var(--polaris-ink-4)]">{ago(live.checkedAt)}</span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              className="inline-flex h-8 w-max shrink-0 items-center gap-1.5 rounded-lg border border-[var(--polaris-line)] bg-[var(--polaris-card)] px-3 text-[12.5px] font-medium text-[var(--polaris-ink-2)] transition-colors hover:border-[var(--polaris-line-strong)] hover:text-[var(--polaris-ink)] disabled:opacity-60 sm:ml-auto"
            >
              <RotateCw size={13} className={clsx(refreshing && 'animate-spin')} aria-hidden="true" />
              {t('retry')}
            </button>
          </header>

          {resource.error ? (
            <p role="status" className="mt-4 flex items-center gap-2 text-[13px] text-warning-700">
              <CloudOff size={15} aria-hidden="true" />
              {t('staleData')}
            </p>
          ) : null}

          <dl
            className={clsx(
              'polaris-card mt-5 grid grid-cols-2 overflow-hidden',
              kpis.length === 3 ? 'sm:grid-cols-3' : kpis.length === 4 ? 'sm:grid-cols-4' : 'sm:grid-cols-5',
            )}
          >
            {kpis.map((item, idx) => (
              <div
                key={item.label}
                className={clsx(
                  'min-w-0 px-4 py-3.5',
                  idx > 0 && 'border-l border-[var(--polaris-line-soft)]',
                  idx >= 2 && 'border-t border-[var(--polaris-line-soft)] sm:border-t-0',
                )}
              >
                <dt className="truncate text-[12px] text-[var(--polaris-ink-3)]">{item.label}</dt>
                <dd className={clsx('polaris-num mt-1 truncate text-[17px] leading-snug font-semibold tracking-[-0.02em]', item.ink ?? 'text-[var(--polaris-ink)]')}>
                  {item.value}
                </dd>
                {item.sub ? (
                  <p className="polaris-num mt-0.5 truncate text-[11px] text-[var(--polaris-ink-4)]">{item.sub}</p>
                ) : null}
              </div>
            ))}
          </dl>
        </LayoutBlockWrapper>
      );
    }

    if (block.type === 'ai_latency_charts') {
      if ((!model.recent || model.recent.length === 0) && !preview.isPreview) return null;
      return (
        <LayoutBlockWrapper
          key={block.id}
          block={block}
          label={blockLabel(block)}
          isPreview={preview.isPreview}
          selectedBlockId={preview.selectedBlockId}
          hoveredBlockId={preview.hoveredBlockId}
          onSelectBlock={preview.selectBlock}
        >
          <section className="polaris-card p-4 sm:p-5">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-[13.5px] font-semibold text-[var(--polaris-ink)]">{t('recentTitle')}</h2>
              <span className="polaris-num text-[12px] text-[var(--polaris-ink-4)]">
                {t('railLabel', { count: model.recent?.length ?? 0 })}
              </span>
            </div>
            {model.recent && model.recent.length > 0 ? (
              <AiRail checks={model.recent} max={60} height="h-7" />
            ) : (
              <p className="text-[12px] text-[var(--polaris-ink-4)]">{p('layoutPreviewOptionalBlock')}</p>
            )}
          </section>
        </LayoutBlockWrapper>
      );
    }

    if (block.type === 'ai_specialized_checks') {
      const checkType = effectiveCheckType(model);
      if (checkType === 'chat' && !isStream && !preview.isPreview) return null;
      return (
        <LayoutBlockWrapper
          key={block.id}
          block={block}
          label={blockLabel(block)}
          isPreview={preview.isPreview}
          selectedBlockId={preview.selectedBlockId}
          hoveredBlockId={preview.hoveredBlockId}
          onSelectBlock={preview.selectBlock}
        >
          <section className="polaris-card flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
            <div>
              <h2 className="text-[13.5px] font-semibold text-[var(--polaris-ink)]">{p('layoutBlockAiSpecializedChecks')}</h2>
              <p className="mt-0.5 text-[12px] text-[var(--polaris-ink-3)]">{model.channel.name}</p>
            </div>
            <AiCheckBadges checkType={checkType} stream={isStream} />
          </section>
        </LayoutBlockWrapper>
      );
    }

    if (block.type === 'ai_check_history') {
      return (
        <LayoutBlockWrapper
          key={block.id}
          block={block}
          label={blockLabel(block)}
          isPreview={preview.isPreview}
          selectedBlockId={preview.selectedBlockId}
          hoveredBlockId={preview.hoveredBlockId}
          onSelectBlock={preview.selectBlock}
        >
          <section className="polaris-card p-4 sm:p-6">
            <AiHistory
              recent={model.recent}
              url={(days) => publicApiUrl(`/api/public/ai/models/${encodeURIComponent(model.id)}/history?days=${days}`, pageId)}
            />
          </section>
        </LayoutBlockWrapper>
      );
    }

    return null;
  };

  return (
    <div className="pt-8 pb-6">
      {backButton}
      <div className="flex flex-col gap-5">
        {blocks.map(renderBlock)}
      </div>
    </div>
  );
}
