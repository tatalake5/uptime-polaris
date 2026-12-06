import { ApiError } from '@/api/errors';
import { PageConfigProvider } from '@/components/context/PageConfigContext';
import { PresentationViewContext } from '@/components/context/PresentationViewContext';
import { CustomLayoutBlock } from '@/components/layout/CustomLayoutBlocks';
import { LayoutBlockWrapper } from '@/components/layout/LayoutBlockWrapper';
import { MonitorDataPreload } from '@/components/status-page/MonitorDataPreload';
import { StatusPage, type StatusPageLayoutAdapter } from '@/components/status-page/StatusPage';
import { StatusPageShell } from '@/components/status-page/StatusPageShell';
import { toPageConfig } from '@/config/api';
import { usePreviewInteraction } from '@/config/preview-draft';
import { usePublicConfig } from '@/config/usePublicConfig';
import { isCustomBlockType, normalizePageLayout } from '@/lib/page-layout';
import { useMemo } from 'react';
import { useParams } from 'react-router';
import { RouteError, RouteLoading } from './RouteStates';

export function StatusPageRoute() {
  const { pageId } = useParams<{ pageId?: string }>();
  const { data, error, mutate, key } = usePublicConfig(pageId);
  const aiOnly = data?.presentation.kind === 'ai';
  const target = aiOnly ? 'ai' : 'monitor';
  const preview = usePreviewInteraction(target);

  const layoutAdapter = useMemo<StatusPageLayoutAdapter>(() => {
    const normalized = normalizePageLayout(target, preview.draft?.pageLayout ?? data?.presentation.pageLayout);
    return {
      blocks: normalized.list?.blocks ?? [],
      isPreview: preview.isPreview,
      isCustomBlock: isCustomBlockType,
      renderCustomBlock: (block) => <CustomLayoutBlock block={block} isPreview={preview.isPreview} />,
      wrapBlock: (block, label, children, options) => (
        <LayoutBlockWrapper
          key={block.id}
          block={block}
          label={label}
          collapsible={options?.collapsible}
          className={options?.className}
          isPreview={preview.isPreview}
          selectedBlockId={preview.selectedBlockId}
          hoveredBlockId={preview.hoveredBlockId}
          onSelectBlock={preview.selectBlock}
        >
          {children}
        </LayoutBlockWrapper>
      ),
    };
  }, [target, preview.draft?.pageLayout, data?.presentation.pageLayout, preview.isPreview, preview.selectedBlockId, preview.hoveredBlockId, preview.selectBlock]);

  if (!data) return error instanceof ApiError && error.status === 404 ? <RouteError code="notFound" /> : error ? <RouteError code="render" error={error} onRetry={() => { void mutate(); }} /> : <RouteLoading />;
  if (!data.presentation.configured || !data.presentation.enabled) return <RouteError code="notFound" />;
  const config = toPageConfig(data);

  return (
    <PageConfigProvider key={key} initialConfig={config} configKey={key}>
      <PresentationViewContext.Provider value={data.presentation}>
        <StatusPageShell>
          {data.presentation.kind !== 'ai' ? <MonitorDataPreload pageId={config.pageId} /> : null}
          <StatusPage key={data.presentation.kind} aiOnly={aiOnly} layout={layoutAdapter} />
        </StatusPageShell>
      </PresentationViewContext.Provider>
    </PageConfigProvider>
  );
}
