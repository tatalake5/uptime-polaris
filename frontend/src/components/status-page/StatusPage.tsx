import { ApiError } from '@/api/errors';
import { aiStatusKey } from '@/components/ai/status';
import { usePageConfig } from '@/components/context/PageConfigContext';
import { usePresentationView } from '@/components/context/PresentationViewContext';
import { GroupSection, GroupSkeleton, type PageGroup } from '@/components/status-page/GroupSection';
import { filterMonitorByStatus } from '@/components/status-page/monitor-filters';
import { useMonitorFilters } from '@/components/status-page/MonitorFilterContext';
import { PublicActiveIncidents, PublicResolvedIncidents } from '@/components/status-page/PublicIncidents';
import { StatusHero } from '@/components/status-page/StatusHero';
import { Toolbar, type ViewMode } from '@/components/status-page/Toolbar';
import { useRefreshTimer } from '@/components/status-page/useRefreshTimer';
import { revalidateData, SWR_KEYS, useConfig, useMonitorData, usePublicAiModels, usePublicIncidents } from '@/components/status-page/useStatusPageData';
import { calculateMonitorStatusCounts, selectSystemStatus } from '@/lib/monitor-status';
import { CONTENT_TRANSITION, MOTION_EASE } from '@/lib/motion';
import type { Monitor } from '@/types/monitor';
import { AnimatePresence, motion } from 'framer-motion';
import { CloudOff, SearchX } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { filterSubscriptions, PublicSubscriptions, subscriptionBucket, usePublicSubscriptions } from '../subscriptions/PublicSubscriptions';
import { AiModels, filterAiModels } from './AiModels';

const VIEW_KEY = 'uptime-polaris.status.view';

export interface StatusPageLayoutBlock {
  id: string;
  type: string;
  visible: boolean;
  collapsed?: boolean;
  props?: Record<string, unknown>;
}

export interface StatusPageLayoutAdapter {
  blocks: StatusPageLayoutBlock[];
  isPreview: boolean;
  isCustomBlock: (type: string) => boolean;
  renderCustomBlock: (block: StatusPageLayoutBlock) => ReactNode;
  wrapBlock: (
    block: StatusPageLayoutBlock,
    label: string,
    children: ReactNode,
    options?: { collapsible?: boolean; className?: string },
  ) => ReactNode;
}

const DEFAULT_MONITOR_BLOCKS: StatusPageLayoutBlock[] = [
  { id: 'status_banner', type: 'status_banner', visible: true },
  { id: 'maintenance_banner', type: 'maintenance_banner', visible: true },
  { id: 'incidents_timeline', type: 'incidents_timeline', visible: true },
  { id: 'filter_toolbar', type: 'filter_toolbar', visible: true },
  { id: 'monitor_collection', type: 'monitor_collection', visible: true },
  { id: 'ai_overview', type: 'ai_overview', visible: true },
];

const DEFAULT_AI_BLOCKS: StatusPageLayoutBlock[] = [
  { id: 'ai_summary', type: 'ai_summary', visible: true },
  { id: 'filter_toolbar', type: 'filter_toolbar', visible: true },
  { id: 'ai_channel_collection', type: 'ai_channel_collection', visible: true },
];

/**
 * The public status page (and standalone AI status page when aiOnly=true).
 * Dynamically orders and wraps sections when `layout` is supplied by StatusPageRoute.
 */
