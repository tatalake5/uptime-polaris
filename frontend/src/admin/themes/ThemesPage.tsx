import { useMotionList } from '@/lib/useMotionList';
import { useBackendCapabilities } from '@/api/backend';
import { Modal } from '@/components/ui/MotionOverlays';
import { Segmented } from '@/components/ui/Segmented';
import { UnauthorizedError } from '@/api/errors';
import { useApiErrorMessage } from '@/api/useApiErrorMessage';
import { Button, Input, ModalBody, ModalContent, ModalFooter, ModalHeader, Skeleton } from '@heroui/react';
import clsx from 'clsx';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  Check,
  Eye,
  FileArchive,
  Layers,
  Loader2,
  Monitor,
  Package,
  Plus,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from '@/components/ui/toast';
import { useTranslations } from 'use-intl';
import { Panel } from '../components/Panel';
import { AdminPage } from '../layout/AdminPage';
import { themesApi } from './api';
import { ThemePreviewFrame } from './ThemePreviewFrame';
import { PageThemes } from './PageThemes';
import { ThemeStorePanel } from './ThemeStorePanel';
import { mutate } from 'swr';
import {
  PRESENTATION_KEY,
  updatePresentation,
  usePresentation,
} from '../settings/presentation-api';
import type { PageKind, PageTheme } from '../../../../shared/presentation';
import type { InstalledTheme, ThemePreview } from './types';

