import type { AiCheckType, AiPerformance } from '../../../../shared/ai-check';

export function effectiveCheckType(source: { checkType?: AiCheckType; request?: { checkType?: AiCheckType } }): AiCheckType {
  return source.checkType ?? source.request?.checkType ?? 'chat';
}

export function effectiveStream(source: { stream?: boolean; checkType?: AiCheckType; request?: { stream?: boolean; checkType?: AiCheckType } }): boolean {
  return effectiveCheckType(source) !== 'embeddings' && Boolean(source.stream ?? source.request?.stream);
}

export function formatTtftMs(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  return String(Math.round(value));
}

export function formatTpsValue(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  return value >= 100 ? String(Math.round(value)) : Number(value.toFixed(1)).toString();
}

export function averagePerformance(points: Array<AiPerformance & { outcome: string }>) {
  const successful = points.filter((point) => point.outcome === 'ok');
  const ttfts = successful.flatMap((point) => (point.ttftMs != null && Number.isFinite(point.ttftMs) ? [point.ttftMs] : []));
  const tpsList = successful.flatMap((point) => (point.tps != null && Number.isFinite(point.tps) ? [point.tps] : []));
  return {
    avgTtftMs: ttfts.length ? ttfts.reduce((sum, v) => sum + v, 0) / ttfts.length : null,
    avgTps: tpsList.length ? tpsList.reduce((sum, v) => sum + v, 0) / tpsList.length : null,
  };
}
