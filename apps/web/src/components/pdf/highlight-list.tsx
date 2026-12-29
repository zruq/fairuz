import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Crop, NotePage, TutorDrawing } from '@fairuz/contracts';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { stripMarkdownForPreview } from '../../lib/note-text.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { writtenLine } from '../../lib/written-line.ts';
import { MathLabel } from '../chat/tokens/math-label.tsx';
import { MarginNoteText } from '../guided/margin-note-card.tsx';
import { Button } from '../ui/button.tsx';
import { ChatIcon, CropIcon, NuqtaIcon } from '../ui/icons.tsx';
import { useNoteLabel } from './passage-labels.ts';

interface HighlightListProps {
  resourceId: string;
  /** In page order. */
  anchors: Crop[];
  /** Pages that were drawn on, in order, and how one is shown. */
  drawnPages: readonly number[];
  renderDrawnPage: (pageNum: number) => ReactNode;
  /** What the tutor drew and is still there, in page order. */
  drawings: readonly TutorDrawing[];
  renderDrawing: (drawing: TutorDrawing) => ReactNode;
  noteOf: (crop: Crop) => NotePage | null;
  chatTitleOf: (crop: Crop) => string | null;
  openCropId: string | null;
  onOpen: (crop: Crop) => void;
  onOpenChat: (threadId: string) => void;
  /** Takes these marks of the tutor's off the pages, and its drawings. */
  onRemoveAll: (marks: readonly Crop[]) => void;
  /** Said when there are none: how to make one. */
  empty: ReactNode;
  /** The note of the open highlight, to read and write. */
  renderNote: (crop: Crop) => ReactNode;
}