/** 管理全站视觉布局、已安装主题及其安装、预览和版本操作。 / Manage site visual layouts, installed themes, installation, previews, and versions. */
export function ThemesPage() {
  const backend = useBackendCapabilities();
  const versions = useMotionList<HTMLUListElement>();
  const t = useTranslations('admin.themes');
  const apiErrorMessage = useApiErrorMessage();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: 'installed' | 'store' =
    searchParams.get('tab') === 'store' && !searchParams.get('editor') ? 'store' : 'installed';
  const setActiveTab = (next: 'installed' | 'store') => {
    const params = new URLSearchParams(searchParams);
    if (next === 'store') params.set('tab', 'store');
    else params.delete('tab');
    setSearchParams(params, { replace: true });
  };
  const [themes, setThemes] = useState<InstalledTheme[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [checkingStorage, setCheckingStorage] = useState(false);
  const loadRequest = useRef(0);
  const [installModalMode, setInstallModalMode] = useState<'url' | 'zip' | null>(null);
  const [editorTrigger, setEditorTrigger] = useState(0);
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<ThemePreview | null>(null);
  const previewRequest = useRef(0);
  const [previewBusy, setPreviewBusy] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<InstalledTheme | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const removing = useRef(false);
  const presentation = usePresentation();
  const p = useTranslations('admin.presentation');
  const r2Unavailable = backend.data?.runtime === 'worker' &&
    (backend.data.themes.installationAvailable === false || (themes !== null && !storageReady));

  async function applyTheme(kind: PageKind, selection: PageTheme | null) {
    if (busy !== null || checkingStorage || (selection && (!storageReady || r2Unavailable))) return;
    setBusy(
      selection
        ? 'apply:' +
            selection.short +
            ':' +
            selection.version +
            ':' +
            selection.theme
        : 'reset:' + kind,
    );
    try {
      await updatePresentation((config) => ({
        ...config,
        pages: {
          ...config.pages,
          [kind]: { theme: selection, themeOptions: {} },
        },
      }));
      toast.success(
        t(selection ? 'appliedToast' : 'restoredToast', { page: p(kind) }),
      );
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const login = useCallback(
    () =>
      navigate('/login', { replace: true, state: { from: '/admin/themes' } }),
    [navigate],
  );
  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    try {
      const result = await themesApi.list();
      if (request !== loadRequest.current) return;
      setThemes(result.themes);
      setStorageReady(result.storageReady);
      setLoadError(null);
    } catch (error) {
      if (request !== loadRequest.current) return;
      if (error instanceof UnauthorizedError) login();
      else setLoadError(apiErrorMessage(error));
    }
  }, [apiErrorMessage, login]);

  useEffect(() => {
    void load();
    return () => { loadRequest.current++; };
  }, [load]);

  async function checkStorage() {
    if (checkingStorage || busy !== null) return;
    setCheckingStorage(true);
    try {
      const [capabilities] = await Promise.allSettled([backend.mutate(), load()]);
      if (capabilities.status === 'rejected') setLoadError(apiErrorMessage(capabilities.reason));
    } finally {
      setCheckingStorage(false);
    }
  }

  const install = async (action: () => Promise<unknown>) => {
    if (!storageReady || r2Unavailable || checkingStorage) return;
    setBusy('install');
    try {
      await action();
      setUrl('');
      setFile(null);
      setInstallModalMode(null);
      await Promise.all([load(), mutate(PRESENTATION_KEY)]);
      toast.success(t('installDone'));
    } catch (error) {
      if (error instanceof UnauthorizedError) login();
      else toast.error(apiErrorMessage(error), { duration: 8000 });
    } finally {
      setBusy(null);
    }
  };

  const updateTheme = async (theme: InstalledTheme) => {
    if (!storageReady || r2Unavailable || checkingStorage) return;
    setBusy(`update:${theme.short}`);
    try {
      const result = await themesApi.updateCheck(theme.short);
      if (!result.available) {
        toast.info(t('noUpdate'));
        return;
      }
      await themesApi.install(theme.sourceUrl!);
      await Promise.all([load(), mutate(PRESENTATION_KEY)]);
      toast.success(t('updateInstalled'));
    } catch (error) {
      if (error instanceof UnauthorizedError) login();
      else toast.error(apiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  async function openPreview(short: string, versionKey: string, theme: string) {
    if (!storageReady || r2Unavailable || checkingStorage) return;
    const request = ++previewRequest.current;
    setPreviewBusy(`${short}:${versionKey}:${theme}`);
    try {
      const result = await themesApi.preview(short, versionKey, theme);
      if (request === previewRequest.current) setPreview(result);
    } catch (error) {
      if (request !== previewRequest.current) return;
      if (error instanceof UnauthorizedError) login();
      else toast.error(apiErrorMessage(error));
    } finally {
      if (request === previewRequest.current) setPreviewBusy(null);
    }
  }

  async function deleteTheme() {
    if (!pendingDelete || busy !== null || removing.current) return;
    removing.current = true;
    setBusy(`delete:${pendingDelete.short}`);
    setDeleteError(null);
    try {
      await themesApi.remove(pendingDelete.short);
      await mutate(PRESENTATION_KEY);
      setThemes(
        (current) =>
          current?.filter((theme) => theme.short !== pendingDelete.short) ??
          null,
      );
      setPendingDelete(null);
      previewRequest.current++;
      setPreviewBusy(null);
      setPreview(null);
      await load();
      toast.success(t('deleted'));
    } catch (error) {
      if (error instanceof UnauthorizedError) login();
      else {
        setDeleteError(apiErrorMessage(error));
        await load();
      }
    } finally {
      removing.current = false;
      setBusy(null);
    }
  }

  const canInstall = storageReady && !r2Unavailable && !checkingStorage && busy === null;

  return (
    <AdminPage
      title={t('title')}
      description={t('studio.subtitle')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="light"
            isIconOnly={!r2Unavailable}
            aria-label={t(r2Unavailable ? 'checkStorage' : 'refresh')}
            startContent={<RefreshCw size={14} />}
            isLoading={checkingStorage}
            isDisabled={busy !== null}
            onPress={() => void checkStorage()}
          >
            {r2Unavailable ? t('checkStorage') : null}
          </Button>
          {!r2Unavailable ? (
            <Button
              size="sm"
              variant="bordered"
              className="border-[var(--polaris-line-strong)] bg-[var(--polaris-card)]"
              startContent={<Plus size={14} />}
              isDisabled={!canInstall}
              onPress={() => setInstallModalMode('url')}
            >
              {t('studio.installTheme')}
            </Button>
          ) : null}
          <Button
            size="sm"
            color="primary"
            startContent={<SlidersHorizontal size={14} />}
            isDisabled={busy !== null}
            onPress={() => {
              if (activeTab !== 'installed') setActiveTab('installed');
              setEditorTrigger((n) => n + 1);
            }}
          >
            {t('studio.openEditor')}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label={t('title')}
            value={activeTab}
            onChange={(next) => setActiveTab(next as 'installed' | 'store')}
            options={[
              { value: 'installed', label: t('store.tabInstalled') },
              { value: 'store', label: t('store.tabStore') },
            ]}
          />
        </div>

        {loadError ? (
          <Panel>
            <p role="alert" className="text-small text-danger">
              {loadError}
            </p>
          </Panel>
        ) : null}

        {r2Unavailable ? (
          <div role="status" className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-small text-warning-800 dark:text-warning-400">
            <Package size={16} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="font-medium">{t('storageUnavailableTitle')}</p>
              <p className="mt-0.5 text-[12.5px] opacity-90">{t('storageUnavailable')}</p>
            </div>
          </div>
        ) : !storageReady && themes !== null && backend.data?.themes.storage === 'filesystem' ? (
          <div role="status" className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-small text-warning-700">
            {t('storageUnavailableFilesystem')}
          </div>
        ) : null}

        {activeTab === 'store' ? (
          <ThemeStorePanel
            storageReady={storageReady}
            r2Unavailable={r2Unavailable}
            onInstalled={async () => {
              await Promise.all([load(), mutate(PRESENTATION_KEY)]);
            }}
            onUnauthorized={login}
          />
        ) : (
          <>
        {themes ? (
          <PageThemes
            themes={r2Unavailable ? [] : themes}
            busy={busy !== null || checkingStorage}
            editorTrigger={editorTrigger}
            onReset={(kind) => void applyTheme(kind, null)}
            onPreview={(short, version, theme) =>
              void openPreview(short, version, theme)
            }
          />
        ) : (
          <Skeleton className="h-56 rounded-xl" />
        )}

        {/* Installed Theme Library / 主题库 */}
        {!r2Unavailable || (themes?.length ?? 0) > 0 ? (
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="flex items-center gap-2 text-[14px] font-semibold text-[var(--polaris-ink)]">
                  <Layers size={15} className="text-[var(--polaris-ink-3)]" />
                  {t('installedTitle')}
                </h2>
                {themes ? (
                  <span className="polaris-num rounded-full border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2 py-0.5 text-[11px] font-medium text-[var(--polaris-ink-3)]">
                    {themes.length}
                  </span>
                ) : null}
              </div>
              <span className="text-[12px] text-[var(--polaris-ink-4)]">
                {t('installedHint')}
              </span>
            </div>

            {themes === null && loadError ? null : themes === null ? (
              <Panel padded={false}>
                <div className="flex flex-col gap-2 p-4">
                  <Skeleton className="h-24 rounded-xl" />
                </div>
              </Panel>
            ) : themes.length === 0 ? (
              <Panel padded={false}>
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--polaris-line)] bg-[var(--polaris-well)] text-[var(--polaris-ink-3)]">
                      <Package size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium text-[var(--polaris-ink)]">
                        {t('empty')}
                      </p>
                      <p className="mt-0.5 text-[12px] text-[var(--polaris-ink-3)]">
                        {t('installHint')}
                      </p>
                    </div>
                  </div>
                  {!r2Unavailable ? (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="bordered"
                        className="border-[var(--polaris-line-strong)] bg-[var(--polaris-card)]"
                        startContent={<ArrowDownToLine size={14} />}
                        isDisabled={!canInstall}
                        onPress={() => setInstallModalMode('url')}
                      >
                        {t('installTitle')}
                      </Button>
                      <Button
                        size="sm"
                        variant="flat"
                        startContent={<ArrowUpFromLine size={14} />}
                        isDisabled={!canInstall}
                        onPress={() => setInstallModalMode('zip')}
                      >
                        {t('studio.uploadTheme')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </Panel>
            ) : (
              <ul
                ref={versions}
                className={clsx(
                  'grid grid-cols-1 gap-4',
                  themes.length > 1 && '2xl:grid-cols-2',
                )}
              >
                {themes.map((theme) => (
                  <ThemeCard
                    key={theme.id}
                    theme={theme}
                    storageReady={storageReady && !r2Unavailable}
                    presentation={presentation.data}
                    busy={busy ?? (checkingStorage ? 'refresh' : null)}
                    previewBusy={previewBusy}
                    openPreview={openPreview}
                    applyTheme={applyTheme}
                    updateTheme={updateTheme}
                    onDelete={(item) => {
                      setDeleteError(null);
                      setPendingDelete(item);
                    }}
                  />
                ))}
              </ul>
            )}
          </section>
        ) : null}
          </>
        )}
      </div>

      {/* Install Theme Modal / 安装主题弹窗 */}
      <Modal
        isOpen={installModalMode !== null}
        onClose={() => {
          if (busy !== 'install') setInstallModalMode(null);
        }}
        isDismissable={busy !== 'install'}
        isKeyboardDismissDisabled={busy === 'install'}
        hideCloseButton={busy === 'install'}
        size="md"
      >
        <ModalContent>
          <ModalHeader className="flex items-center gap-2">
            <Package size={16} className="text-[var(--polaris-ink-3)]" />
            <span>{t('studio.installTheme')}</span>
          </ModalHeader>
          <ModalBody className="flex flex-col gap-4">
            <Segmented
              className="w-full justify-center"
              label={t('studio.installTheme')}
              value={installModalMode ?? 'url'}
              onChange={(next) => setInstallModalMode(next as 'url' | 'zip')}
              options={[
                { value: 'url', label: t('installTitle') },
                { value: 'zip', label: t('studio.uploadTheme') },
              ]}
            />
            {installModalMode === 'url' ? (
              <div className="flex flex-col gap-2">
                <Input
                  autoFocus
                  size="sm"
                  type="url"
                  variant="bordered"
                  label={t('urlLabel')}
                  value={url}
                  onValueChange={setUrl}
                  placeholder="https://example.com/theme.zip"
                  isDisabled={!storageReady || busy !== null || checkingStorage}
                  startContent={<ArrowDownToLine className="shrink-0 text-default-400" size={14} />}
                />
                <p className="text-[12px] text-[var(--polaris-ink-3)]">{t('installHint')}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <ZipDropZone
                  file={file}
                  disabled={!storageReady || busy !== null || checkingStorage}
                  onFile={setFile}
                />
                <p className="text-[12px] text-[var(--polaris-ink-3)]">{t('installHint')}</p>
              </div>
            )}
          </ModalBody>
          <ModalFooter>
            <Button
              size="sm"
              variant="flat"
              isDisabled={busy === 'install'}
              onPress={() => setInstallModalMode(null)}
            >
              {t('cancel')}
            </Button>
            {installModalMode === 'url' ? (
              <Button
                size="sm"
                color="primary"
                startContent={busy === 'install' ? <Loader2 className="animate-spin" size={14} /> : <ArrowDownToLine size={14} />}
                isDisabled={!storageReady || !url.trim() || busy !== null || checkingStorage}
                onPress={() => void install(() => themesApi.install(url.trim()))}
              >
                {t('installUrl')}
              </Button>
            ) : (
              <Button
                size="sm"
                color="primary"
                startContent={busy === 'install' ? <Loader2 className="animate-spin" size={14} /> : <ArrowUpFromLine size={14} />}
                isDisabled={!storageReady || !file || busy !== null || checkingStorage}
                onPress={() => file && void install(() => themesApi.upload(file))}
              >
                {t('uploadZip')}
              </Button>
            )}
          </ModalFooter>
        </ModalContent>
      </Modal>

      {preview ? (
        <ThemePreviewFrame preview={preview} onClose={() => { previewRequest.current++; setPreviewBusy(null); setPreview(null); }} />
      ) : null}

      <Modal
        isOpen={pendingDelete !== null}
        onClose={() => {
          if (!removing.current) setPendingDelete(null);
        }}
        isDismissable={busy === null}
        isKeyboardDismissDisabled={busy !== null}
        hideCloseButton={busy !== null}
        size="md"
        scrollBehavior="inside"
      >
        <ModalContent>
          <ModalHeader className="break-words">
            {t('deleteTitle', { name: pendingDelete?.name ?? '' })}
          </ModalHeader>
          <ModalBody>
            <p className="text-small text-default-600">
              {t('deleteDescription')}
            </p>
            <p className="text-small text-warning-700">
              {t('deletePageReferences')}
            </p>
            {deleteError ? (
              <p role="alert" className="text-small text-danger">
                {deleteError}
              </p>
            ) : null}
          </ModalBody>
          <ModalFooter>
            <Button
              variant="flat"
              autoFocus
              isDisabled={busy !== null}
              onPress={() => setPendingDelete(null)}
            >
              {t('cancel')}
            </Button>
            <Button
              color="danger"
              isDisabled={busy !== null}
              isLoading={busy === `delete:${pendingDelete?.short}`}
              onPress={() => void deleteTheme()}
            >
              {t('delete')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </AdminPage>
  );
}

/** A dropped file is usable only as a single ZIP package. / 拖入的文件仅接受单个 ZIP 包。 */
function isZipFile(file: File) {
  const type = file.type.toLowerCase();
  return /\.zip$/i.test(file.name) && (!type || type.includes('zip'));
}

function ZipDropZone({ file, disabled, onFile }: {
  file: File | null;
  disabled: boolean;
  onFile: (file: File | null) => void;
}) {
  const t = useTranslations('admin.themes');
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState(false);
  const active = dragging && !disabled;

  return (
    <label
      aria-disabled={disabled}
      onDragEnter={(event) => {
        event.preventDefault();
        if (disabled) return;
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      }}
      onDragLeave={() => {
        if (disabled) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        if (disabled) return;
        const files = event.dataTransfer.files;
        if (files.length !== 1 || !isZipFile(files[0])) {
          setRejected(true);
          return;
        }
        setRejected(false);
        onFile(files[0]);
      }}
      className={clsx(
        'flex min-h-20 min-w-0 flex-1 items-center gap-3 rounded-xl border border-dashed px-4 py-3.5 transition-colors',
        disabled
          ? 'cursor-not-allowed border-[var(--polaris-line-strong)] bg-[var(--polaris-well)] opacity-60'
          : active
            ? 'cursor-copy border-primary bg-primary/[0.06] ring-2 ring-primary/20'
            : rejected
              ? 'cursor-pointer border-danger/50 bg-[var(--polaris-well)] hover:border-primary/50 hover:bg-primary/[0.04]'
              : 'cursor-pointer border-[var(--polaris-line-strong)] bg-[var(--polaris-well)] hover:border-primary/50 hover:bg-primary/[0.04]',
      )}
    >
      <FileArchive size={18} className="shrink-0 text-default-400" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-tiny font-medium">
          {file ? file.name : t('dropHint')}
        </span>
        {rejected ? (
          <span role="alert" className="block text-[11px] text-danger">
            {t('dropInvalid')}
          </span>
        ) : (
          <span className="block text-[11px] text-default-400">
            application/zip
          </span>
        )}
      </span>
      <input
        type="file"
        accept=".zip,application/zip"
        aria-label={t('uploadLabel')}
        disabled={disabled}
        onChange={(event) => {
          setRejected(false);
          onFile(event.currentTarget.files?.[0] ?? null);
        }}
        className="sr-only"
      />
    </label>
  );
}

function ThemeThumb({ seed }: { seed: string }) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++)
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = hash % 360;
  return (
    <div
      aria-hidden="true"
      className="flex h-12 w-16 shrink-0 flex-col justify-between overflow-hidden rounded-lg p-1.5 ring-1 ring-[var(--polaris-line)]"
      style={{
        background: `linear-gradient(155deg, hsl(${hue} 42% 97%), hsl(${(hue + 38) % 360} 36% 91%))`,
      }}
    >
      <span
        className="h-1.5 w-7 rounded-full"
        style={{ background: `hsl(${hue} 48% 42%)` }}
      />
      <span className="flex flex-col gap-1">
        {[0, 1].map((row) => (
          <span key={row} className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/90" />
            <span className="h-1 flex-1 rounded-full bg-white/85" />
          </span>
        ))}
      </span>
    </div>
  );
}

function ThemeCard({ theme, storageReady, presentation, busy, previewBusy, openPreview, applyTheme, updateTheme, onDelete }: {
  theme: InstalledTheme;
  storageReady: boolean;
  presentation: ReturnType<typeof usePresentation>['data'];
  busy: string | null;
  previewBusy: string | null;
  openPreview: (short: string, version: string, definition: string) => Promise<void>;
  applyTheme: (kind: PageKind, selection: PageTheme | null) => Promise<void>;
  updateTheme: (theme: InstalledTheme) => Promise<void>;
  onDelete: (theme: InstalledTheme) => void;
}) {
  const t = useTranslations('admin.themes');
  const multiVersion = theme.versions.length > 1;
  const variants = theme.versions
    .flatMap((version) => version.themes.map((definition) => ({ version, definition })))
    .filter(({ definition }) =>
      definition.target === 'monitor' ||
      (definition.target === 'ai' ? presentation?.config.aiEnabled : presentation?.config.agentEnabled),
    );
  const variantGridCols =
    variants.length <= 1
      ? 'grid-cols-1'
      : variants.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <li className="polaris-card flex flex-col gap-4 p-4 sm:p-5">
      {/* Header row: theme identity + package actions / 顶部：主题信息与包级操作 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <ThemeThumb seed={theme.short} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-[15px] font-semibold text-[var(--polaris-ink)]">
                {theme.name}
              </h3>
              <span className="polaris-num shrink-0 rounded-full border border-[var(--polaris-line)] bg-[var(--polaris-well)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--polaris-ink-3)]">
                v{theme.version}
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[11.5px] text-[var(--polaris-ink-4)]">
              {theme.short}
              {theme.author ? ` · ${theme.author}` : ''}
            </p>
            {!theme.supported ? (
              <p className="mt-1 text-tiny text-warning-700">
                {t('unsupported')}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {theme.sourceUrl ? (
            <Button
              size="sm"
              variant="flat"
              className="h-7 px-2.5 text-[12px]"
              isDisabled={!storageReady || busy !== null}
              isLoading={busy === `update:${theme.short}`}
              onPress={() => void updateTheme(theme)}
            >
              {t('checkUpdate')}
            </Button>
          ) : null}
          <Button
            size="sm"
            color="danger"
            variant="light"
            className="h-7 px-2.5 text-[12px]"
            startContent={<Trash2 size={13} />}
            aria-label={t('deleteTitle', { name: theme.name })}
            isDisabled={busy !== null}
            onPress={() => onDelete(theme)}
          >
            {t('delete')}
          </Button>
        </div>
      </div>

      {/* Variant targets grid / 适配页面变体卡片区 */}
      {variants.length > 0 ? (
        <div
          className={clsx(
            'grid gap-2.5 border-t border-[var(--polaris-line-soft)] pt-3.5',
            variantGridCols,
          )}
        >
          {variants.map(({ version, definition }) => (
            <VersionRow
              key={`${version.versionKey}:${definition.id}`}
              theme={theme}
              version={version}
              definition={definition}
              showVersion={multiVersion}
              storageReady={storageReady}
              presentation={presentation}
              busy={busy}
              previewBusy={previewBusy}
              openPreview={openPreview}
              applyTheme={applyTheme}
            />
          ))}
        </div>
      ) : null}
    </li>
  );
}

function VersionRow({ theme, version, definition, showVersion, storageReady, presentation, busy, previewBusy, openPreview, applyTheme }: {
  theme: InstalledTheme;
  version: InstalledTheme['versions'][number];
  definition: InstalledTheme['versions'][number]['themes'][number];
  showVersion: boolean;
  storageReady: boolean;
  presentation: ReturnType<typeof usePresentation>['data'];
  busy: string | null;
  previewBusy: string | null;
  openPreview: (short: string, version: string, definition: string) => Promise<void>;
  applyTheme: (kind: PageKind, selection: PageTheme | null) => Promise<void>;
}) {
  const t = useTranslations('admin.themes');
  const p = useTranslations('admin.presentation');

  const active = presentation?.config.pages[definition.target].theme;
  const selected =
    active?.short === theme.short &&
    active.version === version.versionKey &&
    active.theme === definition.id;
  const canApply =
    definition.target === 'monitor' ||
    (definition.target === 'ai' ? presentation?.config.aiEnabled : presentation?.config.agentEnabled);
  if (!canApply) return null;

  const TargetIcon =
    definition.target === 'monitor' ? Monitor : definition.target === 'ai' ? Bot : Server;
  const trimmedName = definition.name.startsWith(`${theme.name} · `)
    ? definition.name.slice(theme.name.length + 3)
    : definition.name;

  return (
    <div
      className={clsx(
        'flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition-colors',
        selected
          ? 'border-primary/40 bg-primary/[0.04]'
          : 'border-[var(--polaris-line)] bg-[var(--polaris-well)]/70 hover:border-[var(--polaris-line-strong)]',
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--polaris-line-soft)] bg-[var(--polaris-card)] text-[var(--polaris-ink-3)]">
          <TargetIcon size={14} />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-[var(--polaris-ink)]" title={definition.name}>
            {p(definition.target)}
          </p>
          <p className="truncate text-[11.5px] text-[var(--polaris-ink-4)]" title={version.versionKey}>
            {trimmedName}
            {showVersion ? ` · v${version.version}` : ''}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <Button
          size="sm"
          isIconOnly
          variant="light"
          className="h-7 w-7 min-w-7"
          aria-label={t('previewVersion')}
          isDisabled={busy !== null || !storageReady || !definition.available}
          isLoading={previewBusy === `${theme.short}:${version.versionKey}:${definition.id}`}
          onPress={() => void openPreview(theme.short, version.versionKey, definition.id)}
        >
          <Eye size={14} />
        </Button>
        <Button
          size="sm"
          variant={selected ? 'flat' : 'bordered'}
          color={selected ? 'primary' : 'default'}
          className={clsx(
            'h-7 px-2.5 text-[12px] font-medium',
            !selected && 'border-[var(--polaris-line-strong)] bg-[var(--polaris-card)]',
          )}
          isDisabled={
            busy !== null ||
            !storageReady ||
            !definition.available ||
            !presentation ||
            selected
          }
          isLoading={busy === `apply:${theme.short}:${version.versionKey}:${definition.id}`}
          onPress={() =>
            void applyTheme(definition.target, {
              short: theme.short,
              version: version.versionKey,
              theme: definition.id,
            })
          }
        >
          {selected ? (
            <>
              <Check size={13} />
              {t('applied')}
            </>
          ) : (
            t('apply')
          )}
        </Button>
      </div>
    </div>
  );
}
