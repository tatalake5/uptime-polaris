import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Info, OctagonAlert, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import type {
  DividerSpacing,
  MarkdownCardStyle,
  NoticeTone,
  PageLayoutBlock,
} from '@/lib/page-layout';

const NOTICE_STYLES: Record<NoticeTone, { wrap: string; icon: ReactNode }> = {
  info: {
    wrap: 'border-primary/25 bg-primary/[0.06] text-[var(--polaris-ink)]',
    icon: <Info size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />,
  },
  success: {
    wrap: 'border-success/30 bg-success/[0.07] text-[var(--polaris-ink)]',
    icon: <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success-600 dark:text-success-400" aria-hidden="true" />,
  },
  warning: {
    wrap: 'border-warning/35 bg-warning/[0.08] text-[var(--polaris-ink)]',
    icon: <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning-600 dark:text-warning-400" aria-hidden="true" />,
  },
  danger: {
    wrap: 'border-danger/30 bg-danger/[0.07] text-[var(--polaris-ink)]',
    icon: <OctagonAlert size={16} className="mt-0.5 shrink-0 text-danger-600 dark:text-danger-400" aria-hidden="true" />,
  },
};

const DIVIDER_SPACING: Record<DividerSpacing, string> = {
  sm: 'my-1.5',
  md: 'my-3.5',
  lg: 'my-6',
};

const SAFE_URL_PATTERN = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;

export function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return SAFE_URL_PATTERN.test(trimmed);
}

const FORBIDDEN_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'meta',
  'link',
  'base',
  'style',
  'title',
  'head',
  'html',
  'body',
]);

const URL_ATTRS = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster']);

/**
 * Strip scripts, iframes, event handlers, and javascript: URLs from custom HTML blocks
 * so live canvas previews and public pages never execute untrusted code.
 */