/** The PDF's highlights and areas with their notes, in the reader's side panel. */
export function HighlightList({
  resourceId,
  anchors,
  drawnPages,
  renderDrawnPage,
  drawings,
  renderDrawing,
  noteOf,
  chatTitleOf,
  openCropId,
  onOpen,
  onOpenChat,
  onRemoveAll,
  empty,
  renderNote,
}: HighlightListProps) {
  const { t } = useLingui();
  const noteLabel = useNoteLabel();
  const pages = usePageNames();
  const list = useRef<HTMLUListElement | null>(null);
  const [chosen, setFilter] = useState<'all' | 'with_notes' | 'by_tutor'>('all');
  const excerptOf = (crop: Crop) => noteOf(crop)?.excerpt.trim() ?? '';
  const noted = anchors.filter((crop) => excerptOf(crop));
  const marked = anchors.filter((crop) => crop.byTutor);
  const canFilter = {
    all: true,
    with_notes: noted.length > 0 && noted.length < anchors.length + drawings.length,
    by_tutor: marked.length + drawings.length > 0,
  };
  const filter = canFilter[chosen] ? chosen : 'all';
  const listed = {
    all: anchors,
    // The open one stays, so that a note about to be written has a place.
    with_notes: anchors.filter((crop) => crop.id === openCropId || excerptOf(crop)),
    by_tutor: marked,
  }[filter];
  /** What was drawn comes before the highlights of its page. */
  const rows: Array<{ pageNum: number; anchor?: Crop; drawing?: TutorDrawing }> = [
    ...(filter === 'all' ? drawnPages.map((pageNum) => ({ pageNum })) : []),
    ...(filter === 'with_notes'
      ? []
      : drawings.map((drawing) => ({ pageNum: drawing.pageNum, drawing }))),
    ...listed.map((anchor) => ({ pageNum: anchor.pageNum, anchor })),
  ].sort((a, b) => a.pageNum - b.pageNum);

  useEffect(() => {
    if (!openCropId) return;
    list.current
      ?.querySelector(`[data-highlight="${CSS.escape(openCropId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [openCropId]);

  if (anchors.length + drawnPages.length + drawings.length === 0) {
    return <p className="px-3 pt-1 text-sm leading-relaxed text-stone-600">{empty}</p>;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {canFilter.with_notes || canFilter.by_tutor ? (
        <div className="flex flex-wrap items-center gap-0.5 px-1.5 pb-1">
          <button
            type="button"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
            className="fairuz-tab"
          >
            <Trans context="PDF highlights filter">All</Trans>
          </button>
          {canFilter.with_notes ? (
            <button
              type="button"
              aria-pressed={filter === 'with_notes'}
              onClick={() => setFilter('with_notes')}
              className="fairuz-tab"
            >
              <Trans comment="Filter: highlights that have a comment, with their count">
                Comments ({ph({ count: noted.length })})
              </Trans>
            </button>
          ) : null}
          {canFilter.by_tutor ? (
            <button
              type="button"
              aria-pressed={filter === 'by_tutor'}
              onClick={() => setFilter('by_tutor')}
              className="fairuz-tab"
            >
              <Trans comment="Filter: passages in a file that the tutor marked and what it drew there, with their count">
                From Fairuz ({ph({ count: marked.length + drawings.length })})
              </Trans>
            </button>
          ) : null}
        </div>
      ) : null}
      {filter === 'by_tutor' ? (
        <div className="px-1.5 pt-1">
          <Button variant="ghost" onClick={() => onRemoveAll(marked)}>
            <Trans comment="Takes all the marks and drawings that the tutor made in a file off">
              Remove all
            </Trans>
          </Button>
        </div>
      ) : null}

      <ul ref={list} className="min-h-0 flex-1 overflow-y-auto pb-6">
        {rows.map(({ pageNum, anchor, drawing }, i) => {
          const heading =
            rows[i - 1]?.pageNum !== pageNum ? (
              <p className="px-3 pt-3 pb-1 text-2xs text-stone-500 tabular-nums">
                {t`Page ${ph({ page: pages.name(resourceId, pageNum) })}`}
              </p>
            ) : null;
          if (drawing) {
            return (
              <li key={drawing.id} data-drawing={pageNum}>
                {heading}
                {renderDrawing(drawing)}
              </li>
            );
          }
          if (!anchor) {
            return (
              <li key={`drawing-${pageNum}`} data-drawing={pageNum}>
                {heading}
                {renderDrawnPage(pageNum)}
              </li>
            );
          }
          const open = anchor.id === openCropId;
          const isArea = anchor.captureKind === 'crop';
          const excerpt = anchor.extractedText.trim();
          const dir = directionOfText(excerpt);
          const note = excerptOf(anchor);
          const chat = chatTitleOf(anchor);
          return (
            <li key={anchor.id} data-highlight={anchor.id}>
              {heading}
              <div className={`px-3 py-2 ${open ? 'bg-chosen-place' : 'hover:bg-stone-50'}`}>
                <button
                  type="button"
                  aria-expanded={open}
                  dir={dir}
                  onClick={() => onOpen(anchor)}
                  className="flex w-full cursor-pointer items-stretch gap-2.5 rounded-xs text-start"
                >
                  {anchor.byTutor ? (
                    <span
                      title={anchor.marginNote?.pluginId ? noteLabel(anchor) : t`Marked by Fairuz`}
                      className="w-[3px] shrink-0 pt-1.5"
                    >
                      <NuqtaIcon size={9} className="-ms-[3px] text-nuqta" />
                    </span>
                  ) : (
                    <span
                      aria-hidden
                      className={`w-[3px] shrink-0 rounded-full ${isArea ? 'bg-indigo-400' : 'bg-amber-400'}`}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span
                      className={`text-sm leading-snug ${open ? 'line-clamp-4' : 'line-clamp-2'} ${
                        note || anchor.marginNote ? 'text-stone-600' : 'text-stone-800'
                      }`}
                    >
                      {isArea ? (
                        <CropIcon
                          size={12}
                          className="me-1.5 inline align-[-1px] text-indigo-600"
                        />
                      ) : null}
                      {anchor.written ? (
                        <MathLabel text={writtenLine(anchor.written)} />
                      ) : (
                        excerpt || (anchor.spot.in === 'text' ? t`A picture` : t`Selected area`)
                      )}
                    </span>
                    {note && !open ? (
                      <span
                        dir="auto"
                        className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-stone-900"
                      >
                        {stripMarkdownForPreview(note)}
                      </span>
                    ) : null}
                  </span>
                </button>
                {anchor.marginNote ? (
                  <div dir={dir} className="mt-1.5 ps-[13px]">
                    <MarginNoteText note={anchor.marginNote} />
                  </div>
                ) : open ? (
                  renderNote(anchor)
                ) : null}
                {anchor.threadId && !anchor.marginNote ? (
                  <div dir={dir}>
                    <button
                      type="button"
                      onClick={() => anchor.threadId && onOpenChat(anchor.threadId)}
                      className="mt-1.5 flex max-w-full cursor-pointer items-center gap-1.5 rounded-xs ps-[13px] text-xs text-indigo-700 hover:underline"
                    >
                      <ChatIcon size={12} className="shrink-0" />
                      <span dir="auto" className="truncate">
                        {chat ?? t`Open chat`}
                      </span>
                    </button>
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
