import { asGpuStats, type AgentGpu } from '../../../../shared/agent-hardware';

/** One GPU's contribution to the tooltip: name, then whatever readings arrived. / 提示框中单块 GPU 的一行：名称，后随已上报的读数。 */
export interface GpuSummaryLine {
  index: number;
  name: string;
  util_pct: number | null;
  mem_used_bytes: number | null;
  mem_total_bytes: number | null;
  temp_c: number | null;
}

/** Fleet-row GPU summary: what the compact badge shows, plus per-GPU lines for the tooltip. / 清单行 GPU 摘要：紧凑徽章所用数值，以及提示框的逐卡明细。 */
export interface GpuSummary {
  count: number;
  /** Peak utilization across GPUs; null when no GPU reported it. / 各卡利用率峰值；所有卡都未上报时为 null。 */
  util_pct: number | null;
  /** Sums over GPUs that reported each side; null when none did. / 对上报了对应读数的卡求和；全部未上报时为 null。 */
  mem_used_bytes: number | null;
  mem_total_bytes: number | null;
  /** Peak temperature across GPUs; null when no GPU reported it. / 各卡温度峰值；全部未上报时为 null。 */
  temp_c: number | null;
  lines: GpuSummaryLine[];
}

/** Same thresholds and tones as the hardware cards' temperature reading. / 与硬件卡片的温度读数使用相同的阈值和色调。 */
export function gpuTemperatureTone(tempC: number | null): 'danger' | 'warning' | 'normal' {
  if (tempC === null) return 'normal';
  if (tempC >= 95) return 'danger';
  if (tempC >= 85) return 'warning';
  return 'normal';
}

function peak(values: Array<number | null | undefined>): number | null {
  const present = values.filter((value): value is number => typeof value === 'number');
  return present.length ? Math.max(...present) : null;
}

function sum(values: Array<number | null | undefined>): number | null {
  const present = values.filter((value): value is number => typeof value === 'number');
  return present.length ? present.reduce((total, value) => total + value, 0) : null;
}

/**
 * Parse the fleet row's gpus_json with the shared validator and reduce it to a summary.
 *
 * Returns null for a missing, empty, malformed or contract-invalid payload, so a
 * host without GPUs renders nothing rather than an empty badge.
 * 用共享校验器解析清单行的 gpus_json 并归并为摘要。缺失、为空、格式错误或不符合
 * 契约时返回 null，没有 GPU 的主机不渲染任何内容。
 */
export function gpuSummary(gpusJson: string | null | undefined): GpuSummary | null {
  if (!gpusJson) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(gpusJson);
  } catch {
    return null;
  }
  const gpus: AgentGpu[] | null | undefined = asGpuStats(parsed);
  if (!gpus?.length) return null;
  return {
    count: gpus.length,
    util_pct: peak(gpus.map(gpu => gpu.util_pct)),
    mem_used_bytes: sum(gpus.map(gpu => gpu.mem_used_bytes)),
    mem_total_bytes: sum(gpus.map(gpu => gpu.mem_total_bytes)),
    temp_c: peak(gpus.map(gpu => gpu.temp_c)),
    lines: gpus.map(gpu => ({
      index: gpu.index,
      name: gpu.name,
      util_pct: gpu.util_pct ?? null,
      mem_used_bytes: gpu.mem_used_bytes ?? null,
      mem_total_bytes: gpu.mem_total_bytes ?? null,
      temp_c: gpu.temp_c ?? null,
    })),
  };
}