export function sanitizeCustomHtml(raw: string): string {
  if (!raw || !raw.trim()) return '';
  if (typeof DOMParser === 'undefined') {
    return raw
      .replace(/<\s*(script|iframe|object|embed|style|form|meta|link|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|iframe|object|embed|style|form|meta|link|base)\b[^>]*\/?>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\b(href|src|action)\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*')/gi, '');
  }

  const doc = new DOMParser().parseFromString(`<div>${raw}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const walk = (node: Element) => {
    const children = [...node.children];
    for (const child of children) {
      const tag = child.tagName.toLowerCase();
      if (FORBIDDEN_TAGS.has(tag)) {
        child.remove();
        continue;
      }
      for (const attr of [...child.attributes]) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim();
        if (name.startsWith('on') || name === 'srcdoc') {
          child.removeAttribute(attr.name);
          continue;
        }
        if (URL_ATTRS.has(name)) {
          const lowerVal = val.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
          if (
            lowerVal.startsWith('javascript:') ||
            lowerVal.startsWith('vbscript:') ||
            lowerVal.startsWith('data:text/html')
          ) {
            child.removeAttribute(attr.name);
            continue;
          }
          if (name === 'href' && !isSafeHref(val)) {
            child.removeAttribute(attr.name);
            continue;
          }
        }
        if (name === 'style' && /expression\s*\(|javascript:|url\s*\(\s*['"]?\s*javascript:/i.test(val)) {
          child.removeAttribute(attr.name);
        }
      }
      if (tag === 'a' && child.getAttribute('href')?.startsWith('http')) {
        child.setAttribute('rel', 'noopener noreferrer');
        child.setAttribute('target', '_blank');
      }
      walk(child);
    }
  };

  walk(root);
  return root.innerHTML;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<Fragment key={key++}>{text.slice(lastIndex, match.index)}</Fragment>);
    }
    if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3];
      if (isSafeHref(href)) {
        const external = /^https?:\/\//i.test(href);
        nodes.push(
          <a
            key={key++}
            href={href}
            target={external ? '_blank' : undefined}
            rel={external ? 'noopener noreferrer' : undefined}
            className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(<Fragment key={key++}>{label}</Fragment>);
      }
    } else if (match[4] !== undefined) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-[var(--polaris-well)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--polaris-ink)]"
        >
          {match[4]}
        </code>,
      );
    } else if (match[5] !== undefined) {
      nodes.push(<strong key={key++} className="font-semibold text-[var(--polaris-ink)]">{match[5]}</strong>);
    } else if (match[6] !== undefined) {
      nodes.push(<em key={key++}>{match[6]}</em>);
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(<Fragment key={key++}>{text.slice(lastIndex)}</Fragment>);
  }
  return nodes;
}

function SafeMarkdownContent({ content }: { content: string }) {
  const elements = useMemo(() => {
    const lines = content.replace(/\r\n?/g, '\n').split('\n');
    const out: ReactNode[] = [];
    let i = 0;
    let key = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) {
        i++;
        continue;
      }

      if (trimmed.startsWith('```')) {
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        out.push(
          <pre
            key={key++}
            className="overflow-x-auto rounded-lg border border-[var(--polaris-line-soft)] bg-[var(--polaris-well)] p-3 font-mono text-[12px] leading-5 text-[var(--polaris-ink)]"
          >
            <code>{codeLines.join('\n')}</code>
          </pre>,
        );
        continue;
      }

      const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (heading) {
        const level = heading[1].length;
        const body = renderInlineMarkdown(heading[2]);
        if (level === 1) {
          out.push(<h3 key={key++} className="text-[16px] font-semibold tracking-[-0.01em] text-[var(--polaris-ink)]">{body}</h3>);
        } else if (level === 2) {
          out.push(<h4 key={key++} className="text-[14.5px] font-semibold text-[var(--polaris-ink)]">{body}</h4>);
        } else {
          out.push(<h5 key={key++} className="text-[13.5px] font-semibold text-[var(--polaris-ink)]">{body}</h5>);
        }
        i++;
        continue;
      }

      if (trimmed.startsWith('> ')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('> ')) {
          quoteLines.push(lines[i].trim().slice(2));
          i++;
        }
        out.push(
          <blockquote
            key={key++}
            className="border-l-2 border-[var(--polaris-line-strong)] pl-3 text-[13px] text-[var(--polaris-ink-3)]"
          >
            {renderInlineMarkdown(quoteLines.join(' '))}
          </blockquote>,
        );
        continue;
      }

      if (/^[-*+]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
          i++;
        }
        out.push(
          <ul key={key++} className="list-disc space-y-1 pl-5 text-[13px] leading-6 text-[var(--polaris-ink-2)]">
            {items.map((item, idx) => (
              <li key={idx}>{renderInlineMarkdown(item)}</li>
            ))}
          </ul>,
        );
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i++;
        }
        out.push(
          <ol key={key++} className="list-decimal space-y-1 pl-5 text-[13px] leading-6 text-[var(--polaris-ink-2)]">
            {items.map((item, idx) => (
              <li key={idx}>{renderInlineMarkdown(item)}</li>
            ))}
          </ol>,
        );
        continue;
      }

      const paragraphLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trim().startsWith('```') &&
        !/^(#{1,3})\s+/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith('> ') &&
        !/^[-*+]\s+/.test(lines[i].trim()) &&
        !/^\d+\.\s+/.test(lines[i].trim())
      ) {
        paragraphLines.push(lines[i].trim());
        i++;
      }
      out.push(
        <p key={key++} className="text-[13px] leading-6 text-[var(--polaris-ink-2)]">
          {renderInlineMarkdown(paragraphLines.join(' '))}
        </p>,
      );
    }

    return out;
  }, [content]);

  return <div className="flex flex-col gap-2">{elements}</div>;
}

