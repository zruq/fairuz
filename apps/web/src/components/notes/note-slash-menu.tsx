import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { Editor } from '@tiptap/react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SearchIcon } from '../ui/icons.tsx';
import { BLOCK_GROUP_LABELS, BLOCK_GROUPS, type BlockCommand } from './note-blocks.ts';

const MENU_WIDTH = 288;
/** Room for a hint such as “Display LaTeX on its own line” beside its icon. */
const WIDE_MENU_WIDTH = 312;
/** All that a chat has in it without plugins from outside. */
const MENU_MAX_HEIGHT = 376;
const GAP = 6;
/** The field for a search, with the room under it. */
const SEARCH_HEIGHT = 41;

export interface CaretRect {
  left: number;
  top: number;
  bottom: number;
  /** The text there runs from right to left. */
  isRtl: boolean;
}

export function caretRectAt(editor: Editor, pos: number): CaretRect | null {
  if (editor.isDestroyed) return null;
  try {
    const at = Math.min(pos, editor.state.doc.content.size);
    const { left, top, bottom } = editor.view.coordsAtPos(at);
    const { node } = editor.view.domAtPos(at);
    const element = node instanceof Element ? node : node.parentElement;
    return {
      left,
      top,
      bottom,
      isRtl: element !== null && getComputedStyle(element).direction === 'rtl',
    };
  } catch {
    return null;
  }
}

/** The same for a button that opens a menu: its icon is where a caret would be. */
export function buttonRect(button: HTMLElement): CaretRect {
  const { left, right, top, bottom } = button.getBoundingClientRect();
  const isRtl = getComputedStyle(button).direction === 'rtl';
  return { left: isRtl ? right - 10 : left + 10, top, bottom, isRtl };
}

/** With this much room below, a popup opens there, although it has to be scrolled. */
const ENOUGH = 220;

/** Places a popup under the caret, or above it when there is not enough room below. */
export function placeAtCaret(
  caret: CaretRect | null,
  width: number,
  maxHeight: number,
  enough = ENOUGH,
) {
  if (!caret) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const start = caret.isRtl ? caret.left + 10 - width : caret.left - 10;
  const left = Math.max(8, Math.min(start, vw - width - 8));
  const below = vh - caret.bottom - GAP;
  if (below >= Math.min(maxHeight, enough) || below >= caret.top) {
    return { left, top: caret.bottom + GAP, maxHeight: Math.min(maxHeight, below - 8) };
  }
  return {
    left,
    bottom: vh - caret.top + GAP,
    maxHeight: Math.min(maxHeight, caret.top - GAP - 8),
  };
}

/**
 * Section titles for group ids the menu knows. Group ids are English strings shared with other
 * menus; ids missing here (and from `groupLabels`) are shown as they are.
 */
const DEFAULT_GROUP_LABELS: Readonly<Record<string, MessageDescriptor>> = {
  ...BLOCK_GROUP_LABELS,
  'Ask for': msg({
    message: 'Ask for',
    context: 'title of a list: a plan, a glossary',
    comment:
      'Section of the / menu in the chat box, and of search: what the tutor makes on request',
  }),
  'Add to message': msg({
    message: 'Add to message',
    comment: 'Section of the / menu in the chat box: an image, a file or note, an equation',
  }),
};

