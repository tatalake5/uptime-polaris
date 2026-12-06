import { useApiErrorMessage } from '@/api/useApiErrorMessage';
import { Drawer, Modal } from '@/components/ui/MotionOverlays';
import { Segmented } from '@/components/ui/Segmented';
import { toast } from '@/components/ui/toast';
import { useLocale } from '@/i18n/IntlProvider';
import { INCIDENT_MESSAGE_MAX, validateIncidentUpdateDraft } from '@/lib/status-operations';
import {
  Button,
  DrawerBody,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Textarea,
} from '@heroui/react';
import clsx from 'clsx';
import { Pencil, Send, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import {
  INCIDENT_STATUSES,
  type Incident,
  type IncidentStatus,
} from '../../../../shared/status-operations';
import type { OverviewMonitor } from '../monitors/types';
import { incidentsApi } from './api';
import {
  IncidentImpactBadge,
  IncidentStatusBadge,
  IncidentVisibilityBadge,
  incidentStatusDotClass,
} from './IncidentBadges';

function nextSuggestedStatus(current: IncidentStatus): IncidentStatus {
  if (current === 'investigating') return 'identified';
  if (current === 'identified') return 'monitoring';
  if (current === 'monitoring') return 'resolved';
  return 'resolved';
}

export function IncidentTimelineDrawer({
  incident,
  monitors,
  onClose,
  onEdit,
  onUpdated,
  onDeleted,
}: {
  incident: Incident | null;
  monitors: OverviewMonitor[];
  onClose: () => void;
  onEdit: (incident: Incident) => void;
  onUpdated: (incident: Incident) => void;
  onDeleted: (id: string) => void;
}) {
  const t = useTranslations('admin');
  const { locale } = useLocale();
  const apiErrorMessage = useApiErrorMessage();

  const [status, setStatus] = useState<IncidentStatus>('identified');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!incident) return;
    setStatus(nextSuggestedStatus(incident.status));
    setMessage('');
    setError(null);
    setConfirmDelete(false);
  }, [incident?.id, incident?.status]);

  const monitorNames = useMemo(() => {
    const map = new Map(monitors.map((m) => [m.id, m.name]));
    return (incident?.monitor_ids ?? []).map((id) => ({ id, name: map.get(id) ?? id }));
  }, [incident?.monitor_ids, monitors]);

  const orderedUpdates = useMemo(
    () => [...(incident?.updates ?? [])].reverse(),
    [incident?.updates],
  );

  async function postUpdate() {
    if (!incident || submitting) return;
    setError(null);
    const checked = validateIncidentUpdateDraft({ status, message });
    if (checked.error || !checked.payload) {
      setError(apiErrorMessage(new Error(checked.error ?? 'invalid_request')));
      return;
    }
    setSubmitting(true);
    try {
      const res = await incidentsApi.addUpdate(incident.id, checked.payload);
      toast.success(t('incidents.toastProgressAdded'));
      setMessage('');
      onUpdated(res.incident);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function removeIncident() {
    if (!incident || deleting) return;
    setDeleting(true);
    try {
      await incidentsApi.remove(incident.id);
      toast.success(t('incidents.toastDeleted'));
      setConfirmDelete(false);
      onDeleted(incident.id);
      onClose();
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  const formatTime = (ts: number) =>
    new Date(ts * 1000).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <>
      <Drawer
        isOpen={incident !== null}
        onOpenChange={(open) => {
          if (!open && !submitting && !deleting) onClose();
        }}
        placement="right"
        size="lg"
        scrollBehavior="inside"
      >
        <DrawerContent className="bg-[var(--polaris-panel)]">
          {incident ? (
            <>
              <DrawerHeader className="flex flex-col gap-3 border-b border-[var(--polaris-line)] bg-[var(--polaris-card)] px-6 pt-5 pb-4">
                <div className="flex flex-col gap-2.5 pr-6 sm:flex-row sm:items-start sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[16px] leading-snug font-semibold tracking-[-0.01em] text-[var(--polaris-ink)]">
                      {incident.title}
                    </h2>
                    <p className="mt-1 text-[12px] font-normal text-[var(--polaris-ink-4)]">
                      {t('incidents.updatedAt', { time: formatTime(incident.updated_at) })}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="bordered"
                    className="self-start shrink-0"
                    startContent={<Pencil size={13} />}
                    onPress={() => onEdit(incident)}
                  >
                    {t('incidents.editMetadata')}
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <IncidentStatusBadge status={incident.status} />
                  <IncidentImpactBadge impact={incident.impact} />
                  <IncidentVisibilityBadge isPublic={incident.is_public} />
                </div>
                {monitorNames.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[11.5px] font-normal text-[var(--polaris-ink-4)]">
                      {t('incidents.affectedMonitorsLabel')}:
                    </span>
                    {monitorNames.map((m) => (
                      <span
                        key={m.id}
                        className="inline-flex h-5 items-center rounded-md border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2 text-[11px] font-normal text-[var(--polaris-ink-2)]"
                      >
                        {m.name}
                      </span>
                    ))}
                  </div>
                ) : null}
              </DrawerHeader>

              <DrawerBody className="gap-5 px-6 py-5">
                <section className="polaris-card flex flex-col gap-3.5 p-4">
                  <h3 className="text-[13.5px] font-semibold text-[var(--polaris-ink)]">
                    {t('incidents.appendTitle')}
                  </h3>
                  {error ? (
                    <p
                      role="alert"
                      className="rounded-lg border border-danger/25 bg-danger/[0.06] px-3 py-2 text-[12.5px] text-danger-600"
                    >
                      {error}
                    </p>
                  ) : null}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[12px] font-medium text-[var(--polaris-ink-3)]">
                      {t('incidents.appendStatus')}
                    </span>
                    <Segmented
                      className="self-start"
                      value={status}
                      onChange={setStatus}
                      label={t('incidents.appendStatus')}
                      disabled={submitting}
                      options={INCIDENT_STATUSES.map((s) => ({
                        value: s,
                        label: t(`incidents.status.${s}`),
                      }))}
                    />
                  </div>
                  <Textarea
                    size="sm"
                    variant="bordered"
                    minRows={3}
                    maxLength={INCIDENT_MESSAGE_MAX}
                    aria-label={t('incidents.appendMessage')}
                    placeholder={t('incidents.appendMessagePlaceholder')}
                    value={message}
                    onValueChange={setMessage}
                    isDisabled={submitting}
                  />
                  <div className="flex justify-end">
                    <Button
                      color="primary"
                      size="sm"
                      isLoading={submitting}
                      startContent={submitting ? undefined : <Send size={13} />}
                      onPress={() => void postUpdate()}
                    >
                      {t('incidents.appendSubmit')}
                    </Button>
                  </div>
                </section>

                <section className="polaris-card p-4">
                  <div className="mb-4 flex items-baseline justify-between gap-2">
                    <h3 className="text-[13.5px] font-semibold text-[var(--polaris-ink)]">
                      {t('incidents.timelineTitle')}
                    </h3>
                    <span className="polaris-num text-[12px] text-[var(--polaris-ink-4)]">
                      {t('incidents.updatesCount', { n: orderedUpdates.length })}
                    </span>
                  </div>
                  <ol className="relative flex flex-col">
                    {orderedUpdates.map((update, idx) => {
                      const isLast = idx === orderedUpdates.length - 1;
                      return (
                        <li key={update.id} className={clsx('relative pl-6', !isLast && 'pb-5')}>
                          {!isLast ? (
                            <span
                              aria-hidden="true"
                              className="absolute top-3.5 bottom-0 left-[5px] w-px bg-[var(--polaris-line)]"
                            />
                          ) : null}
                          <span
                            aria-hidden="true"
                            className={clsx(
                              'absolute top-1.5 left-0 h-[11px] w-[11px] rounded-full ring-2 ring-[var(--polaris-card)]',
                              incidentStatusDotClass(update.status),
                            )}
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[12.5px] font-semibold text-[var(--polaris-ink)]">
                              {t(`incidents.status.${update.status}`)}
                            </span>
                            <time className="polaris-num text-[11.5px] text-[var(--polaris-ink-4)]">
                              {formatTime(update.created_at)}
                            </time>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--polaris-ink-2)]">
                            {update.message}
                          </p>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              </DrawerBody>

              <DrawerFooter className="items-center border-t border-[var(--polaris-line)] bg-[var(--polaris-card)] px-6 py-3.5">
                <Button
                  color="danger"
                  variant="light"
                  size="sm"
                  className="mr-auto"
                  startContent={<Trash2 size={14} />}
                  isDisabled={submitting || deleting}
                  onPress={() => setConfirmDelete(true)}
                >
                  {t('action.delete')}
                </Button>
                <Button variant="bordered" size="sm" onPress={onClose} isDisabled={submitting || deleting}>
                  {t('incidents.close')}
                </Button>
              </DrawerFooter>
            </>
          ) : null}
        </DrawerContent>
      </Drawer>

      <Modal
        isOpen={confirmDelete && incident !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setConfirmDelete(false);
        }}
        size="sm"
      >
        <ModalContent className="bg-[var(--polaris-card)]">
          <ModalHeader className="text-[15px] font-semibold text-[var(--polaris-ink)]">
            {t('incidents.deleteConfirmTitle')}
          </ModalHeader>
          <ModalBody>
            <p className="text-[13px] leading-relaxed text-[var(--polaris-ink-2)]">
              {t('incidents.deleteConfirmBody', { title: incident?.title ?? '' })}
            </p>
          </ModalBody>
          <ModalFooter>
            <Button variant="bordered" size="sm" onPress={() => setConfirmDelete(false)} isDisabled={deleting}>
              {t('action.cancel')}
            </Button>
            <Button
              color="danger"
              size="sm"
              isLoading={deleting}
              onPress={() => void removeIncident()}
            >
              {t('action.delete')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
}
