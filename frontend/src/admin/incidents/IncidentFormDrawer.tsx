import { useApiErrorMessage } from '@/api/useApiErrorMessage';
import { Drawer } from '@/components/ui/MotionOverlays';
import { Segmented } from '@/components/ui/Segmented';
import { toast } from '@/components/ui/toast';
import {
  INCIDENT_MESSAGE_MAX,
  INCIDENT_TITLE_MAX,
  validateIncidentCreateDraft,
  validateIncidentPatchDraft,
} from '@/lib/status-operations';
import {
  Button,
  Checkbox,
  DrawerBody,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  Input,
  Switch,
  Textarea,
} from '@heroui/react';
import { Search } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import {
  INCIDENT_IMPACTS,
  INCIDENT_STATUSES,
  type Incident,
  type IncidentImpact,
  type IncidentStatus,
} from '../../../../shared/status-operations';
import type { OverviewMonitor } from '../monitors/types';
import { incidentsApi } from './api';

export function IncidentFormDrawer({
  mode,
  incident,
  monitors,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit' | null;
  incident: Incident | null;
  monitors: OverviewMonitor[];
  onClose: () => void;
  onSaved: (incident: Incident) => void;
}) {
  const t = useTranslations('admin');
  const apiErrorMessage = useApiErrorMessage();
  const titleInputId = useId();
  const messageInputId = useId();

  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<IncidentStatus>('investigating');
  const [impact, setImpact] = useState<IncidentImpact>('minor');
  const [isPublic, setIsPublic] = useState(true);
  const [monitorIds, setMonitorIds] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [monitorSearch, setMonitorSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = mode !== null;
  const isEdit = mode === 'edit' && incident !== null;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setMonitorSearch('');
    if (isEdit && incident) {
      setTitle(incident.title);
      setStatus(incident.status);
      setImpact(incident.impact);
      setIsPublic(incident.is_public);
      setMonitorIds(incident.monitor_ids);
      setMessage('');
    } else {
      setTitle('');
      setStatus('investigating');
      setImpact('minor');
      setIsPublic(true);
      setMonitorIds([]);
      setMessage('');
    }
  }, [open, isEdit, incident]);

  const filteredMonitors = useMemo(() => {
    const q = monitorSearch.trim().toLowerCase();
    if (!q) return monitors;
    return monitors.filter(
      (m) => m.name.toLowerCase().includes(q) || (m.target && m.target.toLowerCase().includes(q)),
    );
  }, [monitors, monitorSearch]);

  const selectedSet = useMemo(() => new Set(monitorIds), [monitorIds]);

  const toggleMonitor = (id: string) => {
    setMonitorIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  async function submit() {
    if (busy) return;
    setError(null);

    if (isEdit && incident) {
      const checked = validateIncidentPatchDraft({ title, impact, isPublic, monitorIds });
      if (checked.error || !checked.payload) {
        setError(apiErrorMessage(new Error(checked.error ?? 'invalid_request')));
        return;
      }
      setBusy(true);
      try {
        const res = await incidentsApi.patch(incident.id, checked.payload);
        toast.success(t('incidents.toastUpdated'));
        onSaved(res.incident);
        onClose();
      } catch (err) {
        setError(apiErrorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    const checked = validateIncidentCreateDraft({
      title,
      status,
      impact,
      isPublic,
      monitorIds,
      message,
    });
    if (checked.error || !checked.payload) {
      setError(apiErrorMessage(new Error(checked.error ?? 'invalid_request')));
      return;
    }
    setBusy(true);
    try {
      const res = await incidentsApi.create(checked.payload);
      toast.success(t('incidents.toastCreated'));
      onSaved(res.incident);
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      isOpen={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      placement="right"
      size="lg"
      scrollBehavior="inside"
    >
      <DrawerContent className="bg-[var(--polaris-panel)]">
        <DrawerHeader className="flex flex-col gap-1 border-b border-[var(--polaris-line)] bg-[var(--polaris-card)] px-6 py-4">
          <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[var(--polaris-ink)]">
            {t(isEdit ? 'incidents.editTitle' : 'incidents.createTitle')}
          </h2>
          <p className="text-[12.5px] font-normal text-[var(--polaris-ink-3)]">
            {t(isEdit ? 'incidents.editDesc' : 'incidents.createDesc')}
          </p>
        </DrawerHeader>

        <DrawerBody className="gap-5 px-6 py-5">
          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-danger/25 bg-danger/[0.06] px-3.5 py-2.5 text-[13px] text-danger-600"
            >
              {error}
            </p>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor={titleInputId} className="text-[13px] font-medium text-[var(--polaris-ink)]">
              {t('incidents.fieldTitle')}
            </label>
            <Input
              id={titleInputId}
              size="sm"
              variant="bordered"
              maxLength={INCIDENT_TITLE_MAX}
              placeholder={t('incidents.fieldTitlePlaceholder')}
              value={title}
              onValueChange={setTitle}
              isDisabled={busy}
            />
          </div>

          {!isEdit ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-[var(--polaris-ink)]">
                {t('incidents.fieldInitialStatus')}
              </span>
              <Segmented
                className="self-start"
                value={status}
                onChange={setStatus}
                label={t('incidents.fieldInitialStatus')}
                disabled={busy}
                options={INCIDENT_STATUSES.map((s) => ({
                  value: s,
                  label: t(`incidents.status.${s}`),
                }))}
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-[var(--polaris-ink)]">
              {t('incidents.fieldImpact')}
            </span>
            <Segmented
              className="self-start"
              value={impact}
              onChange={setImpact}
              label={t('incidents.fieldImpact')}
              disabled={busy}
              options={INCIDENT_IMPACTS.map((item) => ({
                value: item,
                label: t(`incidents.impact.${item}`),
              }))}
            />
          </div>

          <div className="polaris-well flex items-center justify-between gap-4 px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[var(--polaris-ink)]">
                {t('incidents.fieldPublic')}
              </p>
              <p className="mt-0.5 text-[12px] text-[var(--polaris-ink-3)]">
                {t('incidents.fieldPublicHint')}
              </p>
            </div>
            <Switch
              size="sm"
              aria-label={t('incidents.fieldPublic')}
              isSelected={isPublic}
              onValueChange={setIsPublic}
              isDisabled={busy}
            />
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] font-medium text-[var(--polaris-ink)]">
                {t('incidents.fieldMonitors')}
              </span>
              <span className="polaris-num text-[12px] text-[var(--polaris-ink-4)]">
                {t('incidents.selectedMonitorsCount', { n: monitorIds.length })}
              </span>
            </div>
            {monitors.length > 5 ? (
              <Input
                size="sm"
                variant="bordered"
                placeholder={t('incidents.searchMonitorsPlaceholder')}
                startContent={<Search size={14} className="text-[var(--polaris-ink-4)]" />}
                value={monitorSearch}
                onValueChange={setMonitorSearch}
                isDisabled={busy}
              />
            ) : null}
            <div className="polaris-card max-h-48 overflow-y-auto p-2">
              {filteredMonitors.length === 0 ? (
                <p className="px-2 py-4 text-center text-[12.5px] text-[var(--polaris-ink-4)]">
                  {t('incidents.noMonitorsAvailable')}
                </p>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {filteredMonitors.map((monitor) => (
                    <label
                      key={monitor.id}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--polaris-hover)]"
                    >
                      <Checkbox
                        size="sm"
                        isSelected={selectedSet.has(monitor.id)}
                        onValueChange={() => toggleMonitor(monitor.id)}
                        isDisabled={busy}
                      />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--polaris-ink)]">
                        {monitor.name}
                      </span>
                      {monitor.is_public === 0 ? (
                        <span className="shrink-0 rounded-full border border-[var(--polaris-line-soft)] px-1.5 py-0.5 text-[10.5px] text-[var(--polaris-ink-4)]">
                          {t('list.private')}
                        </span>
                      ) : null}
                    </label>
                  ))}
                </div>
              )}
            </div>
            <p className="text-[11.5px] text-[var(--polaris-ink-4)]">
              {t('incidents.fieldMonitorsHint')}
            </p>
          </div>

          {!isEdit ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={messageInputId} className="text-[13px] font-medium text-[var(--polaris-ink)]">
                {t('incidents.fieldMessage')}
              </label>
              <Textarea
                id={messageInputId}
                size="sm"
                variant="bordered"
                minRows={4}
                maxLength={INCIDENT_MESSAGE_MAX}
                placeholder={t('incidents.fieldMessagePlaceholder')}
                value={message}
                onValueChange={setMessage}
                isDisabled={busy}
              />
            </div>
          ) : null}
        </DrawerBody>

        <DrawerFooter className="border-t border-[var(--polaris-line)] bg-[var(--polaris-card)] px-6 py-3.5">
          <Button variant="bordered" size="sm" onPress={onClose} isDisabled={busy}>
            {t('action.cancel')}
          </Button>
          <Button
            color="primary"
            size="sm"
            isLoading={busy}
            onPress={() => void submit()}
          >
            {busy ? t('action.saving') : t(isEdit ? 'action.save' : 'incidents.publish')}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
