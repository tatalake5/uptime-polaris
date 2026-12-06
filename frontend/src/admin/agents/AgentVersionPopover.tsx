import { Popover } from '@/components/ui/MotionOverlays';
import { useApiErrorMessage } from '@/api/useApiErrorMessage';
import { useLocale } from '@/i18n/IntlProvider';
import { Button, PopoverContent, PopoverTrigger } from '@heroui/react';
import clsx from 'clsx';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpCircle,
  CheckCircle2,
  Clock3,
  Info,
  Loader2,
  SearchCheck,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from '@/components/ui/toast';
import { useTranslations } from 'use-intl';
import { agentVersionState } from '../../../../shared/agent-version';
import { agentsApi } from './api';
import type { AgentCommandRecord, FleetAgent } from './types';
import { useAgentCommands } from './useAgentCommands';
import { useAgentUpdateCheck } from './useAgentUpdateCheck';

function formatCommandTime(timestamp: number | null | undefined, locale: string): string | null {
  if (!timestamp || !Number.isFinite(timestamp)) return null;
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp * 1000));
  } catch {
    return null;
  }
}

/** The version with its `v` prefix, as the KPI card and footer show it. / 带有 `v` 前缀的版本号，与 KPI 卡和页脚一致。 */
function versionLabel(version: string | null): string {
  if (version === null) return '—';
  return version.startsWith('v') || version.startsWith('V') ? version : `v${version}`;
}

