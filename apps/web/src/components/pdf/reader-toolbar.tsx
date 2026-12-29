import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, useEffect, useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { findPage, usePageNames } from '../../lib/page-names.ts';
import { MOD } from '../../lib/shortcuts.ts';
import {
  ChevronDownIcon,
  CropIcon,
  MinusIcon,
  PenIcon,
  PlusIcon,
  SearchIcon,
  SidebarIcon,
} from '../ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuSeparator, MenuTrigger } from '../ui/menu.tsx';
import { Button, type ButtonProps } from '../ui/button.tsx';

/** `fit` follows the width of the reader; a number is a share of the page's printed size. */
export type Zoom = number | 'fit';

const ZOOM_LEVELS = [0.75, 1, 1.25, 1.5, 2];

interface ReaderToolbarProps {
  resourceId: string;
  page: number;
  /** 0 when not known yet. */
  pageCount: number;
  onGoToPage: (page: number) => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  /** The heading being read; empty without a table of contents. */
  section: string;
  /** Something to know about what is being read. It stands where the heading does. */
  note?: ReactNode;
  onOpenContents: () => void;
  /** How large the text or the pages are. */
  look: ReactNode;
  /** What only this way of reading has. */
  children?: ReactNode;
  /**
   * The search field while searching, or the tools of the pen while it is on. A narrow toolbar has
   * room for nothing else.
   */
  middle: ReactNode;
  onFind: () => void;
  narrow: boolean;
}

