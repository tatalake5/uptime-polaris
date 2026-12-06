import { UnauthorizedError } from '@/api/errors';
import { useApiErrorMessage } from '@/api/useApiErrorMessage';
import { Modal } from '@/components/ui/MotionOverlays';
import { Segmented } from '@/components/ui/Segmented';
import { toast } from '@/components/ui/toast';
import {
  Button,
  Input,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Skeleton,
  Switch,
} from '@heroui/react';
import clsx from 'clsx';
import {
  AlertTriangle,
  ArrowDownToLine,
  BadgeCheck,
  Bot,
  Check,
  Database,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { themesApi } from './api';
import type { ThemeStoreItem, ThemeStoreResponse, ThemeStoreSource } from './types';

type TargetFilter = 'all' | 'monitor' | 'agent' | 'ai';

function isSafeHttpUrl(raw?: string): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function StoreCoverPlaceholder({ seed, targets }: { seed: string; targets: Array<'monitor' | 'agent' | 'ai'> }) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = hash % 360;
  const primaryTarget = targets[0] ?? 'monitor';

  return (
    <div
      aria-hidden="true"
      className="flex h-full w-full flex-col justify-between p-4"
      style={{
        background: `linear-gradient(145deg, hsl(${hue} 38% 96%), hsl(${(hue + 42) % 360} 34% 90%))`,
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: `hsl(${hue} 55% 45%)` }} />
          <span className="h-2 w-16 rounded-full bg-black/15" />
        </div>
        <span className="h-2 w-10 rounded-full bg-black/10" />
      </div>

      {primaryTarget === 'agent' ? (
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((col) => (
            <div key={col} className="flex flex-col gap-1.5 rounded-lg bg-white/80 p-2 shadow-xs">
              <span className="h-1.5 w-8 rounded-full bg-black/15" />
              <span className="h-1.5 w-full rounded-full" style={{ background: `hsl(${hue} 50% 60% / 0.55)` }} />
              <span className="h-1.5 w-2/3 rounded-full bg-emerald-500/45" />
            </div>
          ))}
        </div>
      ) : primaryTarget === 'ai' ? (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            {[0, 1].map((col) => (
              <div key={col} className="flex items-center justify-between rounded-lg bg-white/80 px-2.5 py-2 shadow-xs">
                <span className="h-1.5 w-10 rounded-full bg-black/15" />
                <span className="h-2.5 w-6 rounded-sm" style={{ background: `hsl(${hue} 52% 52% / 0.55)` }} />
              </div>
            ))}
          </div>
          <div className="h-6 rounded-lg bg-white/75 px-2.5 py-2 shadow-xs">
            <span className="block h-1.5 w-3/4 rounded-full" style={{ background: `hsl(${hue} 48% 48% / 0.45)` }} />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 rounded-lg bg-white/80 p-2.5 shadow-xs">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-2">
              <span className="h-1.5 w-10 rounded-full bg-black/15" />
              <div className="flex flex-1 gap-0.5">
                {Array.from({ length: 14 }).map((_, idx) => (
                  <span
                    key={idx}
                    className="h-3 flex-1 rounded-[2px]"
                    style={{
                      background: idx === 10 && row === 1 ? '#f59e0b99' : `hsl(${hue} 50% 48% / 0.55)`,
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CoverMedia({ item, src }: { item: ThemeStoreItem; src?: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed || !isSafeHttpUrl(src)) {
    return <StoreCoverPlaceholder seed={item.short || item.id} targets={item.targets} />;
  }

  return (
    <img
      src={src}
      alt={item.name}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover"
    />
  );
}

function TargetBadge({ target }: { target: 'monitor' | 'agent' | 'ai' }) {
  const p = useTranslations('admin.presentation');
  const Icon = target === 'monitor' ? Monitor : target === 'ai' ? Bot : Server;
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-[var(--polaris-line-soft)] bg-[var(--polaris-well)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--polaris-ink-3)]">
      <Icon size={11} aria-hidden="true" />
      <span>{p(target)}</span>
    </span>
  );
}

export function ThemeStorePanel({
  storageReady,
  r2Unavailable,
  onInstalled,
  onUnauthorized,
}: {
  storageReady: boolean;
  r2Unavailable: boolean;
  onInstalled: () => Promise<void> | void;
  onUnauthorized: () => void;
}) {
  const t = useTranslations('admin.themes');
  const p = useTranslations('admin.presentation');
  const apiErrorMessage = useApiErrorMessage();

  const [storeData, setStoreData] = useState<ThemeStoreResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [targetFilter, setTargetFilter] = useState<TargetFilter>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  const [installingId, setInstallingId] = useState<string | null>(null);
  const [activeItem, setActiveItem] = useState<ThemeStoreItem | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const reqRef = useRef(0);

  const loadStore = useCallback(
    async (refresh = false) => {
      const seq = ++reqRef.current;
      if (refresh) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await themesApi.store(refresh);
        if (seq !== reqRef.current) return;
        setStoreData(res);
        setLoadError(null);
        setActiveItem((current) =>
          current ? res.items.find((item) => item.id === current.id) ?? current : null,
        );
      } catch (error) {
        if (seq !== reqRef.current) return;
        if (error instanceof UnauthorizedError) onUnauthorized();
        else setLoadError(apiErrorMessage(error));
      } finally {
        if (seq === reqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [apiErrorMessage, onUnauthorized],
  );

  useEffect(() => {
    void loadStore(false);
    return () => {
      reqRef.current++;
    };
  }, [loadStore]);

  const canInstall = storageReady && !r2Unavailable;

  const handleInstallItem = async (item: ThemeStoreItem) => {
    if (!canInstall || installingId !== null) return;
    setInstallingId(item.id);
    try {
      await themesApi.install(item.downloadUrl, item.sha256);
      toast.success(
        item.updateAvailable
          ? t('store.updatedToast', { name: item.name, version: item.version })
          : t('store.installedToast', { name: item.name }),
      );
      await Promise.all([onInstalled(), loadStore(true)]);
    } catch (error) {
      if (error instanceof UnauthorizedError) onUnauthorized();
      else toast.error(apiErrorMessage(error), { duration: 8000 });
    } finally {
      setInstallingId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const items = storeData?.items ?? [];
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (verifiedOnly && !item.verified) return false;
      if (targetFilter !== 'all' && !item.targets.includes(targetFilter)) return false;
      if (!q) return true;
      const haystack = [
        item.name,
        item.short,
        item.author ?? '',
        item.description ?? '',
        ...(item.tags ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [storeData?.items, query, targetFilter, verifiedOnly]);

  const enabledSourceCount = useMemo(
    () => (storeData?.sources ?? []).filter((s) => s.enabled).length,
    [storeData?.sources],
  );

  const renderInstallButton = (item: ThemeStoreItem, compact = true) => {
    const isBusy = installingId === item.id;
    const isInstalledLatest = item.installed && !item.updateAvailable;

    if (isInstalledLatest) {
      return (
        <Button
          size="sm"
          variant="flat"
          className={compact ? 'h-7 px-2.5 text-[12px]' : undefined}
          startContent={<Check size={13} />}
          isDisabled
        >
          {t('store.installedBadge')}
        </Button>
      );
    }

    return (
      <Button
        size="sm"
        color="primary"
        variant={item.updateAvailable ? 'flat' : 'solid'}
        className={compact ? 'h-7 px-2.5 text-[12px] font-medium' : 'font-medium'}
        startContent={
          isBusy ? <Loader2 size={13} className="animate-spin" /> : <ArrowDownToLine size={13} />
        }
        isDisabled={!canInstall || installingId !== null}
        onPress={() => void handleInstallItem(item)}
      >
        {item.updateAvailable
          ? t('store.updateTo', { version: item.version })
          : t('store.installAction')}
      </Button>
    );
  };

  return (
    <section className="flex flex-col gap-4">
      {/* Filter Toolbar / 筛选工具栏 */}
      <div className="polaris-card flex flex-wrap items-center gap-3 p-3.5">
        <Input
          size="sm"
          variant="bordered"
          isClearable
          value={query}
          onValueChange={setQuery}
          onClear={() => setQuery('')}
          placeholder={t('store.searchPlaceholder')}
          aria-label={t('store.searchPlaceholder')}
          startContent={<Search size={14} className="text-[var(--polaris-ink-4)]" />}
          className="w-full sm:w-64"
        />

        <Segmented
          label={t('store.targetFilterLabel')}
          value={targetFilter}
          onChange={(next) => setTargetFilter(next as TargetFilter)}
          options={[
            { value: 'all', label: t('store.targetAll') },
            { value: 'monitor', label: p('monitor') },
            { value: 'agent', label: p('agent') },
            { value: 'ai', label: p('ai') },
          ]}
        />

        <Switch
          size="sm"
          isSelected={verifiedOnly}
          onValueChange={setVerifiedOnly}
          classNames={{ label: 'text-[12.5px] text-[var(--polaris-ink-2)]' }}
        >
          {t('store.verifiedOnly')}
        </Switch>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="bordered"
            className="border-[var(--polaris-line-strong)] bg-[var(--polaris-card)]"
            startContent={<Database size={14} />}
            onPress={() => setSourcesOpen(true)}
          >
            {t('store.sourcesButton')}
            {storeData ? (
              <span className="polaris-num ml-0.5 rounded-full bg-[var(--polaris-well)] px-1.5 py-0.2 text-[11px] text-[var(--polaris-ink-3)]">
                {enabledSourceCount}
              </span>
            ) : null}
          </Button>
          <Button
            size="sm"
            variant="flat"
            startContent={<RefreshCw size={14} className={refreshing ? 'animate-spin' : undefined} />}
            isDisabled={loading || refreshing}
            onPress={() => void loadStore(true)}
          >
            {t('store.refreshStore')}
          </Button>
        </div>
      </div>

      {/* Storage not ready gentle hint / 存储未就绪提示 */}
      {!canInstall ? (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-[12.5px] text-warning-800 dark:text-warning-400"
        >
          <Info size={15} className="shrink-0" />
          <span>{t('store.storageNotReadyHint')}</span>
        </div>
      ) : null}

      {/* Partial source fetch errors / 源异常温和提示 */}
      {storeData?.errors && storeData.errors.length > 0 ? (
        <div
          role="status"
          className="flex flex-col gap-1.5 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-[12.5px] text-warning-800 dark:text-warning-400"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle size={14} className="shrink-0" />
            <span>{t('store.sourceErrorsTitle', { count: storeData.errors.length })}</span>
          </div>
          <ul className="flex flex-col gap-1 pl-5 text-[12px] opacity-90">
            {storeData.errors.map((err) => (
              <li key={err.url} className="list-disc break-all">
                <span className="font-mono">{err.url}</span>: {err.error}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Fatal load error */}
      {loadError && !storeData ? (
        <div className="polaris-card flex flex-wrap items-center justify-between gap-3 p-5">
          <p role="alert" className="text-small text-danger">
            {loadError}
          </p>
          <Button size="sm" variant="flat" onPress={() => void loadStore(true)}>
            {p('retry')}
          </Button>
        </div>
      ) : null}

      {/* Loading skeleton */}
      {loading && !storeData ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="polaris-card flex flex-col gap-3 p-4">
              <Skeleton className="aspect-[16/10] w-full rounded-lg" />
              <Skeleton className="h-4 w-1/2 rounded-md" />
              <Skeleton className="h-3 w-full rounded-md" />
              <Skeleton className="h-7 w-full rounded-lg" />
            </div>
          ))}
        </div>
      ) : null}

      {/* Empty state */}
      {!loading && storeData && filteredItems.length === 0 ? (
        <div className="polaris-card flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--polaris-line)] bg-[var(--polaris-well)] text-[var(--polaris-ink-3)]">
            <Store size={20} />
          </span>
          <p className="text-[14px] font-semibold text-[var(--polaris-ink)]">
            {storeData.items.length === 0 ? t('store.emptyTitle') : t('store.emptyFilteredTitle')}
          </p>
          <p className="max-w-md text-[12.5px] text-[var(--polaris-ink-3)]">
            {storeData.items.length === 0 ? t('store.emptyHint') : t('store.emptyFilteredHint')}
          </p>
          {storeData.items.length > 0 ? (
            <Button
              size="sm"
              variant="flat"
              className="mt-1"
              onPress={() => {
                setQuery('');
                setTargetFilter('all');
                setVerifiedOnly(false);
              }}
            >
              {t('store.clearFilters')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Theme Cards Grid / 主题卡片网格 */}
      {filteredItems.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((item) => {
            const cover = item.previewImage || item.screenshots?.[0];
            return (
              <article
                key={`${item.sourceUrl}:${item.id}`}
                className="polaris-card group flex flex-col overflow-hidden transition-colors hover:border-[var(--polaris-line-strong)]"
              >
                <button
                  type="button"
                  onClick={() => setActiveItem(item)}
                  className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--polaris-line-soft)] bg-[var(--polaris-well)] text-left focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <CoverMedia item={item} src={cover} />
                  {item.verified ? (
                    <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-background/90 px-2 py-0.5 text-[11px] font-medium text-emerald-700 backdrop-blur-sm dark:text-emerald-400">
                      <BadgeCheck size={12} />
                      {t('store.verifiedBadge')}
                    </span>
                  ) : null}
                </button>

                <div className="flex flex-1 flex-col gap-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[14.5px] font-semibold text-[var(--polaris-ink)]">
                        {item.name}
                      </h3>
                      <p className="mt-0.5 truncate text-[12px] text-[var(--polaris-ink-4)]">
                        {item.author ? `${item.author} · ` : ''}
                        <span className="font-mono">{item.short}</span>
                      </p>
                    </div>
                    <span className="polaris-num shrink-0 rounded-full border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--polaris-ink-3)]">
                      v{item.version}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.targets.map((target) => (
                      <TargetBadge key={target} target={target} />
                    ))}
                  </div>

                  {item.description ? (
                    <p className="line-clamp-2 text-[12.5px] leading-5 text-[var(--polaris-ink-3)]">
                      {item.description}
                    </p>
                  ) : null}

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--polaris-line-soft)] pt-3">
                    <Button
                      size="sm"
                      variant="light"
                      className="h-7 px-2 text-[12px]"
                      onPress={() => setActiveItem(item)}
                    >
                      {t('store.viewDetail')}
                    </Button>
                    {renderInstallButton(item, true)}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {/* Theme Detail Modal / 主题详情弹窗 */}
      <ThemeDetailModal
        item={activeItem}
        onClose={() => setActiveItem(null)}
        renderAction={(item) => renderInstallButton(item, false)}
      />

      {/* Store Sources Modal / 商店源管理弹窗 */}
      <StoreSourcesModal
        open={sourcesOpen}
        initialSources={storeData?.sources ?? []}
        onClose={() => setSourcesOpen(false)}
        onSaved={async () => {
          setSourcesOpen(false);
          await loadStore(true);
        }}
        onUnauthorized={onUnauthorized}
      />
    </section>
  );
}

function ThemeDetailModal({
  item,
  onClose,
  renderAction,
}: {
  item: ThemeStoreItem | null;
  onClose: () => void;
  renderAction: (item: ThemeStoreItem) => React.ReactNode;
}) {
  const t = useTranslations('admin.themes');
  const gallery = useMemo(() => {
    if (!item) return [];
    const list: string[] = [];
    if (item.previewImage && isSafeHttpUrl(item.previewImage)) list.push(item.previewImage);
    for (const shot of item.screenshots ?? []) {
      if (isSafeHttpUrl(shot) && !list.includes(shot)) list.push(shot);
    }
    return list;
  }, [item]);

  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    setSelectedIndex(0);
  }, [item?.id]);

  if (!item) return null;

  const activeImage = gallery[selectedIndex];

  return (
    <Modal isOpen onClose={onClose} size="2xl" scrollBehavior="inside">
      <ModalContent>
        <ModalHeader className="flex flex-wrap items-center gap-2 pr-10">
          <span className="truncate">{item.name}</span>
          <span className="polaris-num rounded-full border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--polaris-ink-3)]">
            v{item.version}
          </span>
          {item.verified ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              <BadgeCheck size={12} />
              {t('store.verifiedBadge')}
            </span>
          ) : null}
        </ModalHeader>

        <ModalBody className="flex flex-col gap-4">
          {/* Main 16:10 preview */}
          <div className="aspect-[16/10] w-full overflow-hidden rounded-xl border border-[var(--polaris-line)] bg-[var(--polaris-well)]">
            <CoverMedia item={item} src={activeImage} />
          </div>

          {/* Multi-image switcher */}
          {gallery.length > 1 ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {gallery.map((src, idx) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  className={clsx(
                    'h-12 w-20 shrink-0 overflow-hidden rounded-lg border transition-colors',
                    idx === selectedIndex
                      ? 'border-primary ring-2 ring-primary/25'
                      : 'border-[var(--polaris-line)] opacity-75 hover:opacity-100',
                  )}
                >
                  <img src={src} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          ) : null}

          {/* Full description */}
          {item.description ? (
            <p className="text-[13.5px] leading-6 text-[var(--polaris-ink-2)]">
              {item.description}
            </p>
          ) : null}

          {/* Targets & tags */}
          <div className="flex flex-wrap items-center gap-1.5">
            {item.targets.map((target) => (
              <TargetBadge key={target} target={target} />
            ))}
            {(item.tags ?? []).map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-[var(--polaris-line-soft)] bg-[var(--polaris-card)] px-2 py-0.5 text-[11px] text-[var(--polaris-ink-3)]"
              >
                #{tag}
              </span>
            ))}
          </div>

          {/* Metadata & external links */}
          <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[var(--polaris-line)] bg-[var(--polaris-well)]/60 p-3.5 text-[12.5px] sm:grid-cols-2">
            <div>
              <span className="text-[var(--polaris-ink-4)]">{t('store.detailAuthor')}: </span>
              <span className="font-medium text-[var(--polaris-ink)]">{item.author || '—'}</span>
            </div>
            <div>
              <span className="text-[var(--polaris-ink-4)]">{t('store.detailId')}: </span>
              <span className="font-mono text-[var(--polaris-ink)]">{item.short}</span>
            </div>
            {item.installedVersion ? (
              <div>
                <span className="text-[var(--polaris-ink-4)]">{t('store.detailInstalledVersion')}: </span>
                <span className="font-mono text-[var(--polaris-ink)]">v{item.installedVersion}</span>
              </div>
            ) : null}
            {item.minPolarisVersion ? (
              <div>
                <span className="text-[var(--polaris-ink-4)]">{t('store.detailMinVersion')}: </span>
                <span className="font-mono text-[var(--polaris-ink)]">v{item.minPolarisVersion}</span>
              </div>
            ) : null}
            {item.updatedAt ? (
              <div>
                <span className="text-[var(--polaris-ink-4)]">{t('store.detailUpdatedAt')}: </span>
                <span className="text-[var(--polaris-ink)]">{item.updatedAt}</span>
              </div>
            ) : null}
            <div className="flex items-center gap-1.5">
              {item.sha256 ? (
                <>
                  <ShieldCheck size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span
                    className="truncate font-mono text-[11.5px] text-emerald-700 dark:text-emerald-400"
                    title={item.sha256}
                  >
                    SHA-256: {item.sha256.slice(0, 16)}…
                  </span>
                </>
              ) : (
                <span className="text-[12px] text-[var(--polaris-ink-4)]">
                  {t('store.detailNoSha256')}
                </span>
              )}
            </div>
          </div>

          {/* Homepage / Repository links */}
          {isSafeHttpUrl(item.homepage) || isSafeHttpUrl(item.repository) ? (
            <div className="flex flex-wrap items-center gap-2">
              {isSafeHttpUrl(item.homepage) ? (
                <Button
                  as="a"
                  size="sm"
                  variant="bordered"
                  href={item.homepage}
                  target="_blank"
                  rel="noopener noreferrer"
                  startContent={<Globe size={13} />}
                  endContent={<ExternalLink size={12} />}
                >
                  {t('store.detailHomepage')}
                </Button>
              ) : null}
              {isSafeHttpUrl(item.repository) ? (
                <Button
                  as="a"
                  size="sm"
                  variant="bordered"
                  href={item.repository}
                  target="_blank"
                  rel="noopener noreferrer"
                  endContent={<ExternalLink size={12} />}
                >
                  {t('store.detailRepository')}
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* Same-origin public script security notice */}
          <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-[12px] leading-5 text-warning-800 dark:text-warning-400">
            <ShieldAlert size={15} className="mt-0.5 shrink-0" />
            <span>{t('store.securityNotice')}</span>
          </div>
        </ModalBody>

        <ModalFooter>
          <Button size="sm" variant="flat" onPress={onClose}>
            {t('closeSettings')}
          </Button>
          {renderAction(item)}
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

function StoreSourcesModal({
  open,
  initialSources,
  onClose,
  onSaved,
  onUnauthorized,
}: {
  open: boolean;
  initialSources: ThemeStoreSource[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onUnauthorized: () => void;
}) {
  const t = useTranslations('admin.themes');
  const apiErrorMessage = useApiErrorMessage();

  const [draft, setDraft] = useState<ThemeStoreSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(initialSources);
    setNewName('');
    setNewUrl('');
    setAddError(null);
    let cancelled = false;
    setLoading(true);
    void themesApi
      .storeSources()
      .then((res) => {
        if (!cancelled && Array.isArray(res.sources)) setDraft(res.sources);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof UnauthorizedError) onUnauthorized();
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialSources, onUnauthorized]);

  const handleAddSource = () => {
    const trimmedUrl = newUrl.trim();
    if (!isSafeHttpUrl(trimmedUrl)) {
      setAddError(t('store.sourceUrlInvalid'));
      return;
    }
    if (draft.some((item) => item.url === trimmedUrl)) {
      setAddError(t('store.sourceUrlDuplicate'));
      return;
    }
    setDraft((current) => [
      ...current,
      {
        url: trimmedUrl,
        name: newName.trim() || undefined,
        enabled: true,
        builtin: false,
      },
    ]);
    setNewName('');
    setNewUrl('');
    setAddError(null);
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await themesApi.saveStoreSources(draft);
      toast.success(t('store.sourcesSaved'));
      await onSaved();
    } catch (error) {
      if (error instanceof UnauthorizedError) onUnauthorized();
      else toast.error(apiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      isDismissable={!saving}
      isKeyboardDismissDisabled={saving}
      hideCloseButton={saving}
      size="lg"
      scrollBehavior="inside"
    >
      <ModalContent>
        <ModalHeader className="flex items-center gap-2">
          <Database size={16} className="text-[var(--polaris-ink-3)]" />
          <span>{t('store.sourcesTitle')}</span>
        </ModalHeader>

        <ModalBody className="flex flex-col gap-4">
          <p className="text-[12.5px] text-[var(--polaris-ink-3)]">{t('store.sourcesHint')}</p>

          {loading && draft.length === 0 ? (
            <Skeleton className="h-16 rounded-xl" />
          ) : (
            <ul className="flex flex-col gap-2">
              {draft.map((source) => (
                <li
                  key={source.url}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--polaris-line)] bg-[var(--polaris-well)]/60 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[13px] font-medium text-[var(--polaris-ink)]">
                        {source.name || source.url}
                      </span>
                      {source.builtin ? (
                        <span className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.2 text-[10.5px] font-medium text-primary">
                          {t('store.builtinSourceBadge')}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11.5px] text-[var(--polaris-ink-4)]">
                      {source.url}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Switch
                      size="sm"
                      aria-label={source.name || source.url}
                      isSelected={source.enabled}
                      onValueChange={(enabled) =>
                        setDraft((current) =>
                          current.map((item) =>
                            item.url === source.url ? { ...item, enabled } : item,
                          ),
                        )
                      }
                    />
                    {!source.builtin ? (
                      <Button
                        size="sm"
                        isIconOnly
                        variant="light"
                        color="danger"
                        aria-label={t('delete')}
                        onPress={() =>
                          setDraft((current) => current.filter((item) => item.url !== source.url))
                        }
                      >
                        <Trash2 size={14} />
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Add custom source */}
          <div className="flex flex-col gap-2.5 rounded-xl border border-dashed border-[var(--polaris-line-strong)] p-3.5">
            <p className="text-[12.5px] font-medium text-[var(--polaris-ink)]">
              {t('store.addSourceTitle')}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.6fr_auto]">
              <Input
                size="sm"
                variant="bordered"
                value={newName}
                onValueChange={setNewName}
                placeholder={t('store.sourceNamePlaceholder')}
                aria-label={t('store.sourceNamePlaceholder')}
              />
              <Input
                size="sm"
                variant="bordered"
                type="url"
                value={newUrl}
                onValueChange={(val) => {
                  setNewUrl(val);
                  if (addError) setAddError(null);
                }}
                placeholder="https://example.com/themes.json"
                aria-label={t('store.sourceUrlPlaceholder')}
              />
              <Button
                size="sm"
                variant="flat"
                startContent={<Plus size={14} />}
                onPress={handleAddSource}
              >
                {t('store.addSourceAction')}
              </Button>
            </div>
            {addError ? (
              <p role="alert" className="text-[12px] text-danger">
                {addError}
              </p>
            ) : null}
          </div>
        </ModalBody>

        <ModalFooter>
          <Button size="sm" variant="flat" isDisabled={saving} onPress={onClose}>
            {t('cancel')}
          </Button>
          <Button
            size="sm"
            color="primary"
            isLoading={saving}
            onPress={() => void handleSave()}
          >
            {t('store.saveSources')}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
