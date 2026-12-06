import { MotionDisclosure } from '@/components/ui/MotionDisclosure';
import { Select } from '@/components/ui/MotionOverlays';
import { Input, SelectItem } from '@heroui/react';
import { SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'use-intl';
import { settingsApi } from '../settings/api';
import { useOverview } from '../useConsoleData';
import {
  ALERT_REPEAT_CUSTOM,
  NO_PARENT_MONITOR,
  buildParentMonitorCandidates,
  parseCustomRepeatInput,
  parseThresholdInput,
  repeatPresetForSeconds,
  type MonitorAlertOptions,
} from './alert-policy';
import type { MonitorType, OverviewMonitor } from './types';

interface Props {
  monitorId?: string;
  monitorType: MonitorType;
  options: MonitorAlertOptions;
  disabled?: boolean;
  onPatch: (patch: Partial<Record<keyof MonitorAlertOptions, number | string | undefined>>) => void;
  onValidityChange?: (valid: boolean) => void;
}

const REPEAT_OPTIONS = [
  { key: '0', labelKey: 'form.alertRepeatOff' },
  { key: '900', labelKey: 'form.alertRepeat15m' },
  { key: '1800', labelKey: 'form.alertRepeat30m' },
  { key: '3600', labelKey: 'form.alertRepeat1h' },
  { key: '21600', labelKey: 'form.alertRepeat6h' },
  { key: '86400', labelKey: 'form.alertRepeat24h' },
  { key: ALERT_REPEAT_CUSTOM, labelKey: 'form.alertRepeatCustom' },
] as const;

function monitorStatusKey(m: OverviewMonitor): string {
  if (m.active === 0) return 'status.paused';
  if (m.st === 1) return 'status.up';
  if (m.st === 2) return 'status.warn';
  if (m.st === 4) return 'status.pending';
  if (m.st === 0) return 'status.down';
  return 'status.unknown';
}

export function MonitorAlertPolicySection({
  monitorId,
  monitorType,
  options,
  disabled,
  onPatch,
  onValidityChange,
}: Props) {
  const t = useTranslations('admin');
  const overview = useOverview();
  const settings = useSWR('console:settings', () => settingsApi.listSettings(), {
    revalidateOnFocus: false,
    revalidateIfStale: false,
    shouldRetryOnError: false,
  });

  const [failText, setFailText] = useState(() =>
    options.alert_fail_threshold === undefined ? '' : String(options.alert_fail_threshold),
  );
  const [recoveryText, setRecoveryText] = useState(() =>
    options.alert_recovery_threshold === undefined ? '' : String(options.alert_recovery_threshold),
  );
  const [repeatPreset, setRepeatPreset] = useState(() =>
    repeatPresetForSeconds(options.alert_repeat_interval_sec),
  );
  const [customRepeatText, setCustomRepeatText] = useState(() =>
    repeatPresetForSeconds(options.alert_repeat_interval_sec) === ALERT_REPEAT_CUSTOM &&
    options.alert_repeat_interval_sec !== undefined
      ? String(options.alert_repeat_interval_sec)
      : '',
  );

  // Re-sync local input drafts when switching the edited monitor. / 切换编辑中的监控时重置本地输入草稿。
  useEffect(() => {
    setFailText(options.alert_fail_threshold === undefined ? '' : String(options.alert_fail_threshold));
    setRecoveryText(options.alert_recovery_threshold === undefined ? '' : String(options.alert_recovery_threshold));
    const preset = repeatPresetForSeconds(options.alert_repeat_interval_sec);
    setRepeatPreset(preset);
    setCustomRepeatText(
      preset === ALERT_REPEAT_CUSTOM && options.alert_repeat_interval_sec !== undefined
        ? String(options.alert_repeat_interval_sec)
        : '',
    );
  }, [monitorId]);

  const failParsed = useMemo(() => parseThresholdInput(failText), [failText]);
  const recoveryParsed = useMemo(() => parseThresholdInput(recoveryText), [recoveryText]);
  const customRepeatParsed = useMemo(
    () => (repeatPreset === ALERT_REPEAT_CUSTOM ? parseCustomRepeatInput(customRepeatText) : { value: undefined, valid: true }),
    [repeatPreset, customRepeatText],
  );

  useEffect(() => {
    onValidityChange?.(failParsed.valid && recoveryParsed.valid && customRepeatParsed.valid);
  }, [failParsed.valid, recoveryParsed.valid, customRepeatParsed.valid, onValidityChange]);

  const rawDefaultRetries = settings.data?.values?.['monitor.defaultRetries'];
  const defaultRetries = typeof rawDefaultRetries === 'number' && Number.isInteger(rawDefaultRetries) ? rawDefaultRetries : null;
  const isPassive = monitorType === 'push' || monitorType === 'agent';
  const failPlaceholder = isPassive
    ? t('form.alertFailDefaultPassive')
    : defaultRetries !== null
      ? t('form.alertFailDefaultGlobalCount', { n: defaultRetries })
      : t('form.alertFailDefaultGlobal');

  const selectedParentId = options.alert_parent_monitor_id?.trim() || '';
  const parentCandidates = useMemo(
    () => buildParentMonitorCandidates(overview.data?.monitors ?? [], monitorId),
    [overview.data?.monitors, monitorId],
  );

  const parentItems = useMemo(() => {
    const items: Array<{ key: string; name: string; meta?: string; disabled?: boolean }> = [
      { key: NO_PARENT_MONITOR, name: t('form.alertParentNone') },
    ];
    if (selectedParentId && !parentCandidates.some((m) => m.id === selectedParentId)) {
      items.push({
        key: selectedParentId,
        name: `${t('notificationPolicy.missing')} (${selectedParentId})`,
        disabled: true,
      });
    }
    for (const m of parentCandidates) {
      items.push({
        key: m.id,
        name: m.name,
        meta: `${t(`type.${m.type}`)} · ${t(monitorStatusKey(m))}`,
      });
    }
    return items;
  }, [parentCandidates, selectedParentId, t]);

  return (
    <div className="polaris-well flex flex-col gap-3.5 p-3.5">
      <div className="flex flex-col gap-0.5">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal size={14} className="shrink-0 text-[var(--polaris-ink-3)]" aria-hidden="true" />
          <span className="text-[13px] font-semibold text-[var(--polaris-ink)]">{t('form.alertPolicyTitle')}</span>
        </div>
        <p className="text-tiny text-default-500">{t('form.alertPolicyHint')}</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          size="sm"
          variant="bordered"
          type="number"
          min={1}
          max={10}
          step={1}
          label={t('form.alertFailThreshold')}
          placeholder={failPlaceholder}
          description={t('form.alertFailThresholdHint')}
          value={failText}
          isDisabled={disabled}
          isInvalid={!failParsed.valid}
          errorMessage={!failParsed.valid ? t('form.alertThresholdRangeError') : undefined}
          onValueChange={(raw) => {
            setFailText(raw);
            const parsed = parseThresholdInput(raw);
            if (parsed.valid) onPatch({ alert_fail_threshold: parsed.value });
          }}
        />

        <Input
          size="sm"
          variant="bordered"
          type="number"
          min={1}
          max={10}
          step={1}
          label={t('form.alertRecoveryThreshold')}
          placeholder={t('form.alertRecoveryDefault')}
          description={t('form.alertRecoveryThresholdHint')}
          value={recoveryText}
          isDisabled={disabled}
          isInvalid={!recoveryParsed.valid}
          errorMessage={!recoveryParsed.valid ? t('form.alertThresholdRangeError') : undefined}
          onValueChange={(raw) => {
            setRecoveryText(raw);
            const parsed = parseThresholdInput(raw);
            if (parsed.valid) onPatch({ alert_recovery_threshold: parsed.value });
          }}
        />
      </div>

      <div className="flex flex-col gap-3">
        <Select
          size="sm"
          variant="bordered"
          label={t('form.alertRepeatInterval')}
          description={t('form.alertRepeatHint')}
          selectedKeys={[repeatPreset]}
          disallowEmptySelection
          isDisabled={disabled}
          items={REPEAT_OPTIONS.map((opt) => ({ key: opt.key, label: t(opt.labelKey) }))}
          onChange={(e) => {
            const key = e.target.value;
            if (!key) return;
            setRepeatPreset(key);
            if (key === ALERT_REPEAT_CUSTOM) {
              const seed = options.alert_repeat_interval_sec && options.alert_repeat_interval_sec > 0
                ? String(options.alert_repeat_interval_sec)
                : customRepeatText;
              setCustomRepeatText(seed);
              const parsed = parseCustomRepeatInput(seed);
              if (parsed.valid && parsed.value !== undefined) {
                onPatch({ alert_repeat_interval_sec: parsed.value });
              }
            } else {
              const sec = Number(key);
              onPatch({ alert_repeat_interval_sec: sec > 0 ? sec : undefined });
            }
          }}
        >
          {(item) => <SelectItem key={item.key} textValue={item.label}>{item.label}</SelectItem>}
        </Select>

        <MotionDisclosure open={repeatPreset === ALERT_REPEAT_CUSTOM}>
          <Input
            size="sm"
            variant="bordered"
            type="number"
            min={1}
            max={604800}
            step={1}
            label={t('form.alertRepeatCustomSec')}
            placeholder="900"
            description={t('form.alertRepeatCustomHint')}
            value={customRepeatText}
            isDisabled={disabled}
            isInvalid={!customRepeatParsed.valid}
            errorMessage={!customRepeatParsed.valid ? t('form.alertRepeatRangeError') : undefined}
            onValueChange={(raw) => {
              setCustomRepeatText(raw);
              const parsed = parseCustomRepeatInput(raw);
              if (parsed.valid && parsed.value !== undefined) {
                onPatch({ alert_repeat_interval_sec: parsed.value });
              }
            }}
          />
        </MotionDisclosure>
      </div>

      <Select
        size="sm"
        variant="bordered"
        label={t('form.alertParentMonitor')}
        description={t('form.alertParentHint')}
        selectedKeys={[selectedParentId || NO_PARENT_MONITOR]}
        disallowEmptySelection
        isLoading={overview.isLoading}
        isDisabled={disabled}
        items={parentItems}
        onChange={(e) => {
          const key = e.target.value;
          if (!key) return;
          if (key === NO_PARENT_MONITOR) {
            onPatch({ alert_parent_monitor_id: undefined });
            return;
          }
          if (parentItems.some((item) => item.key === key && !item.disabled)) {
            onPatch({ alert_parent_monitor_id: key });
          }
        }}
      >
        {(item) => (
          <SelectItem key={item.key} textValue={item.name} isDisabled={item.disabled}>
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="truncate">{item.name}</span>
              {item.meta ? (
                <span className="shrink-0 text-tiny text-[var(--polaris-ink-4)]">{item.meta}</span>
              ) : null}
            </div>
          </SelectItem>
        )}
      </Select>
    </div>
  );
}
