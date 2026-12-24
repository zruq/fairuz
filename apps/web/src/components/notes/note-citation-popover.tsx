import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { findPage, usePageNames } from '../../lib/page-names.ts';
import { CitePageIcon } from '../ui/icons.tsx';
import { type CaretRect, placeAtCaret } from './note-slash-menu.tsx';
import { Button } from '../ui/button.tsx';
import { Select } from '../ui/select.tsx';

const WIDTH = 264;

/** Asks for a PDF and page, then inserts a page citation at the caret. */
export function CitationPopover({
  caret,
  resources,
  defaultResourceId,
  onInsert,
  onClose,
}: {
  caret: CaretRect;
  resources: { id: string; title: string }[];
  defaultResourceId?: string;
  onInsert: (resourceId: string | null, pageNum: number) => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLInputElement | null>(null);
  const [page, setPage] = useState('');
  const [resourceId, setResourceId] = useState(defaultResourceId ?? resources[0]?.id ?? '');
  const pages = usePageNames();
  // Read as in the reader's page box: the number printed in the book first, else a PDF page.
  const labels = pages.labels(resourceId);
  const found = findPage(labels, page, 1);
  const pageNum = found !== null && labels.length > 0 && found > labels.length ? null : found;
  const printed = pageNum === null ? null : pages.printed(resourceId, pageNum);
  const place = placeAtCaret(caret, WIDTH, 220);

  useEffect(() => {
    pageRef.current?.focus();
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Element;
      // The list of files floats beside this box, not in it.
      if (!rootRef.current?.contains(target) && !target.closest('[role="listbox"]')) onClose();
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [onClose]);

  function submit() {
    if (pageNum !== null) onInsert(resourceId || null, pageNum);
  }

  if (!place) return null;

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-label={t`Cite a page`}
      data-note-popover="true"
      style={{ ...place, maxHeight: undefined, width: WIDTH, position: 'fixed' }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      className="fairuz-sheet z-50 p-3"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-2.5"
      >
        <div className="flex items-center gap-2 text-sm font-medium text-stone-900">
          <CitePageIcon size={14} className="text-tool" />
          <Trans>Cite a page</Trans>
        </div>
        {resources.length > 1 ? (
          <div className="space-y-1">
            <span aria-hidden className="block text-2xs text-stone-600">
              <Trans context="mention kind">File</Trans>
            </span>
            <Select
              label={t({ message: 'File', context: 'mention kind' })}
              value={resourceId}
              onChange={setResourceId}
              options={resources.map((r) => ({ value: r.id, label: r.title }))}
              className="w-full"
            />
          </div>
        ) : resources.length === 1 ? (
          <p className="truncate text-2xs text-stone-600" dir="auto">
            {resources[0]?.title}
          </p>
        ) : null}
        <div className="flex items-end gap-2">
          <label className="block flex-1 space-y-1">
            <span className="text-2xs text-stone-600">
              <Trans context="PDF page number">Page</Trans>
            </span>
            <input
              ref={pageRef}
              type="text"
              inputMode={labels.length > 0 ? 'text' : 'numeric'}
              value={page}
              onChange={(e) => setPage(e.target.value)}
              placeholder="12"
              className="fairuz-field w-full tabular-nums"
            />
          </label>
          <Button type="submit" variant="primary" disabled={pageNum === null} className="h-8">
            <Trans context="insert citation">Insert</Trans>
          </Button>
        </div>
        {printed ? (
          <p className="text-2xs text-stone-600">
            <Trans comment="Under a page number box, when the number printed in the book differs from the page’s place in the file">
              PDF page {pageNum}
            </Trans>
          </p>
        ) : null}
      </form>
    </div>,
    document.body,
  );
}
