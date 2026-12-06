import { useApiErrorMessage } from '@/api/useApiErrorMessage';
import { Modal } from '@/components/ui/MotionOverlays';
import { Segmented } from '@/components/ui/Segmented';
import { toast } from '@/components/ui/toast';
import {
  INTERNATIONAL_LATENCY_PRESETS,
  type AgentLatencyPreset,
  type LatencyProtocol,
} from '@/types/agent-telemetry';
import {
  Button,
  Input,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Switch,
} from '@heroui/react';
import { Info, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'use-intl';
import { latencyPresetsApi } from '../agents/api';

type PresetDraft = Omit<AgentLatencyPreset, 'id'>;

function emptyPresetDraft(): PresetDraft {
  return {
    name: '',
    protocol: 'tcp',
    host: '',
    port: 443,
    interval_seconds: 60,
    timeout_ms: 5000,
    is_public: true,
  };
}

function createPresetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `preset-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Global outbound latency preset template library in Settings.
 * Templates are applied on demand inside individual Agent edit drawers and never auto-assigned to hosts.
 */
export function AgentLatencyPresetsPanel() {
  const t = useTranslations('admin.agents');
  const adminT = useTranslations('admin');
  const apiErrorMessage = useApiErrorMessage();

  const { data, error, isLoading, mutate } = useSWR<AgentLatencyPreset[]>(
    'admin:agent-latency-presets',
    () => latencyPresetsApi.list(),
    { revalidateOnFocus: false },
  );
  const presets = data ?? [];

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AgentLatencyPreset | null>(null);
  const [draft, setDraft] = useState<PresetDraft>(() => emptyPresetDraft());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AgentLatencyPreset | null>(null);

  const openCreate = (seed?: PresetDraft) => {
    setEditing(null);
    setFormError('');
    setDraft(seed ? { ...seed } : emptyPresetDraft());
    setModalOpen(true);
  };

  const openEdit = (preset: AgentLatencyPreset) => {
    setEditing(preset);
    setFormError('');
    setDraft({
      name: preset.name,
      protocol: preset.protocol,
      host: preset.host,
      port: preset.port,
      interval_seconds: preset.interval_seconds,
      timeout_ms: preset.timeout_ms,
      is_public: preset.is_public,
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    const name = draft.name.trim();
    const host = draft.host.trim();
    if (!name || !host) {
      setFormError(t('latencyTargetRequired'));
      return;
    }
    const normalized: PresetDraft = {
      name,
      protocol: draft.protocol,
      host,
      port: draft.protocol === 'tcp' ? (draft.port && draft.port > 0 ? Math.min(65535, Math.round(draft.port)) : 443) : null,
      interval_seconds: Math.max(10, Math.round(draft.interval_seconds || 60)),
      timeout_ms: Math.min(60000, Math.max(500, Math.round(draft.timeout_ms || 5000))),
      is_public: Boolean(draft.is_public),
    };
    const nextList: AgentLatencyPreset[] = editing
      ? presets.map((item) => (item.id === editing.id ? { ...normalized, id: editing.id } : item))
      : [...presets, { ...normalized, id: createPresetId() }];

    setSaving(true);
    setFormError('');
    try {
      const saved = await latencyPresetsApi.save(nextList);
      await mutate(saved, { revalidate: false });
      toast.success(t('latencyPresetSaved'));
      setModalOpen(false);
    } catch (e) {
      setFormError(apiErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const togglePublic = async (preset: AgentLatencyPreset, is_public: boolean) => {
    setBusyId(preset.id);
    try {
      const nextList = presets.map((item) => (item.id === preset.id ? { ...item, is_public } : item));
      const saved = await latencyPresetsApi.save(nextList);
      await mutate(saved, { revalidate: false });
    } catch (e) {
      toast.error(apiErrorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setBusyId(pendingDelete.id);
    try {
      const nextList = presets.filter((item) => item.id !== pendingDelete.id);
      const saved = await latencyPresetsApi.save(nextList);
      await mutate(saved, { revalidate: false });
      toast.success(t('latencyPresetDeleted'));
      setPendingDelete(null);
    } catch (e) {
      toast.error(apiErrorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      <p className="flex items-start gap-2 rounded-xl bg-[var(--polaris-well)] px-3.5 py-2.5 text-[12.5px] leading-5 text-[var(--polaris-ink-3)]">
        <Info size={14} className="mt-[3px] shrink-0 text-[var(--polaris-ink-4)]" aria-hidden="true" />
        <span>{t('latencyPresetsNotice')}</span>
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--polaris-ink-3)]">
            <Sparkles size={12} aria-hidden="true" />
            {t('latencyPresetsQuickFill')}:
          </span>
          {INTERNATIONAL_LATENCY_PRESETS.map((preset) => (
            <Button
              key={`${preset.protocol}-${preset.host}-${preset.port ?? ''}`}
              size="sm"
              variant="flat"
              className="h-7 px-2.5 text-[11.5px]"
              onPress={() => openCreate(preset)}
            >
              {preset.name} ({preset.host}{preset.port ? `:${preset.port}` : ''})
            </Button>
          ))}
        </div>
        <Button size="sm" color="primary" startContent={<Plus size={14} />} onPress={() => openCreate()}>
          {t('latencyPresetAdd')}
        </Button>
      </div>

      {error ? (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-danger/20 bg-danger/[0.06] px-3.5 py-2.5 text-small text-danger">
          <span>{apiErrorMessage(error)}</span>
          <Button size="sm" variant="light" color="danger" onPress={() => void mutate()}>
            {adminT('action.retry')}
          </Button>
        </div>
      ) : null}

      <div className="polaris-card overflow-x-auto">
        {isLoading ? (
          <div className="p-4 text-small text-default-500">{t('loading')}</div>
        ) : presets.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-small font-medium text-[var(--polaris-ink)]">{t('latencyPresetsEmpty')}</p>
            <p className="mt-1 text-tiny text-[var(--polaris-ink-3)]">{t('latencyPresetsEmptyHint')}</p>
          </div>
        ) : (
          <table className="w-full min-w-[38rem] border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--polaris-line)] text-[11px] text-[var(--polaris-ink-4)]">
                <th className="px-4 py-2.5 font-medium">{t('latencyColTarget')}</th>
                <th className="px-3 py-2.5 font-medium">{t('latencyColSchedule')}</th>
                <th className="px-3 py-2.5 font-medium">{t('latencyColDefaultPublic')}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t('colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--polaris-line-soft)]">
              {presets.map((preset) => (
                <tr key={preset.id} className="transition-colors hover:bg-[var(--polaris-hover)]/40">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-5 items-center rounded bg-[var(--polaris-active)] px-1.5 font-mono text-[10.5px] font-semibold uppercase text-[var(--polaris-ink-2)]">
                        {preset.protocol}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--polaris-ink)]">{preset.name}</p>
                        <p className="truncate font-mono text-[11px] text-[var(--polaris-ink-4)]">
                          {preset.host}{preset.protocol === 'tcp' && preset.port ? `:${preset.port}` : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="polaris-num px-3 py-2.5 font-mono text-[11.5px] text-[var(--polaris-ink-2)]">
                    {preset.interval_seconds}s · {preset.timeout_ms}ms
                  </td>
                  <td className="px-3 py-2.5">
                    <Switch
                      size="sm"
                      aria-label={t('latencyColDefaultPublic')}
                      isSelected={preset.is_public}
                      isDisabled={busyId === preset.id}
                      onValueChange={(value) => void togglePublic(preset, value)}
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        aria-label={adminT('action.edit')}
                        isDisabled={busyId === preset.id}
                        onPress={() => openEdit(preset)}
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        color="danger"
                        aria-label={adminT('action.delete')}
                        isDisabled={busyId === preset.id}
                        onPress={() => setPendingDelete(preset)}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create / edit preset modal */}
      <Modal isOpen={modalOpen} onClose={() => !saving && setModalOpen(false)} size="md" scrollBehavior="inside">
        <ModalContent>
          <ModalHeader>{editing ? t('latencyPresetEdit') : t('latencyPresetAdd')}</ModalHeader>
          <ModalBody className="gap-3.5">
            <Input
              size="sm"
              variant="bordered"
              label={t('latencyFieldName')}
              placeholder="Cloudflare DNS"
              value={draft.name}
              onValueChange={(name) => setDraft((prev) => ({ ...prev, name }))}
              isRequired
              isDisabled={saving}
              autoFocus
            />

            <div className="flex flex-col gap-1.5">
              <span className="text-tiny font-medium text-default-600">{t('latencyFieldProtocol')}</span>
              <Segmented<LatencyProtocol>
                value={draft.protocol}
                onChange={(protocol) =>
                  setDraft((prev) => ({
                    ...prev,
                    protocol,
                    port: protocol === 'tcp' ? (prev.port ?? 443) : null,
                  }))
                }
                label={t('latencyFieldProtocol')}
                options={[
                  { value: 'tcp', label: 'TCP' },
                  { value: 'icmp', label: 'ICMP' },
                ]}
                className="self-start"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
              <Input
                size="sm"
                variant="bordered"
                label={t('latencyFieldHost')}
                placeholder="1.1.1.1"
                value={draft.host}
                onValueChange={(host) => setDraft((prev) => ({ ...prev, host }))}
                isRequired
                isDisabled={saving}
              />
              {draft.protocol === 'tcp' ? (
                <Input
                  type="number"
                  size="sm"
                  variant="bordered"
                  min={1}
                  max={65535}
                  label={t('latencyFieldPort')}
                  value={draft.port != null ? String(draft.port) : ''}
                  onValueChange={(val) => setDraft((prev) => ({ ...prev, port: val ? Number(val) : null }))}
                  isDisabled={saving}
                />
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                type="number"
                size="sm"
                variant="bordered"
                min={10}
                label={t('latencyFieldInterval')}
                value={String(draft.interval_seconds)}
                onValueChange={(val) => setDraft((prev) => ({ ...prev, interval_seconds: Number(val) || 60 }))}
                isDisabled={saving}
              />
              <Input
                type="number"
                size="sm"
                variant="bordered"
                min={500}
                max={60000}
                label={t('latencyFieldTimeout')}
                value={String(draft.timeout_ms)}
                onValueChange={(val) => setDraft((prev) => ({ ...prev, timeout_ms: Number(val) || 5000 }))}
                isDisabled={saving}
              />
            </div>

            <div className="polaris-well flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5">
              <span className="text-[12.5px] text-[var(--polaris-ink)]">{t('latencyColDefaultPublic')}</span>
              <Switch
                size="sm"
                aria-label={t('latencyColDefaultPublic')}
                isSelected={draft.is_public}
                isDisabled={saving}
                onValueChange={(is_public) => setDraft((prev) => ({ ...prev, is_public }))}
              />
            </div>

            {formError ? <p role="alert" className="text-small text-danger">{formError}</p> : null}
          </ModalBody>
          <ModalFooter>
            <Button variant="light" isDisabled={saving} onPress={() => setModalOpen(false)}>
              {adminT('action.cancel')}
            </Button>
            <Button color="primary" isLoading={saving} onPress={() => void handleSave()}>
              {adminT('action.save')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Delete confirmation modal */}
      <Modal isOpen={pendingDelete !== null} onClose={() => !busyId && setPendingDelete(null)} size="sm">
        <ModalContent>
          <ModalHeader>{t('latencyPresetDeleteTitle')}</ModalHeader>
          <ModalBody>
            <p className="text-small text-default-600">
              {t('latencyPresetDeleteConfirm', { name: pendingDelete?.name ?? '' })}
            </p>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" isDisabled={Boolean(busyId)} onPress={() => setPendingDelete(null)}>
              {adminT('action.cancel')}
            </Button>
            <Button color="danger" isLoading={Boolean(busyId)} onPress={() => void confirmDelete()}>
              {adminT('action.delete')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
