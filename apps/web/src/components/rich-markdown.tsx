import { Trans, useLingui } from '@lingui/react/macro';
import {
  type AttachmentRef,
  citedPassage,
  isAttachmentKind,
  isMentionKind,
  type MentionRef,
} from '@fairuz/contracts';
import {
  type FocusEvent,
  Fragment,
  memo,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { numberAt, withNumbers } from '../lib/drawn/numbers.ts';
import { drawnMermaid, mermaidSvg } from '../lib/mermaid-svg.ts';
import { usePageNames } from '../lib/page-names.ts';
import {
  type CitationNamer,
  citedTextOf,
  type DrawnPictures,
  type MarkdownBlock,
  type Openable,
  pressedPicture,
  renderRichBlock,
  splitMarkdownBlocks,
} from '../lib/rich-text.ts';
import { fragmentToQuoteText, linkName } from '../lib/side-chat.ts';
import { clickedLink, letSelect, pressLink } from '../lib/text-link.ts';
import { useReaderFocus } from '../state/reader-focus.ts';
import { LargerPicture, type ShownPicture } from './ui/larger-picture.tsx';

const MermaidDiagramBlock = memo(function MermaidDiagramBlock({ source }: { source: string }) {
  const { t } = useLingui();
  const rawId = useId();
  const safeId = `fairuz-mmd-${rawId.replace(/[^A-Za-z0-9_-]/g, '')}`;
  const [svg, setSvg] = useState(() => drawnMermaid(safeId, source));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    void mermaidSvg(safeId, source)
      .then((rendered) => {
        if (active) setSvg(rendered);
      })
      .catch((err: unknown) => {
        if (active) {
          // '' when there is no message: the fallback below is translated at render time.
          setError(err instanceof Error ? err.message : '');
        }
      });
    return () => {
      active = false;
    };
  }, [safeId, source]);

  if (error !== null) {
    const reason = error || t`Unable to render Mermaid diagram`;
    return (
      <div className="fairuz-mermaid-box">
        <div className="mb-1 text-2xs font-medium text-amber-700">
          <Trans comment="{reason} is usually Mermaid’s own (English) error message">
            Diagram preview unavailable ({reason})
          </Trans>
        </div>
        <pre className="m-0 text-2xs">{source}</pre>
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="fairuz-mermaid-box text-2xs text-stone-500">
        <Trans>Rendering diagram…</Trans>
      </div>
    );
  }

  return <div className="fairuz-mermaid-box" dir="ltr" dangerouslySetInnerHTML={{ __html: svg }} />;
});

/** An item named in the text: a mention or an attachment. */
export interface NamedItem {
  ref: MentionRef | AttachmentRef;
  /** What it is called there, with its formulas in TeX. */
  label: string;
  /** The same as it was drawn. */
  html: string;
}

/** Draws an item in place of its name. */
type RenderToken = (item: NamedItem) => ReactNode;

interface TokenSlot extends NamedItem {
  el: HTMLElement;
}

/** Empties the names of items in rendered text, for the items to be drawn in their place. */
function takeTokenSlots(root: HTMLElement): TokenSlot[] {
  const names = root.querySelectorAll<HTMLElement>(
    ':is([data-fairuz-ref-kind], [data-fairuz-attachment]):not([data-fairuz-label])',
  );
  for (const name of names) {
    const slot = document.createElement('span');
    Object.assign(slot.dataset, name.dataset, {
      fairuzLabel: fragmentToQuoteText(name, { plain: true }),
      fairuzName: linkName(name),
      fairuzHtml: name.innerHTML,
    });
    name.replaceWith(slot);
  }
  return [...root.querySelectorAll<HTMLElement>('[data-fairuz-label]')].flatMap(
    (el): TokenSlot[] => {
      const { fairuzRefKind, fairuzRefId, fairuzAttachment, fairuzAttachmentId } = el.dataset;
      const { fairuzAttachmentItem: itemId, fairuzAttachmentText: text } = el.dataset;
      const { fairuzLabel: label = '', fairuzHtml: html = '' } = el.dataset;
      if (isMentionKind(fairuzRefKind) && fairuzRefId) {
        return [{ el, ref: { kind: fairuzRefKind, id: fairuzRefId }, label, html }];
      }
      if (isAttachmentKind(fairuzAttachment) && fairuzAttachmentId) {
        const ref = { kind: fairuzAttachment, id: fairuzAttachmentId, itemId, text };
        return [{ el, ref, label, html }];
      }
      return [];
    },
  );
}