/** The "/" block menu: grouped, filtered as you type, anchored at the caret or at a `+`. */
export function SlashMenu({
  caret,
  items,
  activeIndex,
  query,
  onHover,
  onPick,
  groups = BLOCK_GROUPS,
  groupLabels,
  ariaLabel,
  compact = false,
  search = null,
}: {
  caret: CaretRect;
  items: BlockCommand[];
  activeIndex: number;
  query: string;
  onHover: (index: number) => void;
  onPick: (item: BlockCommand) => void;
  /** Section order while nothing is typed after the trigger. */
  groups?: readonly string[];
  /** Translated section titles by group id, over the built-in block and study-aid titles. */
  groupLabels?: Readonly<Record<string, MessageDescriptor>>;
  /** Defaults to "Insert a block". */
  ariaLabel?: string;
  /** One line per entry with a bare icon and the hint beside it (chat, where space is short). */
  compact?: boolean;
  /** A field of its own for what they look for. Without it, that is typed after the `/`. */
  search?: { change: (query: string) => void; leave: () => void } | null;
}) {
  const { t } = useLingui();
  const listRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const width = compact ? MENU_WIDTH : WIDE_MENU_WIDTH;
  const height = MENU_MAX_HEIGHT + (search ? SEARCH_HEIGHT : 0);
  // Nobody writes where a button is, so there it can take the side on which all of it is seen.
  const place = placeAtCaret(caret, width, height, search ? height : undefined);

  useLayoutEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!place) return null;
  const grouped = !query.trim();
  let index = -1;
  const groupTitle = (group: string) => {
    const label = groupLabels?.[group] ?? DEFAULT_GROUP_LABELS[group];
    return label ? t(label) : group;
  };

  const sheet = {
    'data-note-popover': 'true',
    style: { ...place, width, position: 'fixed' },
  } as const;
  const list = (
    <div
      ref={listRef}
      id={listId}
      role="listbox"
      aria-label={ariaLabel ?? t`Insert a block`}
      {...(search ? undefined : sheet)}
      className={`overflow-y-auto overscroll-contain p-1 ${search ? 'min-h-0' : 'fairuz-sheet z-50'}`}
    >
      {(grouped ? groups : [null]).map((group) => {
        const groupItems = group ? items.filter((i) => i.group === group) : items;
        if (groupItems.length === 0) return null;
        return (
          <div
            key={group ?? 'matches'}
            role="group"
            aria-label={group ? groupTitle(group) : t`Matching blocks`}
            className="not-first:mt-2"
          >
            {group ? (
              <div className="px-2.25 pt-1.5 pb-0.75 text-2xs text-stone-600">
                {groupTitle(group)}
              </div>
            ) : null}
            {groupItems.map((item) => {
              index += 1;
              const i = index;
              const selected = i === activeIndex;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  id={`${listId}-${i}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => {
                    if (!selected) onHover(i);
                  }}
                  onClick={() => onPick(item)}
                  title={compact ? item.hint : undefined}
                  data-highlighted={selected || undefined}
                  className={`fairuz-row ${compact ? '' : 'group gap-2.5 px-1.5 py-1.25'}`}
                >
                  {compact ? (
                    <>
                      <Icon size={14} />
                      <span className="min-w-0 flex-1 truncate" dir="auto">
                        {item.label}
                      </span>
                      {item.hint ? (
                        <span className="max-w-[45%] shrink-0 truncate text-2xs text-stone-500">
                          {item.hint}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <>
                      {/* White on the row under the pointer, so that the row is seen at once. */}
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-off text-tool group-data-highlighted:bg-sheet">
                        <Icon size={16} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-xs font-medium">
                            {item.label}
                          </span>
                          {item.shortcut ? (
                            // On the label's line, so that the hint keeps the whole width, and
                            // only on the row they are at: on every row it was a column of noise.
                            <kbd
                              dir="ltr"
                              className="shrink-0 rounded-md bg-sheet px-1.5 font-sans text-2xs leading-4 whitespace-nowrap text-stone-600 opacity-0 group-data-highlighted:opacity-100"
                            >
                              {item.shortcut}
                            </kbd>
                          ) : null}
                        </span>
                        <span className="block truncate text-2xs text-stone-500">{item.hint}</span>
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
  if (!search) return createPortal(list, document.body);
  const searchName = t({ message: 'Search…', comment: 'The field at the top of the menu of a +' });
  return createPortal(
    <div
      {...sheet}
      // The field is at the button, also above it, and stays there while the list gets shorter.
      className={`fairuz-sheet z-50 flex ${'bottom' in place ? 'flex-col-reverse' : 'flex-col'}`}
      // Only the field takes the focus, so that a click beside a row leaves the menu open.
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
    >
      {/* Part of the menu rather than a field in it: a line parts it from the list. */}
      <label
        className={`flex h-10 shrink-0 cursor-text items-center gap-2 border-tint px-3.5 text-tool ${'bottom' in place ? 'border-t' : 'border-b'}`}
      >
        <SearchIcon size={15} className="shrink-0" />
        <input
          // They pressed a button for this, and go on by typing.
          autoFocus
          type="search"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={items.length > 0 ? `${listId}-${activeIndex}` : undefined}
          aria-autocomplete="list"
          aria-label={searchName}
          placeholder={searchName}
          dir="auto"
          value={query}
          onChange={(e) => search.change(e.target.value)}
          onBlur={search.leave}
          className="min-w-0 flex-1 bg-transparent text-sm text-stone-900 caret-nuqta outline-none placeholder:text-stone-500 [&::-webkit-search-cancel-button]:hidden"
        />
      </label>
      {items.length > 0 ? (
        list
      ) : (
        <p role="status" className="px-3 py-5 text-center text-xs text-stone-500">
          {t`No results`}
        </p>
      )}
    </div>,
    document.body,
  );
}

/** Keeps a caret-anchored popup in place while the page scrolls or resizes. */
export function useTrackedCaret(getCaret: (() => CaretRect | null) | null): CaretRect | null {
  const [caret, setCaret] = useState<CaretRect | null>(null);
  const getRef = useRef(getCaret);
  getRef.current = getCaret;

  useEffect(() => {
    if (!getCaret) {
      setCaret(null);
      return;
    }
    const update = () => setCaret(getRef.current?.() ?? null);
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [getCaret]);

  return caret;
}
