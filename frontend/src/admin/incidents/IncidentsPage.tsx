import { useApiErrorMessage } from '@/api/useApiErrorMessage';
import { Segmented } from '@/components/ui/Segmented';
import { useTimeAgo } from '@/hooks/useTimeAgo';
import { useLocale } from '@/i18n/IntlProvider';
import { Button, Skeleton } from '@heroui/react';
import { Clock, MessageSquareText, Monitor, Pencil, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import useSWR from 'swr';
import { useTranslations } from 'use-intl';
import type { Incident } from '../../../../shared/status-operations';
import { EmptyState } from '../components/ConsolePrimitives';
import { TimelineArt } from '../components/illustrations';
import { FillingPanel } from '../components/Panel';
import { AdminPage } from '../layout/AdminPage';
import { useOverview } from '../useConsoleData';
import { incidentsApi } from './api';
import {
  IncidentImpactBadge,
  IncidentStatusBadge,
  IncidentVisibilityBadge,
} from './IncidentBadges';
import { IncidentFormDrawer } from './IncidentFormDrawer';
import { IncidentTimelineDrawer } from './IncidentTimelineDrawer';

type StatusFilter = 'all' | 'active' | 'resolved';
type VisibilityFilter = 'all' | 'public' | 'private';

export function IncidentsPage() {
  const t = useTranslations('admin');
  const { locale } = useLocale();
  const ago = useTimeAgo();
  const apiErrorMessage = useApiErrorMessage();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data, error, isLoading, isValidating, mutate } = useSWR(
    'admin:incidents',
    () => incidentsApi.list(),
    { revalidateOnFocus: false },
  );
  const overview = useOverview();
  const monitors = overview.data?.monitors ?? [];

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('all');
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingIncident, setEditingIncident] = useState<Incident | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditingIncident(null);
      setFormMode('create');
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const incidents = data?.incidents ?? [];

  const counts = useMemo(() => {
    let active = 0;
    let resolved = 0;
    for (const item of incidents) {
      if (item.status === 'resolved') resolved += 1;
      else active += 1;
    }
    return { all: incidents.length, active, resolved };
  }, [incidents]);

  const filtered = useMemo(() => {
    return incidents.filter((item) => {
      if (statusFilter === 'active' && item.status === 'resolved') return false;
      if (statusFilter === 'resolved' && item.status !== 'resolved') return false;
      if (visibilityFilter === 'public' && !item.is_public) return false;
      if (visibilityFilter === 'private' && item.is_public) return false;
      return true;
    });
  }, [incidents, statusFilter, visibilityFilter]);

  const selectedIncident = useMemo(
    () => incidents.find((item) => item.id === selectedId) ?? null,
    [incidents, selectedId],
  );

  const applyIncidentUpdate = (updated: Incident) => {
    void mutate(
      (prev) => {
        const list = prev?.incidents ?? [];
        const exists = list.some((item) => item.id === updated.id);
        const next = exists
          ? list.map((item) => (item.id === updated.id ? updated : item))
          : [updated, ...list];
        next.sort((a, b) => b.updated_at - a.updated_at || b.created_at - a.created_at);
        return { incidents: next };
      },
      { revalidate: true },
    );
  };

  const applyIncidentDelete = (id: string) => {
    void mutate(
      (prev) => ({ incidents: (prev?.incidents ?? []).filter((item) => item.id !== id) }),
      { revalidate: true },
    );
    if (selectedId === id) setSelectedId(null);
  };

  const formatTime = (ts: number) =>
    new Date(ts * 1000).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <AdminPage
      title={t('incidents.title')}
      description={t('incidents.desc')}
      actions={
        <>
          <Button
            size="sm"
            variant="bordered"
            isIconOnly
            aria-label={t('agents.refresh')}
            isLoading={isValidating && !isLoading}
            onPress={() => void mutate()}
          >
            <RefreshCw size={14} />
          </Button>
          <Button
            size="sm"
            color="primary"
            startContent={<Plus size={15} />}
            onPress={() => {
              setEditingIncident(null);
              setFormMode('create');
            }}
          >
            {t('incidents.create')}
          </Button>
        </>
      }
    >
      <FillingPanel padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--polaris-line)] px-5 py-3.5">
          <Segmented<StatusFilter>
            value={statusFilter}
            onChange={setStatusFilter}
            label={t('incidents.filterStatus')}
            options={[
              { value: 'all', label: t('incidents.filterAll'), count: counts.all },
              { value: 'active', label: t('incidents.filterActive'), count: counts.active },
              { value: 'resolved', label: t('incidents.filterResolved'), count: counts.resolved },
            ]}
          />
          <Segmented<VisibilityFilter>
            value={visibilityFilter}
            onChange={setVisibilityFilter}
            label={t('incidents.filterVisibility')}
            options={[
              { value: 'all', label: t('incidents.filterAll') },
              { value: 'public', label: t('incidents.visibility.public') },
              { value: 'private', label: t('incidents.visibility.private') },
            ]}
          />
        </div>

        <div className="flex-1 overflow-y-auto">
          {error ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-5 py-6 text-small text-danger">
              <span>{apiErrorMessage(error)}</span>
              <Button size="sm" variant="light" color="danger" onPress={() => void mutate()}>
                {t('action.retry')}
              </Button>
            </div>
          ) : isLoading ? (
            <div className="flex flex-col gap-3 p-5">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-24 rounded-xl" />
              ))}
            </div>
          ) : incidents.length === 0 ? (
            <EmptyState
              art={<TimelineArt />}
              title={t('incidents.emptyTitle')}
              hint={t('incidents.emptyHint')}
              action={
                <Button
                  size="sm"
                  color="primary"
                  startContent={<Plus size={15} />}
                  onPress={() => {
                    setEditingIncident(null);
                    setFormMode('create');
                  }}
                >
                  {t('incidents.create')}
                </Button>
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              art={<TimelineArt />}
              title={t('incidents.emptyFilteredTitle')}
              hint={t('incidents.emptyFilteredHint')}
              action={
                <Button
                  size="sm"
                  variant="bordered"
                  onPress={() => {
                    setStatusFilter('all');
                    setVisibilityFilter('all');
                  }}
                >
                  {t('incidents.clearFilters')}
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-[var(--polaris-line-soft)]">
              {filtered.map((incident) => {
                const latest = incident.updates[incident.updates.length - 1];
                return (
                  <li
                    key={incident.id}
                    className="group flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[var(--polaris-hover)] sm:flex-row sm:items-start"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <IncidentImpactBadge impact={incident.impact} />
                        <IncidentStatusBadge status={incident.status} />
                        <IncidentVisibilityBadge isPublic={incident.is_public} />
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedId(incident.id)}
                        className="mt-2 block text-left text-[15px] leading-snug font-semibold text-[var(--polaris-ink)] transition-colors hover:text-primary"
                      >
                        {incident.title}
                      </button>
                      {latest ? (
                        <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--polaris-ink-3)]">
                          {latest.message}
                        </p>
                      ) : null}
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--polaris-ink-4)]">
                        <span className="inline-flex items-center gap-1.5">
                          <Monitor size={12.5} aria-hidden="true" />
                          {t('incidents.monitorsAffected', { n: incident.monitor_ids.length })}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <MessageSquareText size={12.5} aria-hidden="true" />
                          {t('incidents.updatesCount', { n: incident.updates.length })}
                        </span>
                        <span className="inline-flex items-center gap-1.5" title={formatTime(incident.updated_at)}>
                          <Clock size={12.5} aria-hidden="true" />
                          {t('incidents.updatedAgo', { ago: ago(incident.updated_at) })}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 sm:pt-0.5">
                      <Button
                        size="sm"
                        variant="flat"
                        onPress={() => setSelectedId(incident.id)}
                      >
                        {t('incidents.openTimeline')}
                      </Button>
                      <Button
                        size="sm"
                        variant="light"
                        isIconOnly
                        aria-label={t('incidents.editMetadata')}
                        onPress={() => {
                          setEditingIncident(incident);
                          setFormMode('edit');
                        }}
                      >
                        <Pencil size={14} />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </FillingPanel>

      <IncidentFormDrawer
        mode={formMode}
        incident={editingIncident}
        monitors={monitors}
        onClose={() => {
          setFormMode(null);
          setEditingIncident(null);
        }}
        onSaved={(saved) => {
          applyIncidentUpdate(saved);
          if (formMode === 'create') setSelectedId(saved.id);
        }}
      />

      <IncidentTimelineDrawer
        incident={selectedIncident}
        monitors={monitors}
        onClose={() => setSelectedId(null)}
        onEdit={(item) => {
          setEditingIncident(item);
          setFormMode('edit');
        }}
        onUpdated={applyIncidentUpdate}
        onDeleted={applyIncidentDelete}
      />
    </AdminPage>
  );
}
