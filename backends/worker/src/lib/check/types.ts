import type { ProbeResultDetails } from '../../../../../shared/probe-results';
import type { Status } from '../../types';

export interface CheckResult extends ProbeResultDetails {
  /** CT 查询时间；0 表示尚未执行，缓存保留原时间。 / CT lookup time; 0 means unstarted, and cache hits keep the original time. */
  observedAt?: number;
  /** 上游明确报告吊销时保持警告。 / Preserve warnings when the source explicitly reports revocation. */
  revoked?: boolean;
  status: Status;
  latencyMs: number;
  statusCode: number;
  message: string;
}