export function AgentVersionPopover({ agent, latestVersion, onCommandsLoaded, onUpdated, compact = false }: {
  agent: FleetAgent;
  latestVersion: string | null;
  onCommandsLoaded: (id: string, commands: AgentCommandRecord[]) => void;
  onUpdated: () => void;
  /** Inline-on-the-name-line variant: no min height, tighter padding. / 名称行内嵌变体：无最小高度，间距更紧凑。 */
  compact?: boolean;
}) {
  const t = useTranslations('admin.agents');
  const adminT = useTranslations('admin');
  const { locale } = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const updateCheck = useAgentUpdateCheck(onUpdated);
  const [open, setOpen] = useState(false);
  const { history, setHistory, error, setError, refresh } = useAgentCommands({
    agentId: agent.id, enabled: open, mode: 'version', onCommandsLoaded, onUpdated,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const issuing = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const resolvedLatest = updateCheck.result?.latestVersion ?? latestVersion;
  const effectiveState = resolvedLatest ? agentVersionState(agent.version, resolvedLatest) : agent.version_state;
  const behind = effectiveState === 'behind';
  const current = effectiveState === 'current';

  const active = history?.commands.find(command => command.state === 'pending' || command.state === 'leased');
  const pending = active !== undefined;
  const reason = history && !history.enabled ? t('commandsHint')
    : !agent.capabilities.includes('commands') ? t('commandUnsupported')
    : !agent.active || agent.online !== true ? t('commandOffline') : '';
  const disabled = !history || Boolean(error) || Boolean(reason) || busy !== null || pending;
  const canUpgrade = !disabled && !updateCheck.checking && behind && Boolean(resolvedLatest);

  const issue = async (action: 'upgrade') => {
    if (issuing.current || !canUpgrade) return;
    issuing.current = true;
    setBusy(action);
    setError(null);
    try {
      await agentsApi.issueCommand(agent.id, action);
      if (!mounted.current) return;
      toast.success(t('commandQueued'));
      setHistory(null);
      refresh();
    } catch (failure) {
      if (mounted.current) setError(failure);
    } finally {
      issuing.current = false;
      if (mounted.current) setBusy(null);
    }
  };

  const last = history?.commands.find(command => command.action === 'upgrade');
  const lastFailed = last?.state === 'completed' && last.ok === 0;
  const lastExpired = last?.state === 'expired';
  const lastTime = formatCommandTime(last?.completed_at ?? last?.queued_at, locale);

  return (
    <Popover isOpen={open} onOpenChange={setOpen} placement="bottom-start" showArrow>
      <PopoverTrigger>
        <button
          type="button"
          aria-label={t('versionDetails', { name: agent.name })}
          className={clsx(
            'inline-flex items-center rounded-md text-[11.5px] transition-[color,background-color,opacity] focus-visible:outline-2 focus-visible:outline-primary',
            compact ? 'shrink-0 gap-1 px-1.5' : 'min-h-7 gap-1.5 px-2',
            behind
              ? 'bg-warning/15 font-medium text-warning-700 hover:bg-warning/25'
              : 'text-default-500 hover:bg-default-100',
            /* When every up-to-date row shows the same version inline after
               variable-length hostnames, the column zig-zags with repeated noise;
               keep behind/unknown always visible and reveal current on hover/focus.
               当最新主机在长短不一的主机名后重复显示同一版本号时，整列会左右错落；
               落后/未知版本常驻高亮，最新版本平时隐藏、悬停或聚焦该行时浮现。 */
            compact && current && !open && 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100',
          )}
        >
          {behind ? <ArrowUpCircle size={12} aria-hidden="true" className="shrink-0" /> : null}
          <span className="font-mono">{versionLabel(agent.version)}</span>
          {behind ? <span>{t('updateAvailable')}</span> : null}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[336px] max-w-[calc(100vw-2rem)] items-stretch overflow-hidden p-0">
        {/* Header: agent name + semantic status pill */}
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--polaris-line-soft)] px-4 py-3">
          <p className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-[var(--polaris-ink)]">
            {agent.name}
          </p>
          <span
            className={clsx(
              'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
              behind
                ? 'bg-warning/15 text-warning-700 dark:text-warning-400'
                : current
                  ? 'bg-success/15 text-success-700 dark:text-success-400'
                  : 'bg-[var(--polaris-active)] text-[var(--polaris-ink-3)]',
            )}
          >
            {behind ? (
              <ArrowUpCircle size={11} aria-hidden="true" />
            ) : current ? (
              <CheckCircle2 size={11} aria-hidden="true" />
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" aria-hidden="true" />
            )}
            {t(behind ? 'updateAvailable' : current ? 'versionCurrent' : 'versionUnknown')}
          </span>
        </div>

        {/* Body: version comparison card + status banners */}
        <div className="flex flex-col gap-2.5 px-4 py-3">
          <div className="polaris-well grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-xl border border-[var(--polaris-line-soft)] px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-[10.5px] text-[var(--polaris-ink-4)]">{t('fieldVersion')}</p>
              <p className="polaris-num mt-0.5 truncate font-mono text-[13px] font-semibold text-[var(--polaris-ink)]">
                {versionLabel(agent.version)}
              </p>
            </div>
            <ArrowRight size={14} className="shrink-0 text-[var(--polaris-ink-4)]" aria-hidden="true" />
            <div className="min-w-0 text-right">
              <p className="truncate text-[10.5px] text-[var(--polaris-ink-4)]">{t('latestVersionLabel')}</p>
              <p
                className={clsx(
                  'polaris-num mt-0.5 truncate font-mono text-[13px] font-semibold',
                  behind
                    ? 'text-warning-700 dark:text-warning-400'
                    : resolvedLatest
                      ? 'text-[var(--polaris-ink)]'
                      : 'text-[var(--polaris-ink-4)]',
                )}
              >
                {resolvedLatest ?? '—'}
              </p>
            </div>
          </div>

          {updateCheck.result ? (
            <p role="status" className="flex items-center gap-1.5 rounded-lg bg-success/10 px-2.5 py-1.5 text-[11.5px] text-success-700 dark:text-success-400">
              <CheckCircle2 size={13} className="shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">{t('commandCheckUpdate')} · {t('commandOk')}</span>
            </p>
          ) : null}

          {updateCheck.error ? (
            <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-danger/10 px-2.5 py-1.5 text-[11.5px] text-danger">
              <AlertCircle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{t('commandCheckUpdate')} · {apiErrorMessage(updateCheck.error)}</span>
            </p>
          ) : null}

          {!history && !error ? (
            <p role="status" className="flex items-center gap-1.5 text-[11.5px] text-[var(--polaris-ink-3)]">
              <Loader2 size={12} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              {t('loading')}
            </p>
          ) : null}

          {reason ? (
            <p className="flex items-start gap-1.5 rounded-lg bg-[var(--polaris-well)] px-2.5 py-1.5 text-[11.5px] text-[var(--polaris-ink-3)]">
              <Info size={13} className="mt-0.5 shrink-0 text-[var(--polaris-ink-4)]" aria-hidden="true" />
              <span className="min-w-0">{reason}</span>
            </p>
          ) : null}

          {active ? (
            <p role="status" className="flex items-center gap-1.5 rounded-lg bg-primary/10 px-2.5 py-1.5 text-[11.5px] font-medium text-primary">
              <Loader2 size={13} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span className="min-w-0 truncate">
                {t(`command_${active.action}`)} · {t(active.state === 'pending' ? 'commandQueued' : active.action === 'upgrade' ? 'updateInProgress' : 'commandPending')}
              </span>
            </p>
          ) : null}

          {last && !pending ? (
            <div
              role="status"
              className={clsx(
                'flex flex-col gap-1 rounded-lg border px-2.5 py-2 text-[11.5px]',
                lastFailed
                  ? 'border-danger/25 bg-danger/5 text-danger'
                  : 'border-[var(--polaris-line-soft)] bg-[var(--polaris-well)]/60 text-[var(--polaris-ink-3)]',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                  {lastFailed ? (
                    <AlertCircle size={12} className="shrink-0" aria-hidden="true" />
                  ) : lastExpired ? (
                    <Clock3 size={12} className="shrink-0" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={12} className="shrink-0 text-success" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {t(`command_${last.action}`)} · {t(lastExpired ? 'commandExpired' : last.ok === 1 ? 'commandOk' : 'commandFailed')}
                  </span>
                </span>
                {lastTime ? (
                  <span className="polaris-num shrink-0 text-[10.5px] opacity-75">{lastTime}</span>
                ) : null}
              </div>
              {lastFailed && last.message ? (
                <p className="break-words text-[11px] opacity-90">{last.message}</p>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-danger/10 px-2.5 py-1.5 text-[11.5px] text-danger">
              <span className="min-w-0 break-words">{apiErrorMessage(error)}</span>
              <Button size="sm" variant="light" color="danger" className="h-6 min-w-0 shrink-0 px-2 text-[11px]" onPress={refresh}>
                {adminT('action.retry')}
              </Button>
            </div>
          ) : null}
        </div>

        {/* Footer actions */}
        <div className="flex items-center gap-2 border-t border-[var(--polaris-line-soft)] bg-[var(--polaris-well)]/45 px-4 py-2.5">
          <Button
            size="sm"
            variant="bordered"
            className="h-8 flex-1"
            startContent={<SearchCheck size={14} />}
            isLoading={updateCheck.checking}
            isDisabled={updateCheck.checking}
            onPress={() => void updateCheck.check()}
          >
            {updateCheck.checking ? adminT('versionStatus.checking') : t('commandCheckUpdate')}
          </Button>
          <Button
            size="sm"
            color="warning"
            variant={canUpgrade ? 'solid' : 'flat'}
            className="h-8 flex-1"
            startContent={<ArrowUpCircle size={14} />}
            isLoading={busy === 'upgrade'}
            isDisabled={!canUpgrade}
            onPress={() => void issue('upgrade')}
          >
            {t('commandUpgrade')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
