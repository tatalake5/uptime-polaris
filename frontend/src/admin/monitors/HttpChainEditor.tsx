import { MotionDisclosure } from '@/components/ui/MotionDisclosure';
import { Select } from '@/components/ui/MotionOverlays';
import { Button, Input, SelectItem, Switch, Textarea } from '@heroui/react';
import clsx from 'clsx';
import {
  ArrowDown,
  ArrowUp,
  Braces,
  ChevronDown,
  FileCode2,
  ListFilter,
  Lock,
  Plus,
  Trash2,
  Workflow,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import {
  HTTP_CHAIN_MAX_STEPS,
  HTTP_CHAIN_METHODS,
  HTTP_CHAIN_MIN_STEPS,
  addStepDraft,
  availableVariablesBeforeStep,
  createEmptyExtractRow,
  createEmptyHeaderRow,
  methodSupportsBody,
  moveStepDraft,
  removeStepDraft,
  type AvailableChainVariable,
  type HttpChainDraft,
  type HttpChainExtractRow,
  type HttpChainHeaderRow,
  type HttpChainMethod,
  type HttpChainStepDraft,
} from './http-chain';

interface Props {
  draft: HttpChainDraft;
  disabled?: boolean;
  errorMessage?: string | null;
  onChange: (next: HttpChainDraft) => void;
}

export function HttpChainEditor({ draft, disabled, errorMessage, onChange }: Props) {
  const t = useTranslations('admin');

  const updateSteps = (steps: HttpChainStepDraft[]) => onChange({ ...draft, steps });
  const patchStep = (index: number, patch: Partial<HttpChainStepDraft>) => {
    updateSteps(draft.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)));
  };

  return (
    <div className="flex flex-col gap-3 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Workflow size={15} className="text-[var(--polaris-ink-3)]" aria-hidden="true" />
          <span className="text-small font-medium text-[var(--polaris-ink)]">
            {t('form.httpChain.stepsTitle', { count: draft.steps.length, max: HTTP_CHAIN_MAX_STEPS })}
          </span>
        </div>
        <Button
          size="sm"
          variant="flat"
          startContent={<Plus size={14} />}
          isDisabled={disabled || draft.steps.length >= HTTP_CHAIN_MAX_STEPS}
          onPress={() => updateSteps(addStepDraft(draft.steps))}
        >
          {t('form.httpChain.addStep')}
        </Button>
      </div>

      <p className="text-tiny text-default-500">{t('form.httpChain.memoryHint')}</p>

      <div className="flex flex-col gap-3">
        {draft.steps.map((step, index) => (
          <HttpChainStepCard
            key={step.id}
            step={step}
            index={index}
            total={draft.steps.length}
            availableVars={availableVariablesBeforeStep(draft.steps, index)}
            disabled={disabled}
            onPatch={(patch) => patchStep(index, patch)}
            onMoveUp={() => updateSteps(moveStepDraft(draft.steps, index, -1))}
            onMoveDown={() => updateSteps(moveStepDraft(draft.steps, index, 1))}
            onRemove={() => updateSteps(removeStepDraft(draft.steps, index))}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Input
          size="sm"
          type="number"
          variant="bordered"
          min={100}
          max={60000}
          label={t('form.httpChain.stepTimeout')}
          placeholder="10000"
          description={t('form.httpChain.stepTimeoutHint')}
          value={draft.stepTimeoutMs}
          isDisabled={disabled}
          onValueChange={(stepTimeoutMs) => onChange({ ...draft, stepTimeoutMs })}
        />
        <Input
          size="sm"
          type="number"
          variant="bordered"
          min={1}
          max={120000}
          label={t('form.httpChain.maxLatency')}
          placeholder="3000"
          description={t('form.httpChain.maxLatencyHint')}
          value={draft.maxLatencyMs}
          isDisabled={disabled}
          onValueChange={(maxLatencyMs) => onChange({ ...draft, maxLatencyMs })}
        />
      </div>

      {errorMessage ? (
        <p role="alert" className="rounded-medium border border-danger/20 bg-danger/10 px-3 py-2 text-tiny text-danger">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}

function HttpChainStepCard({
  step,
  index,
  total,
  availableVars,
  disabled,
  onPatch,
  onMoveUp,
  onMoveDown,
  onRemove,
}: {
  step: HttpChainStepDraft;
  index: number;
  total: number;
  availableVars: AvailableChainVariable[];
  disabled?: boolean;
  onPatch: (patch: Partial<HttpChainStepDraft>) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations('admin');
  const [headersOpen, setHeadersOpen] = useState(() => step.headers.length > 0);
  const [bodyOpen, setBodyOpen] = useState(() => step.body.length > 0);
  const [extractOpen, setExtractOpen] = useState(() => step.extract.length > 0);

  const supportsBody = methodSupportsBody(step.method);
  const canDelete = total > HTTP_CHAIN_MIN_STEPS;

  const updateHeader = (rowIndex: number, patch: Partial<HttpChainHeaderRow>) => {
    onPatch({
      headers: step.headers.map((row, i) => (i === rowIndex ? { ...row, ...patch } : row)),
    });
  };
  const removeHeader = (rowIndex: number) => {
    onPatch({ headers: step.headers.filter((_, i) => i !== rowIndex) });
  };
  const addHeader = () => {
    setHeadersOpen(true);
    onPatch({ headers: [...step.headers, createEmptyHeaderRow()] });
  };

  const updateExtract = (rowIndex: number, patch: Partial<HttpChainExtractRow>) => {
    onPatch({
      extract: step.extract.map((row, i) => (i === rowIndex ? { ...row, ...patch } : row)),
    });
  };
  const removeExtract = (rowIndex: number) => {
    onPatch({ extract: step.extract.filter((_, i) => i !== rowIndex) });
  };
  const addExtract = () => {
    setExtractOpen(true);
    onPatch({ extract: [...step.extract, createEmptyExtractRow()] });
  };

  return (
    <div className="polaris-well flex flex-col gap-3 rounded-xl p-3.5">
      {/* Header row: step badge, optional step name, reorder/delete actions */}
      <div className="flex items-center gap-2">
        <span className="polaris-num inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-[var(--polaris-active)] px-1.5 text-[11.5px] font-semibold text-[var(--polaris-ink-2)]">
          #{index + 1}
        </span>
        <Input
          size="sm"
          variant="bordered"
          aria-label={t('form.httpChain.stepNameLabel', { n: index + 1 })}
          placeholder={t('form.httpChain.stepNamePlaceholder')}
          value={step.name}
          isDisabled={disabled}
          className="flex-1"
          onValueChange={(name) => onPatch({ name })}
        />
        <div className="flex shrink-0 items-center gap-1">
          <Button
            isIconOnly
            size="sm"
            variant="light"
            className="h-8 w-8 min-w-8 text-[var(--polaris-ink-3)]"
            aria-label={t('form.httpChain.moveUp')}
            isDisabled={disabled || index === 0}
            onPress={onMoveUp}
          >
            <ArrowUp size={14} />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="light"
            className="h-8 w-8 min-w-8 text-[var(--polaris-ink-3)]"
            aria-label={t('form.httpChain.moveDown')}
            isDisabled={disabled || index === total - 1}
            onPress={onMoveDown}
          >
            <ArrowDown size={14} />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="light"
            color="danger"
            className="h-8 w-8 min-w-8"
            aria-label={t('form.httpChain.removeStep')}
            isDisabled={disabled || !canDelete}
            onPress={onRemove}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      </div>

      {/* Core row: Method + URL */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Select
          size="sm"
          variant="bordered"
          aria-label={t('form.httpChain.method')}
          className="w-full shrink-0 sm:w-28"
          classNames={{ trigger: 'h-8 min-h-8' }}
          selectedKeys={[step.method]}
          disallowEmptySelection
          isDisabled={disabled}
          onChange={(e) => {
            const method = e.target.value as HttpChainMethod;
            if (!(HTTP_CHAIN_METHODS as readonly string[]).includes(method)) return;
            onPatch({ method, ...(methodSupportsBody(method) ? {} : { body: '' }) });
          }}
        >
          {HTTP_CHAIN_METHODS.map((method) => (
            <SelectItem key={method} textValue={method}>
              {method}
            </SelectItem>
          ))}
        </Select>
        <Input
          size="sm"
          variant="bordered"
          aria-label={t('form.httpChain.url')}
          placeholder={t('form.httpChain.urlPlaceholder')}
          value={step.url}
          isDisabled={disabled}
          className="flex-1"
          classNames={{ inputWrapper: 'h-8 min-h-8' }}
          onValueChange={(url) => onPatch({ url })}
        />
      </div>

      {/* Available variables tag strip from previous steps */}
      {availableVars.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--polaris-ink-3)]">
          <span className="shrink-0">{t('form.httpChain.availableVars')}</span>
          {availableVars.map((v) => (
            <span
              key={v.name}
              className="inline-flex h-5 items-center gap-1 rounded-md border border-[var(--polaris-line)] bg-[var(--polaris-card)] px-1.5 font-mono text-[11px] text-[var(--polaris-ink-2)]"
            >
              {v.secret ? <Lock size={10} className="text-[var(--polaris-ink-4)]" aria-hidden="true" /> : null}
              {`{{${v.name}}}`}
            </span>
          ))}
        </div>
      ) : null}

      {/* Validation row: Expected status + Optional keyword */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Input
          size="sm"
          variant="bordered"
          label={t('form.httpChain.expectedStatus')}
          placeholder="200-299"
          value={step.expected_status}
          isDisabled={disabled}
          onValueChange={(expected_status) => onPatch({ expected_status })}
        />
        <Input
          size="sm"
          variant="bordered"
          label={t('form.httpChain.keyword')}
          placeholder={t('form.httpChain.keywordPlaceholder')}
          value={step.keyword}
          isDisabled={disabled}
          onValueChange={(keyword) => onPatch({ keyword })}
        />
      </div>

      {/* Collapsible section toggles */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            const next = !headersOpen;
            setHeadersOpen(next);
            if (next && step.headers.length === 0) onPatch({ headers: [createEmptyHeaderRow()] });
          }}
          aria-expanded={headersOpen}
          className={clsx(
            'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50',
            headersOpen || step.headers.length > 0
              ? 'border-[var(--polaris-line-strong)] bg-[var(--polaris-card)] text-[var(--polaris-ink)]'
              : 'border-[var(--polaris-line)] text-[var(--polaris-ink-3)] hover:text-[var(--polaris-ink)]',
          )}
        >
          <ListFilter size={12} aria-hidden="true" />
          <span>{t('form.httpChain.headers')}</span>
          {step.headers.length > 0 ? (
            <span className="polaris-num rounded bg-[var(--polaris-active)] px-1 text-[10.5px] text-[var(--polaris-ink-2)]">
              {step.headers.length}
            </span>
          ) : null}
          <ChevronDown size={12} className={clsx('transition-transform', headersOpen && 'rotate-180')} aria-hidden="true" />
        </button>

        {supportsBody ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setBodyOpen((open) => !open)}
            aria-expanded={bodyOpen}
            className={clsx(
              'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50',
              bodyOpen || step.body.length > 0
                ? 'border-[var(--polaris-line-strong)] bg-[var(--polaris-card)] text-[var(--polaris-ink)]'
                : 'border-[var(--polaris-line)] text-[var(--polaris-ink-3)] hover:text-[var(--polaris-ink)]',
            )}
          >
            <FileCode2 size={12} aria-hidden="true" />
            <span>{t('form.httpChain.body')}</span>
            {step.body.length > 0 ? (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--polaris-chart)]" aria-hidden="true" />
            ) : null}
            <ChevronDown size={12} className={clsx('transition-transform', bodyOpen && 'rotate-180')} aria-hidden="true" />
          </button>
        ) : null}

        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            const next = !extractOpen;
            setExtractOpen(next);
            if (next && step.extract.length === 0) onPatch({ extract: [createEmptyExtractRow()] });
          }}
          aria-expanded={extractOpen}
          className={clsx(
            'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50',
            extractOpen || step.extract.length > 0
              ? 'border-[var(--polaris-line-strong)] bg-[var(--polaris-card)] text-[var(--polaris-ink)]'
              : 'border-[var(--polaris-line)] text-[var(--polaris-ink-3)] hover:text-[var(--polaris-ink)]',
          )}
        >
          <Braces size={12} aria-hidden="true" />
          <span>{t('form.httpChain.extract')}</span>
          {step.extract.length > 0 ? (
            <span className="polaris-num rounded bg-[var(--polaris-active)] px-1 text-[10.5px] text-[var(--polaris-ink-2)]">
              {step.extract.length}
            </span>
          ) : null}
          <ChevronDown size={12} className={clsx('transition-transform', extractOpen && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>

      {/* Headers disclosure */}
      <MotionDisclosure open={headersOpen} className="flex flex-col gap-2 border-t border-[var(--polaris-line-soft)] pt-2.5">
        {step.headers.map((row, rowIndex) => (
          <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_2rem] items-center gap-2">
            <Input
              size="sm"
              variant="bordered"
              aria-label={t('form.httpChain.headerName')}
              placeholder={t('form.httpChain.headerNamePlaceholder')}
              value={row.name}
              isDisabled={disabled}
              onValueChange={(name) => updateHeader(rowIndex, { name })}
            />
            <Input
              size="sm"
              variant="bordered"
              aria-label={t('form.httpChain.headerValue')}
              placeholder={t('form.httpChain.headerValuePlaceholder')}
              value={row.value}
              isDisabled={disabled}
              onValueChange={(value) => updateHeader(rowIndex, { value })}
            />
            <Button
              isIconOnly
              size="sm"
              variant="light"
              color="danger"
              className="h-8 w-8 min-w-8"
              aria-label={t('form.httpChain.removeHeader')}
              isDisabled={disabled}
              onPress={() => removeHeader(rowIndex)}
            >
              <Trash2 size={14} />
            </Button>
          </div>
        ))}
        <Button
          size="sm"
          variant="light"
          className="self-start"
          startContent={<Plus size={13} />}
          isDisabled={disabled}
          onPress={addHeader}
        >
          {t('form.httpChain.addHeader')}
        </Button>
      </MotionDisclosure>

      {/* Body disclosure (only for POST/PUT/PATCH/DELETE) */}
      {supportsBody ? (
        <MotionDisclosure open={bodyOpen} className="flex flex-col gap-2 border-t border-[var(--polaris-line-soft)] pt-2.5">
          <Textarea
            size="sm"
            variant="bordered"
            minRows={2}
            label={t('form.httpChain.body')}
            placeholder={t('form.httpChain.bodyPlaceholder')}
            value={step.body}
            isDisabled={disabled}
            onValueChange={(body) => onPatch({ body })}
          />
        </MotionDisclosure>
      ) : null}

      {/* Extract disclosure */}
      <MotionDisclosure open={extractOpen} className="flex flex-col gap-2 border-t border-[var(--polaris-line-soft)] pt-2.5">
        {step.extract.map((row, rowIndex) => (
          <div
            key={row.id}
            className="flex flex-col gap-2 rounded-lg border border-[var(--polaris-line)] bg-[var(--polaris-card)] p-2.5"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_2rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_2rem]">
              <Input
                size="sm"
                variant="bordered"
                classNames={{ inputWrapper: 'h-8 min-h-8' }}
                aria-label={t('form.httpChain.varName')}
                placeholder={t('form.httpChain.varNamePlaceholder')}
                value={row.name}
                isDisabled={disabled}
                onValueChange={(name) => updateExtract(rowIndex, { name })}
              />
              <Select
                size="sm"
                variant="bordered"
                classNames={{ trigger: 'h-8 min-h-8' }}
                aria-label={t('form.httpChain.extractSource')}
                selectedKeys={[row.source]}
                disallowEmptySelection
                isDisabled={disabled}
                onChange={(e) => {
                  const source = e.target.value === 'header' ? 'header' : 'json';
                  updateExtract(rowIndex, { source });
                }}
              >
                <SelectItem key="json" textValue="JSON">JSON</SelectItem>
                <SelectItem key="header" textValue="Header">Header</SelectItem>
              </Select>
              <Button
                isIconOnly
                size="sm"
                variant="light"
                color="danger"
                className="h-8 w-8 min-w-8"
                aria-label={t('form.httpChain.removeExtract')}
                isDisabled={disabled}
                onPress={() => removeExtract(rowIndex)}
              >
                <Trash2 size={14} />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Input
                size="sm"
                variant="bordered"
                aria-label={t('form.httpChain.extractPath')}
                placeholder={
                  row.source === 'header'
                    ? t('form.httpChain.extractHeaderPlaceholder')
                    : t('form.httpChain.extractJsonPlaceholder')
                }
                value={row.path}
                isDisabled={disabled}
                className="min-w-[10rem] flex-1"
                onValueChange={(path) => updateExtract(rowIndex, { path })}
              />
              <Switch
                size="sm"
                isSelected={row.secret}
                isDisabled={disabled}
                onValueChange={(secret) => updateExtract(rowIndex, { secret })}
              >
                <span className="text-[12px]">{t('form.httpChain.extractSecret')}</span>
              </Switch>
            </div>
          </div>
        ))}
        <Button
          size="sm"
          variant="light"
          className="self-start"
          startContent={<Plus size={13} />}
          isDisabled={disabled}
          onPress={addExtract}
        >
          {t('form.httpChain.addExtract')}
        </Button>
      </MotionDisclosure>
    </div>
  );
}