export function CustomLayoutBlock({
  block,
  isPreview = false,
}: {
  block: PageLayoutBlock;
  isPreview?: boolean;
}) {
  const t = useTranslations('presentation');
  const props = block.props ?? {};
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (isPreview) setDismissed(false);
  }, [isPreview, block.props]);

  if (block.type === 'custom_notice') {
    if (dismissed && !isPreview) return null;
    const tone: NoticeTone =
      props.tone === 'success' || props.tone === 'warning' || props.tone === 'danger'
        ? props.tone
        : 'info';
    const title = typeof props.title === 'string' ? props.title.trim() : '';
    const content = typeof props.content === 'string' ? props.content.trim() : '';
    const dismissible = props.dismissible === true;
    if (!title && !content && !isPreview) return null;
    const style = NOTICE_STYLES[tone];

    return (
      <div
        role="note"
        className={clsx(
          'flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[13px]',
          style.wrap,
        )}
      >
        {style.icon}
        <div className="min-w-0 flex-1">
          {title ? <p className="font-semibold leading-5 text-[var(--polaris-ink)]">{title}</p> : null}
          {content ? (
            <p className={clsx('leading-5 text-[var(--polaris-ink-2)] whitespace-pre-wrap', title && 'mt-0.5')}>
              {content}
            </p>
          ) : isPreview ? (
            <p className="text-[12px] italic text-[var(--polaris-ink-4)]">{t('layoutEmptyNotice')}</p>
          ) : null}
        </div>
        {dismissible ? (
          <button
            type="button"
            aria-label={t('close')}
            onClick={() => setDismissed(true)}
            className="rounded-md p-1 text-[var(--polaris-ink-4)] transition-colors hover:bg-[var(--polaris-hover)] hover:text-[var(--polaris-ink)]"
          >
            <X size={14} />
          </button>
        ) : null}
      </div>
    );
  }

  if (block.type === 'custom_markdown') {
    const title = typeof props.title === 'string' ? props.title.trim() : '';
    const content = typeof props.content === 'string' ? props.content.trim() : '';
    const cardStyle: MarkdownCardStyle =
      props.cardStyle === 'well' || props.cardStyle === 'plain' ? props.cardStyle : 'card';
    if (!title && !content && !isPreview) return null;

    return (
      <section
        className={clsx(
          cardStyle === 'card' && 'polaris-card p-4 sm:p-5',
          cardStyle === 'well' && 'rounded-xl border border-[var(--polaris-line-soft)] bg-[var(--polaris-well)] p-4',
          cardStyle === 'plain' && 'py-1',
        )}
      >
        {title ? (
          <h2 className="mb-2 text-[14px] font-semibold tracking-[-0.01em] text-[var(--polaris-ink)]">
            {title}
          </h2>
        ) : null}
        {content ? (
          <SafeMarkdownContent content={content} />
        ) : isPreview ? (
          <p className="text-[12px] italic text-[var(--polaris-ink-4)]">{t('layoutEmptyMarkdown')}</p>
        ) : null}
      </section>
    );
  }

  if (block.type === 'custom_html') {
    const title = typeof props.title === 'string' ? props.title.trim() : '';
    const rawHtml = typeof props.html === 'string' ? props.html : '';
    const safeHtml = useMemo(() => sanitizeCustomHtml(rawHtml), [rawHtml]);
    if (!title && !safeHtml.trim() && !isPreview) return null;

    return (
      <section className="polaris-card p-4 sm:p-5">
        {title ? (
          <h2 className="mb-2 text-[14px] font-semibold tracking-[-0.01em] text-[var(--polaris-ink)]">
            {title}
          </h2>
        ) : null}
        {safeHtml.trim() ? (
          <div
            className="text-[13px] leading-6 text-[var(--polaris-ink-2)] [&_a]:text-primary [&_a]:underline"
            dangerouslySetInnerHTML={{ __html: safeHtml }}
          />
        ) : isPreview ? (
          <p className="text-[12px] italic text-[var(--polaris-ink-4)]">{t('layoutEmptyHtml')}</p>
        ) : null}
      </section>
    );
  }

  if (block.type === 'divider') {
    const label = typeof props.label === 'string' ? props.label.trim() : '';
    const spacing: DividerSpacing =
      props.spacing === 'sm' || props.spacing === 'lg' ? props.spacing : 'md';
    return (
      <div
        role="separator"
        className={clsx('flex items-center gap-3', DIVIDER_SPACING[spacing])}
      >
        <span aria-hidden="true" className="h-px flex-1 bg-[var(--polaris-line)]" />
        {label ? (
          <>
            <span className="text-[11.5px] font-medium tracking-wide text-[var(--polaris-ink-4)]">
              {label}
            </span>
            <span aria-hidden="true" className="h-px flex-1 bg-[var(--polaris-line)]" />
          </>
        ) : null}
      </div>
    );
  }

  return null;
}