const MemoizedBlock = memo(function MemoizedBlock({
  block,
  citationText,
  opensPages,
  opensItems,
  showsPictures,
  pictures,
  renderToken,
  numbers,
}: {
  block: MarkdownBlock;
  citationText: CitationNamer;
  opensPages: boolean;
  opensItems: boolean;
  showsPictures: boolean;
  pictures: DrawnPictures | null;
  renderToken?: RenderToken;
  numbers: string;
}) {
  const { t, i18n } = useLingui();
  const ref = useRef<HTMLDivElement | null>(null);
  const [slots, setSlots] = useState<TokenSlot[]>([]);
  const rendered = useMemo(() => {
    const canOpen: Openable = { pages: opensPages, items: opensItems };
    return renderRichBlock(block, citationText, canOpen, showsPictures, pictures);
  }, [
    block.text,
    block.complete,
    block.kind,
    citationText,
    opensPages,
    opensItems,
    showsPictures,
    pictures,
    i18n.locale,
  ]);
  // The same object while the text is the same: React fills the block again when it is another.
  const html = useMemo(() => {
    const labelOf = (number: number) =>
      t({
        message: `${number} on the page`,
        comment:
          'Said by screen readers for a number in a reply that the tutor also drew on a page',
      });
    return { __html: withNumbers(rendered.html, numbers, labelOf) };
  }, [rendered, numbers, t]);
  const hasTokens = Boolean(renderToken);
  useLayoutEffect(() => {
    if (hasTokens) setSlots(ref.current ? takeTokenSlots(ref.current) : []);
  }, [html, hasTokens]);
  if (rendered.mermaidSource) {
    return <MermaidDiagramBlock source={rendered.mermaidSource} />;
  }
  return (
    <>
      <div ref={ref} dangerouslySetInnerHTML={html} />
      {renderToken
        ? slots.map((slot, i) => (
            <Fragment key={i}>{createPortal(renderToken(slot), slot.el)}</Fragment>
          ))
        : null}
    </>
  );
});

/** The numbers of what the tutor drew on a page, in the text of its reply. */
export interface DrawnNumbers {
  /** Those that are on the page, as digits. */
  numbers: string;
  /** The one under the pointer or in focus, or null once it no longer is. */
  onPoint: (number: number | null) => void;
  onPress: (number: number, isTouch: boolean) => void;
}

interface RichMarkdownProps {
  content: string;
  isStreaming?: boolean;
  debounceMs?: number;
  /** `resourceId` is the cited PDF, when known. Without this, a cited page is only words. */
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  /**
   * The PDF bare `[p. N]` citations are about. When not known, they keep the PDF page. Citation
   * links name their own.
   */
  citedResourceId?: string | null;
  /** Opens an item of the project (a `fairuz-ref:` link). Without this, its name is only words. */
  onOpenMention?: (ref: MentionRef) => void;
  /** Shows pictures that the window holds already. Without this, a picture is only words. */
  showsPictures?: boolean;
  /** Where the pictures of Fairuz are (`fairuz-drawing:`). Without this, they are only words. */
  drawingUrl?: (drawingId: string) => string | null;
  /** They are not to be opened from the text, as in a choice, which is a button itself. */
  picturesStay?: boolean;
  renderToken?: RenderToken;
  drawn?: DrawnNumbers;
  className?: string;
}

/**
 * Block-memoized Markdown + KaTeX + Mermaid + Bidi/RTL renderer:
 * - Completed blocks are memoized and never re-typeset during streaming.
 * - The active trailing streaming block is throttled (~180ms) so continuous deltas update
 *   smoothly without starving, and never duplicate a block once it moves to `completedBlocks`.
 */