export function StatusPage({ aiOnly = false, layout }: { aiOnly?: boolean; layout?: StatusPageLayoutAdapter }) {
  const t = useTranslations();
  const { config: globalConfig, isError: configError, revalidate: refreshConfig } = useConfig();
  const presentation = usePresentationView();
  const aiEnabled = presentation?.aiEnabled === true && (aiOnly || presentation.aiOnMonitorPage);
  const { monitorGroups, monitoringData, isLoading, isError, receivedAt } = useMonitorData(undefined, !aiOnly);
  const publicIncidents = usePublicIncidents(!aiOnly);
  const ai = usePublicAiModels(aiEnabled);
  const websiteSubscriptions = usePublicSubscriptions('website', !aiOnly);
  const modelSubscriptions = usePublicSubscriptions('model', aiEnabled);
  const aiHidden = ai.error instanceof ApiError && [401, 403, 404].includes(ai.error.status);
  const aiModels = !aiEnabled || aiHidden ? [] : ai.data?.models ?? [];
  const { searchTerm, isFiltering, clearSearch, filterStatus, searchInGroup } = useMonitorFilters();
  const { pageId } = usePageConfig();
  const viewKey = aiOnly ? 'uptime-polaris.ai.view' : VIEW_KEY;

  const [view, setView] = useState<ViewMode>(() => {
    try {
      const saved = window.localStorage.getItem(viewKey);
      return saved === 'grid' || !saved && presentation?.layout === 'cards' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const changeView = (next: ViewMode) => {
    setView(next);
    try {
      window.localStorage.setItem(viewKey, next);
    } catch {
      // Private browsing: the choice lasts for this visit only.
    }
  };

  const [refreshError, setRefreshError] = useState(false);
  const refresh = useCallback(async () => {
    try {
      await Promise.all([aiOnly ? refreshConfig() : revalidateData(pageId, undefined, refreshConfig), ...(aiEnabled ? [revalidateData(pageId, SWR_KEYS.AI(pageId))] : [])]);
      await Promise.all([!aiOnly ? websiteSubscriptions.mutate() : undefined, !aiOnly ? publicIncidents.mutate() : undefined, aiEnabled ? modelSubscriptions.mutate() : undefined]);
      setRefreshError(false);
    } catch (error) {
      setRefreshError(true);
      throw error;
    }
  }, [pageId, refreshConfig, aiOnly, aiEnabled, websiteSubscriptions.mutate, publicIncidents.mutate, modelSubscriptions.mutate]);
  const timer = useRefreshTimer(refresh, 60_000, receivedAt);

  const counts = useMemo(() => {
    const result = calculateMonitorStatusCounts(monitorGroups, monitoringData.heartbeatList ?? {});
    for (const model of aiModels) {
      const state = ai.error ? 'unknown' : aiStatusKey(model.live);
      result.total++; result[state]++; if (state !== 'up') result.abnormal++;
    }
    for (const item of [...websiteSubscriptions.items, ...modelSubscriptions.items]) {
      const state = (item.category === 'website' ? websiteSubscriptions.error : modelSubscriptions.error) ? 'unknown' : subscriptionBucket(item);
      result.total++; result[state]++; if (state !== 'up') result.abnormal++;
    }
    return result;
  }, [monitorGroups, monitoringData.heartbeatList, aiModels, ai.error, websiteSubscriptions.items, modelSubscriptions.items, websiteSubscriptions.error, modelSubscriptions.error]);
  const systemStatus = selectSystemStatus(counts);
  const status = systemStatus === 'normal' && (ai.error || isError || websiteSubscriptions.error || modelSubscriptions.error) ? 'warning' : systemStatus;

  const uptime24h = useMemo(() => {
    const values = monitorGroups
      .flatMap((group) => group.monitorList)
      .filter((monitor) => monitor.sourceAvailable !== false)
      .map((monitor) => monitoringData.uptimeList[`${monitor.id}_24`])
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  }, [monitorGroups, monitoringData.uptimeList]);

  const groups = useMemo<PageGroup[]>(() => {
    if (!isFiltering) return monitorGroups.filter((group) => group.monitorList.length > 0);
    const term = searchTerm.toLowerCase();
    const passes = (monitor: Monitor) => filterMonitorByStatus(monitor, filterStatus, monitoringData.heartbeatList);

    return monitorGroups
      .map((group): PageGroup | null => {
        if (searchInGroup && term && group.name?.toLowerCase().includes(term)) {
          return { ...group, monitorList: group.monitorList.filter(passes), isGroupMatched: true };
        }
        const list = group.monitorList.filter((monitor) => {
          if (!passes(monitor)) return false;
          if (!term) return true;
          return (
            monitor.name.toLowerCase().includes(term) ||
            monitor.url?.toLowerCase().includes(term) ||
            monitor.tags?.some((tag) => tag.name.toLowerCase().includes(term))
          );
        });
        return list.length ? { ...group, monitorList: list, isGroupMatched: false } : null;
      })
      .filter((group): group is PageGroup => group !== null && group.monitorList.length > 0);
  }, [filterStatus, isFiltering, monitorGroups, monitoringData.heartbeatList, searchInGroup, searchTerm]);

  const shownAi = filterAiModels(aiModels, searchTerm, filterStatus, Boolean(ai.error), aiOnly || searchInGroup);
  const shownWebsites = filterSubscriptions(websiteSubscriptions.items, searchTerm, filterStatus);
  const shownModels = filterSubscriptions(modelSubscriptions.items, searchTerm, filterStatus);
  const matched = groups.reduce((sum, group) => sum + group.monitorList.length, 0) + shownAi.length + shownWebsites.length + shownModels.length;

  const blocks = layout?.blocks ?? (aiOnly ? DEFAULT_AI_BLOCKS : DEFAULT_MONITOR_BLOCKS);
  const isPreview = layout?.isPreview ?? false;

  const blockLabel = (block: StatusPageLayoutBlock) => {
    if (typeof block.props?.title === 'string' && block.props.title.trim()) return block.props.title.trim();
    if (typeof block.props?.label === 'string' && block.props.label.trim()) return block.props.label.trim();
    switch (block.type) {
      case 'status_banner': return t('presentation.layoutBlockStatusBanner');
      case 'maintenance_banner': return t('presentation.layoutBlockMaintenanceBanner');
      case 'incidents_timeline': return t('presentation.layoutBlockIncidentsTimeline');
      case 'filter_toolbar': return t('presentation.layoutBlockFilterToolbar');
      case 'monitor_collection': return t('presentation.layoutBlockMonitorCollection');
      case 'ai_overview': return t('presentation.layoutBlockAiOverview');
      case 'ai_summary': return t('presentation.layoutBlockAiSummary');
      case 'ai_channel_collection': return t('presentation.layoutBlockAiChannels');
      case 'custom_notice': return t('presentation.layoutBlockNotice');
      case 'custom_markdown': return t('presentation.layoutBlockMarkdown');
      case 'custom_html': return t('presentation.layoutBlockHtml');
      case 'divider': return t('presentation.layoutBlockDivider');
      default: return block.type;
    }
  };

  const wrap = (
    block: StatusPageLayoutBlock,
    children: ReactNode,
    options?: { collapsible?: boolean; className?: string },
  ) => (layout ? layout.wrapBlock(block, blockLabel(block), children, options) : <div key={block.id}>{children}</div>);

  const renderBlock = (block: StatusPageLayoutBlock) => {
    if (!block.visible) return null;

    if (layout && layout.isCustomBlock(block.type)) {
      return wrap(block, layout.renderCustomBlock(block), { className: 'my-3' });
    }

    if (block.type === 'status_banner' || block.type === 'ai_summary') {
      return wrap(
        block,
        <>
          {globalConfig?.config.description && <p className="pt-4 text-small text-[var(--polaris-ink-3)]">{globalConfig.config.description}</p>}
          <StatusHero
            aiOnly={aiOnly}
            counts={counts}
            status={status}
            loading={isLoading || ai.isLoading}
            timer={timer}
            uptime24h={presentation?.showAvailability === false || aiModels.length > 0 || websiteSubscriptions.items.length > 0 || modelSubscriptions.items.length > 0 ? null : uptime24h}
          />
        </>,
      );
    }

    if (block.type === 'maintenance_banner') {
      if (!isPreview) return null;
      return wrap(
        block,
        <div className="mb-3 rounded-xl border border-dashed border-warning/40 bg-warning/[0.06] px-4 py-2.5 text-[12px] text-[var(--polaris-ink-3)]">
          {t('presentation.layoutPreviewMaintenanceSlot')}
        </div>,
      );
    }

    if (block.type === 'incidents_timeline') {
      const incidents = publicIncidents.data?.incidents ?? [];
      if (!incidents.length && !isPreview) return null;
      return wrap(
        block,
        incidents.length ? (
          <>
            <PublicActiveIncidents incidents={incidents} />
            <PublicResolvedIncidents incidents={incidents} />
          </>
        ) : (
          <div className="mb-4 rounded-xl border border-dashed border-[var(--polaris-line)] bg-[var(--polaris-well)] px-4 py-3 text-[12px] text-[var(--polaris-ink-4)]">
            {t('presentation.layoutPreviewOptionalBlock')}
          </div>
        ),
      );
    }

    if (block.type === 'filter_toolbar') {
      return wrap(
        block,
        <>
          {(isError || configError || refreshError) && receivedAt !== null ? (
            <p role="status" className="mb-5 flex items-center gap-2 text-[13px] text-[var(--polaris-ink-2)]">
              <CloudOff size={16} aria-hidden="true" />
              {t('timer.staleData')}
            </p>
          ) : null}
          <Toolbar aiOnly={aiOnly} counts={counts} view={view} onView={changeView} matched={matched} />
        </>,
        { collapsible: false },
      );
    }

    if (block.type === 'monitor_collection') {
      return wrap(
        block,
        <>
          {isLoading ? (
            <GroupSkeleton />
          ) : isError && !monitorGroups.some((group) => group.monitorList.length > 0) ? (
            <div className="polaris-card flex flex-col items-center px-6 py-14 text-center">
              <CloudOff size={22} className="text-[var(--polaris-ink-4)]" aria-hidden="true" />
              <p className="mt-3 text-[14px] font-semibold">{t('error.requestData')}</p>
              <button
                type="button"
                onClick={timer.refresh}
                className="mt-4 h-8 rounded-lg border border-[var(--polaris-line-strong)] bg-[var(--polaris-card)] px-3 text-[12.5px] font-medium text-[var(--polaris-ink-2)] transition-colors hover:text-[var(--polaris-ink)]"
              >
                {t('timer.refreshNow')}
              </button>
            </div>
          ) : groups.length === 0 && shownAi.length === 0 && !shownWebsites.length && !shownModels.length && !ai.isLoading && !websiteSubscriptions.isLoading && !modelSubscriptions.isLoading ? (
            <div className="polaris-card flex flex-col items-center px-6 py-14 text-center">
              <SearchX size={22} className="text-[var(--polaris-ink-4)]" aria-hidden="true" />
              <p className="mt-3 text-[14px] font-semibold">
                {isFiltering ? t('node.noMatchingResults') : t('common.list.empty')}
              </p>
              {isFiltering ? (
                <button
                  type="button"
                  onClick={clearSearch}
                  className="mt-4 h-8 rounded-lg border border-[var(--polaris-line-strong)] bg-[var(--polaris-card)] px-3 text-[12.5px] font-medium text-[var(--polaris-ink-2)] transition-colors hover:text-[var(--polaris-ink)]"
                >
                  {t('node.clearFilter')}
                </button>
              ) : null}
            </div>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0, transition: CONTENT_TRANSITION }}
                exit={{ opacity: 0, y: -4, transition: { duration: 0.12, ease: MOTION_EASE } }}
              >
                {groups.map((group, index) => (
                  <GroupSection key={group.id} group={group} data={monitoringData} view={view} index={index} />
                ))}
              </motion.div>
            </AnimatePresence>
          )}
          {!websiteSubscriptions.hidden ? (
            <PublicSubscriptions category="website" items={shownWebsites} view={view} error={Boolean(websiteSubscriptions.error)} loading={websiteSubscriptions.isLoading} retry={() => void websiteSubscriptions.mutate()} />
          ) : null}
        </>,
        { collapsible: false },
      );
    }

    if (block.type === 'ai_overview' || block.type === 'ai_channel_collection') {
      const hasAi = aiEnabled && !aiHidden;
      const showEmptyAi = aiOnly && shownAi.length === 0 && !shownModels.length && !ai.isLoading && !modelSubscriptions.isLoading;
      if (!hasAi && !isPreview) return null;
      return wrap(
        block,
        showEmptyAi ? (
          <div className="polaris-card flex flex-col items-center px-6 py-14 text-center">
            <SearchX size={22} className="text-[var(--polaris-ink-4)]" aria-hidden="true" />
            <p className="mt-3 text-[14px] font-semibold">
              {isFiltering ? t('node.noMatchingResults') : t('ai.empty')}
            </p>
            {isFiltering ? (
              <button
                type="button"
                onClick={clearSearch}
                className="mt-4 h-8 rounded-lg border border-[var(--polaris-line-strong)] bg-[var(--polaris-card)] px-3 text-[12.5px] font-medium text-[var(--polaris-ink-2)] transition-colors hover:text-[var(--polaris-ink)]"
              >
                {t('node.clearFilter')}
              </button>
            ) : null}
          </div>
        ) : hasAi ? (
          <>
            <AiModels models={shownAi} view={view} filtering={isFiltering} error={Boolean(ai.error)} loading={ai.isLoading} retry={() => { void ai.mutate().catch(() => undefined); }} />
            {!modelSubscriptions.hidden ? (
              <PublicSubscriptions category="model" items={shownModels} view={view} error={Boolean(modelSubscriptions.error)} loading={modelSubscriptions.isLoading} retry={() => void modelSubscriptions.mutate()} />
            ) : null}
          </>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--polaris-line)] bg-[var(--polaris-well)] px-4 py-3 text-[12px] text-[var(--polaris-ink-4)]">
            {t('presentation.layoutPreviewOptionalBlock')}
          </div>
        ),
        { collapsible: !aiOnly },
      );
    }

    return null;
  };

  return (
    <div className="pb-6">
      {blocks.map(renderBlock)}
    </div>
  );
}
