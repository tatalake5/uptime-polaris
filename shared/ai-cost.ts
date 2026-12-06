import type { AiRequestOptions } from './ai-request';
import type { AiPerformance } from './ai-check';

export interface AiPricing { inputPricePerMillion?: number | null; outputPricePerMillion?: number | null }
export interface AiCostEstimate {
  monthlyCostUsd: number | null;
  periodDays: 30;
  checksPerMonth: number;
  inputTokensPerCheck: number;
  outputTokensPerCheck: number;
  inputSampleCount: number;
  outputSampleCount: number;
  basis: 'measured' | 'mixed' | 'estimated';
}
export function validAiPrice(value: unknown): boolean {
  return value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1_000_000;
}
export function estimateAiMonthlyCost(model: AiPricing & { enabled: boolean; intervalSec: number; request: AiRequestOptions }, recent: (AiPerformance & { outcome: string })[]): AiCostEstimate {
  const successful = recent.filter(point => point.outcome === 'ok');
  const inputs = successful.flatMap(point => point.inputTokens == null ? [] : [point.inputTokens]);
  const outputs = successful.flatMap(point => point.outputTokens == null ? [] : [point.outputTokens]);
  const inputTokens = inputs.length ? inputs.reduce((sum, value) => sum + value, 0) / inputs.length : Math.max(1, Math.ceil([...model.request.prompt].length / 4));
  const outputTokens = model.request.checkType === 'embeddings' ? 0 : outputs.length ? outputs.reduce((sum, value) => sum + value, 0) / outputs.length : model.request.maxOutputTokens;
  const checks = model.enabled ? 30 * 86400 / model.intervalSec : 0;
  const priced = model.inputPricePerMillion != null && (outputTokens === 0 || model.outputPricePerMillion != null);
  return { monthlyCostUsd: priced ? checks * (inputTokens * model.inputPricePerMillion! + outputTokens * (model.outputPricePerMillion ?? 0)) / 1_000_000 : null,
    periodDays: 30, checksPerMonth: checks, inputTokensPerCheck: inputTokens, outputTokensPerCheck: outputTokens,
    inputSampleCount: inputs.length, outputSampleCount: outputs.length, basis: inputs.length && (outputs.length || model.request.checkType === 'embeddings') ? 'measured' : inputs.length || outputs.length ? 'mixed' : 'estimated' };
}