export function RichMarkdown({
  content,
  isStreaming = false,
  debounceMs = 180,
  onJumpToPage,
  citedResourceId,
  onOpenMention,
  showsPictures = false,
  drawingUrl,
  picturesStay = false,
  renderToken,
  drawn,
  className = '',
}: RichMarkdownProps) {
  const { t } = useLingui();
  const [larger, setLarger] = useState<ShownPicture | null>(null);
  const pictures = useMemo<DrawnPictures | null>(
    () => (drawingUrl ? { urlOf: drawingUrl, isButton: !picturesStay } : null),
    [drawingUrl, picturesStay],
  );
  const pages = usePageNames();
  const resourceId = citedResourceId ?? pages.onlyPdf ?? undefined;
  const citationText = useCallback<CitationNamer>(
    (pageNum, linkedPdf) => {
      if (linkedPdf && !pages.isPdf(linkedPdf)) return null;
      const pdf = linkedPdf ?? resourceId;
      const printed = pages.printed(pdf, pageNum);
      return printed || (!pdf && pages.twoNumberings)
        ? {
            page: printed ?? String(pageNum),
            title: t({
              message: `PDF page ${pageNum}`,
              comment:
                'Shown when hovering a citation: the page’s place in the file, which can differ from the number printed in the book',
            }),
          }
        : { page: String(pageNum) };
    },
    [pages, resourceId, t],
  );

  const rawBlocks = useMemo(
    () => splitMarkdownBlocks(content, isStreaming),
    [content, isStreaming],
  );

  const completedBlocks = useMemo(() => rawBlocks.filter((b) => b.complete), [rawBlocks]);
  const activeTail =
    rawBlocks.length > 0 && !rawBlocks[rawBlocks.length - 1]?.complete
      ? (rawBlocks[rawBlocks.length - 1] ?? null)
      : null;

  const [throttledTail, setThrottledTail] = useState<MarkdownBlock | null>(activeTail);
  const lastFlushAtRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestTailRef = useRef<MarkdownBlock | null>(activeTail);
  const displayedIndexRef = useRef<number | null>(activeTail?.index ?? null);
  latestTailRef.current = activeTail;

  useEffect(() => {
    const clearPending = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    if (!activeTail) {
      clearPending();
      displayedIndexRef.current = null;
      setThrottledTail(null);
      return;
    }

    if (!isStreaming || debounceMs <= 0 || displayedIndexRef.current !== activeTail.index) {
      clearPending();
      lastFlushAtRef.current = Date.now();
      displayedIndexRef.current = activeTail.index;
      setThrottledTail(activeTail);
      return;
    }

    const elapsed = Date.now() - lastFlushAtRef.current;
    if (elapsed >= debounceMs) {
      clearPending();
      lastFlushAtRef.current = Date.now();
      displayedIndexRef.current = activeTail.index;
      setThrottledTail(activeTail);
      return;
    }

    // Keep an already-scheduled throttle timer running rather than resetting it on every delta.
    if (timerRef.current === null) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        lastFlushAtRef.current = Date.now();
        const latest = latestTailRef.current;
        displayedIndexRef.current = latest?.index ?? null;
        setThrottledTail(latest);
      }, debounceMs - elapsed);
    }
  }, [activeTail, isStreaming, debounceMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  // A block just begun is not throttled yet: show it as it is, rendered, never as raw Markdown.
  const visibleTail =
    activeTail && throttledTail?.index === activeTail.index ? throttledTail : activeTail;

  /** Points at the number under an event, if there is one. */
  const point = drawn && {
    onPointerOver: ({ target, pointerType }: PointerEvent) => {
      if (pointerType !== 'touch') drawn.onPoint(numberAt(target));
    },
    onPointerLeave: ({ pointerType }: PointerEvent) => {
      if (pointerType !== 'touch') drawn.onPoint(null);
    },
    // By the keyboard. A press gives it the focus too, and would leave it lit.
    onFocus: ({ target }: FocusEvent) => {
      if (target.matches(':focus-visible')) drawn.onPoint(numberAt(target));
    },
    onBlur: () => drawn.onPoint(null),
  };

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    const number = numberAt(event.target);
    if (number !== null) {
      const { pointerType } = event.nativeEvent as globalThis.PointerEvent;
      drawn?.onPress(number, pointerType === 'touch');
      return;
    }
    const picture = pressedPicture(event.target);
    if (picture) {
      setLarger(picture);
      return;
    }
    const link = clickedLink(event);
    if (!link) return;
    const { fairuzRefKind: kind, fairuzRefId: id, fairuzPage, fairuzPdf } = link.dataset;
    if (isMentionKind(kind) && id) {
      onOpenMention?.({ kind, id });
      return;
    }
    const pageNum = Number.parseInt(fairuzPage ?? '', 10);
    if (onJumpToPage && pageNum > 0) {
      const file = fairuzPdf ?? resourceId;
      onJumpToPage(pageNum, file);
      if (file) {
        useReaderFocus.getState().showSource(file, pageNum, citedPassage(citedTextOf(link)));
      }
    }
  }

  const drawing = {
    citationText,
    opensPages: Boolean(onJumpToPage),
    opensItems: Boolean(onOpenMention),
    showsPictures,
    pictures,
    renderToken,
    numbers: drawn?.numbers ?? '',
  };
  return (
    <div
      data-words=""
      className={`fairuz-prose ${className}`}
      onMouseDown={letSelect}
      onClick={handleClick}
      onKeyDown={(event) => {
        const number = event.key === 'Enter' || event.key === ' ' ? numberAt(event.target) : null;
        if (number === null) {
          pressLink(event);
          return;
        }
        event.preventDefault();
        drawn?.onPress(number, false);
      }}
      {...point}
    >
      {completedBlocks.map((block) => (
        <MemoizedBlock
          key={`${block.index}:${block.kind}:${block.text.length}`}
          block={block}
          {...drawing}
        />
      ))}
      {visibleTail ? <MemoizedBlock block={visibleTail} {...drawing} /> : null}
      {pictures?.isButton ? (
        <LargerPicture picture={larger} onClose={() => setLarger(null)} />
      ) : null}
    </div>
  );
}
