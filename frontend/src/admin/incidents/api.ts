import { requestJson } from '@/api/client';
import type { Incident, IncidentImpact, IncidentStatus } from '../../../../shared/status-operations';

export interface IncidentCreatePayload {
  title: string;
  message: string;
  status?: IncidentStatus;
  impact?: IncidentImpact;
  is_public?: boolean;
  monitor_ids?: string[];
}

export interface IncidentPatchPayload {
  title?: string;
  impact?: IncidentImpact;
  is_public?: boolean;
  monitor_ids?: string[];
}

export interface IncidentUpdatePayload {
  status: IncidentStatus;
  message: string;
}

export const incidentsApi = {
  list: (filters?: { status?: IncidentStatus; is_public?: boolean }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.is_public !== undefined) params.set('is_public', String(filters.is_public));
    const query = params.toString();
    return requestJson<{ incidents: Incident[] }>(`/api/admin/incidents${query ? `?${query}` : ''}`);
  },
  get: (id: string) => requestJson<{ incident: Incident }>(`/api/admin/incidents/${encodeURIComponent(id)}`),
  create: (payload: IncidentCreatePayload) =>
    requestJson<{ incident: Incident }>('/api/admin/incidents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  patch: (id: string, payload: IncidentPatchPayload) =>
    requestJson<{ incident: Incident }>(`/api/admin/incidents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  addUpdate: (id: string, payload: IncidentUpdatePayload) =>
    requestJson<{ incident: Incident }>(`/api/admin/incidents/${encodeURIComponent(id)}/updates`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  remove: (id: string) =>
    requestJson<{ ok: true }>(`/api/admin/incidents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
