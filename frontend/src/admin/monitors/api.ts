import { requestJson as request } from '../../api/client';
import type { PushCredentials } from '../../../../shared/push-monitor';
import type { CheckResult, Monitor, MonitorCheckResult, MonitorDetailResponse, MonitorInput, ProbeAgentSource } from './types';

export const monitorsApi = {
  createPushCredentials: () => request<PushCredentials>('/api/monitors/push-credentials', { method: 'POST' }),
  probeSources: () => request<{ agents: ProbeAgentSource[] }>('/api/agents/probe-sources'),
  listMonitors: () => request<{ monitors: Monitor[] }>('/api/monitors'),
  getMonitor: (id: string) => request<MonitorDetailResponse>(`/api/monitors/${encodeURIComponent(id)}`),
  setVisibility: (ids: string[], isPublic: boolean) => request<{ ok: true; updated: number; is_public: boolean }>('/api/monitors/visibility', {
    method: 'POST', body: JSON.stringify({ ids, is_public: isPublic }),
  }),
  createMonitor: (input: MonitorInput) =>
    request<{ id: string; push_token?: string }>('/api/monitors', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateMonitor: (id: string, input: Partial<MonitorInput>) =>
    request<{ ok: true; push_token?: string }>(`/api/monitors/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteMonitor: (id: string) =>
    request<{ ok: true }>(`/api/monitors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  /** Check and persist a saved Worker monitor; unavailable, paused or unsupported monitors return an error. / 检查并保存 Worker 监控项的结果；不可用、暂停或不支持时返回错误。 */
  checkMonitor: (id: string) =>
    request<MonitorCheckResult>(`/api/monitors/${encodeURIComponent(id)}/check`, {
      method: 'POST',
    }),
  /** Run a check against arbitrary params without saving a monitor. / 使用给定参数运行检查，不保存监控项。 */
  testMonitor: (input: MonitorInput, signal?: AbortSignal) =>
    request<CheckResult>('/api/monitors/check', {
      method: 'POST',
      body: JSON.stringify(input),
      signal,
    }),
};
