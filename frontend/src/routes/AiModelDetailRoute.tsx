import { ApiError } from '@/api/errors';
import { PageConfigProvider } from '@/components/context/PageConfigContext';
import { PresentationViewContext } from '@/components/context/PresentationViewContext';
import { StatusPageShell } from '@/components/status-page/StatusPageShell';
import { toPageConfig } from '@/config/api';
import { usePublicConfig } from '@/config/usePublicConfig';
import { lazy, Suspense } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { RouteError, RouteLoading } from './RouteStates';

const AiModelDetailContent = lazy(() =>
  import('@/components/ai/AiModelDetailContent').then((module) => ({ default: module.AiModelDetailContent })),
);

export function AiModelDetailRoute() {
  const { id: modelId } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const { data, error, mutate, key } = usePublicConfig(searchParams.get('pageId') ?? undefined);
  if (!data) {
    return error instanceof ApiError && error.status === 404
      ? <RouteError code="notFound" />
      : error
        ? <RouteError code="render" error={error} onRetry={() => { void mutate(); }} />
        : <RouteLoading />;
  }
  if (!data.presentation.configured || !data.presentation.enabled) {
    return <RouteError code="notFound" />;
  }
  const config = toPageConfig(data);

  return (
    <PageConfigProvider key={key} initialConfig={config} configKey={key}>
      <PresentationViewContext.Provider value={data.presentation}>
        <StatusPageShell>
          <Suspense fallback={<RouteLoading />}>
            <AiModelDetailContent modelId={modelId ?? ''} />
          </Suspense>
        </StatusPageShell>
      </PresentationViewContext.Provider>
    </PageConfigProvider>
  );
}