export function ReaderToolbar({
  resourceId,
  page,
  pageCount,
  onGoToPage,
  panelOpen,
  onTogglePanel,
  section,
  note,
  onOpenContents,
  look,
  children,
  middle,
  onFind,
  narrow,
}: ReaderToolbarProps) {
  const { t } = useLingui();
  // The box names the page as printed in the book, when the PDF stores that.
  const pages = usePageNames();
  const labels = pages.labels(resourceId);
  const label = pages.short(resourceId, page);
  const [draft, setDraft] = useState(label);
  useEffect(() => setDraft(label), [label, page]);

  function submit() {
    // Left as it was: stay, even if another page carries the same number.
    if (draft.trim() === label) return;
    const found = pageCount > 0 ? findPage(labels, draft, page) : null;
    const target = found === null ? page : Math.min(pageCount, found);
    setDraft(label);
    if (target !== page) onGoToPage(target);
  }

  const panelLabel = t({
    message: 'Contents and highlights',
    comment: 'Button that opens the PDF reader’s side panel',
  });

  if (middle && narrow) {
    return (
      <div className="flex h-10 shrink-0 items-center border-b border-stone-200 px-2 text-sm text-stone-600">
        {middle}
      </div>
    );
  }

  return (
    // On two lines where one is too narrow for its tools, as with a large interface. Not where the
    // section is named: a long name would take a line of its own, and move the pages that name it.
    <div
      className={`flex shrink-0 items-center gap-1 border-b border-stone-200 px-2 text-sm text-stone-600 ${narrow ? 'min-h-10 flex-wrap py-1' : 'h-10'}`}
    >
      <ToolButton
        aria-label={panelLabel}
        title={panelLabel}
        aria-pressed={panelOpen}
        onClick={onTogglePanel}
      >
        <SidebarIcon size={16} />
      </ToolButton>

      <form
        className="ms-1 flex shrink-0 items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          type="text"
          inputMode={labels.length > 0 ? 'text' : 'numeric'}
          aria-label={t`Current page`}
          title={
            labels.length > 0
              ? t({
                  message: 'Printed page number, or a PDF page',
                  comment:
                    'Tooltip of the page number box: it accepts the number printed in the book or the page’s place in the file',
                })
              : undefined
          }
          style={{ width: `${Math.min(Math.max(label.length, 2), 10) + 2}ch` }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={submit}
          className="h-6 rounded-lg bg-tint text-center tabular-nums text-tint-words outline-none hover:bg-tint-over focus:bg-white focus:outline-2 focus:outline-nuqta"
        />
        <span className="tabular-nums text-stone-500">
          {labels.length > 0 ? (
            <Trans comment="After a box with the page number printed in the book: the page’s place in the PDF file, e.g. “(42 of 120)”">
              ({page} of {ph({ pageCount: pageCount || '–' })})
            </Trans>
          ) : (
            <Trans comment="After the current page number box: page 3 of 120">
              of {ph({ pageCount: pageCount || '–' })}
            </Trans>
          )}
        </span>
      </form>

      {middle ? (
        <div className="mx-2 flex max-w-md min-w-0 flex-1">{middle}</div>
      ) : note ? (
        // It takes the room that is left, and no line of its own.
        <div className="@container ms-1 min-w-7 flex-1 basis-0">{note}</div>
      ) : section && !narrow ? (
        <button
          type="button"
          onClick={onOpenContents}
          dir="auto"
          className="ms-2 min-w-0 cursor-pointer truncate rounded-control px-2 py-1 text-start text-stone-500 hover:bg-tint hover:text-tint-words"
        >
          {section}
        </button>
      ) : null}

      <div className="ms-auto flex shrink-0 items-center gap-0.5">
        {look}

        <span className="mx-1 h-4 w-px bg-stone-200" aria-hidden />

        {middle ? null : (
          <ToolButton
            aria-label={t`Find in this file`}
            title={t({
              message: `Find in this file (${ph({ shortcut: `${MOD}F` })})`,
              comment: 'shortcut is a keyboard shortcut such as Ctrl+F',
            })}
            onClick={onFind}
          >
            <SearchIcon size={16} />
          </ToolButton>
        )}

        {children}
      </div>
    </div>
  );
}

/** How large the pages are. */
export function ZoomControls({
  zoom,
  onZoom,
  onStep,
  narrow,
}: {
  zoom: Zoom;
  onZoom: (zoom: Zoom) => void;
  onStep: (direction: 1 | -1) => void;
  narrow: boolean;
}) {
  const { t } = useLingui();
  const format = useFormatters();
  const percent = (value: number) =>
    format.number(value, { style: 'percent', maximumFractionDigits: 0 });
  return (
    <>
      {narrow ? null : (
        <ToolButton aria-label={t`Zoom out`} title={t`Zoom out`} onClick={() => onStep(-1)}>
          <MinusIcon size={16} />
        </ToolButton>
      )}
      <MenuRoot>
        <MenuTrigger
          aria-label={t({ message: 'Zoom', context: 'PDF zoom menu' })}
          render={
            <Button
              variant="ghost"
              more={<ChevronDownIcon size={11} />}
              className="min-w-16 px-1.5 tabular-nums"
            />
          }
        >
          {zoom === 'fit' ? (
            <Trans comment="PDF zoom: the page is as wide as the reader">Fit width</Trans>
          ) : (
            percent(zoom)
          )}
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={() => onZoom('fit')}>
            <Trans comment="PDF zoom: the page is as wide as the reader">Fit width</Trans>
          </MenuItem>
          <MenuSeparator />
          {ZOOM_LEVELS.map((level) => (
            <MenuItem key={level} onClick={() => onZoom(level)}>
              {percent(level)}
            </MenuItem>
          ))}
        </MenuPopup>
      </MenuRoot>
      {narrow ? null : (
        <ToolButton aria-label={t`Zoom in`} title={t`Zoom in`} onClick={() => onStep(1)}>
          <PlusIcon size={16} />
        </ToolButton>
      )}
    </>
  );
}

/** The next drag draws an area, wherever it starts. */
export function AreaButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const { t } = useLingui();
  return (
    <ToolButton
      aria-label={t`Select an area`}
      title={t`Select an area (or hold Alt while dragging)`}
      aria-pressed={on}
      onClick={onToggle}
    >
      <CropIcon size={16} />
    </ToolButton>
  );
}

/** The pen, to draw on the pages. */
export function DrawButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const { t } = useLingui();
  const label = t({ message: 'Draw', comment: 'Button that turns on the pen to draw on pages' });
  return (
    <ToolButton aria-label={label} title={label} aria-pressed={on} onClick={onToggle}>
      <PenIcon size={16} />
    </ToolButton>
  );
}

export function ToolButton({ children, ...props }: Omit<ButtonProps, 'variant' | 'icon'>) {
  return <Button variant="ghost" icon={children} {...props} />;
}
