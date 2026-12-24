import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { Editor } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BLOCK_GROUP_LABELS, BLOCK_GROUPS, type BlockCommand } from './note-blocks.ts';

const MENU_WIDTH = 288;
/** All that a chat has in it without plugins from outside. */
const MENU_MAX_HEIGHT = 376;
const GAP = 6;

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

/** Places a popup under the caret, or above it when there is no room below. */
export function placeAtCaret(caret: CaretRect | null, width: number, maxHeight: number) {
  if (!caret) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const start = caret.isRtl ? caret.left + 10 - width : caret.left - 10;
  const left = Math.max(8, Math.min(start, vw - width - 8));
  const below = vh - caret.bottom - GAP;
  if (below >= Math.min(maxHeight, 220) || below >= caret.top) {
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

/** The "/" block menu: grouped, filtered as you type, anchored at the caret. */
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
}) {
  const { t } = useLingui();
  const listRef = useRef<HTMLDivElement | null>(null);
  const place = placeAtCaret(caret, MENU_WIDTH, MENU_MAX_HEIGHT);

  useLayoutEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!place) return null;
  const grouped = !query;
  let index = -1;
  const groupTitle = (group: string) => {
    const label = groupLabels?.[group] ?? DEFAULT_GROUP_LABELS[group];
    return label ? t(label) : group;
  };

  return createPortal(
    <div
      ref={listRef}
      role="listbox"
      aria-label={ariaLabel ?? t`Insert a block`}
      data-note-popover="true"
      style={{ ...place, width: MENU_WIDTH, position: 'fixed' }}
      className="fairuz-sheet z-50 overflow-y-auto overscroll-contain p-1"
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
                  className={`fairuz-row ${compact ? '' : 'gap-2.5 px-1.5'}`}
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
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-tint text-tool">
                        <Icon size={16} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">{item.label}</span>
                        <span className="block truncate text-2xs text-stone-500">{item.hint}</span>
                      </span>
                      {item.shortcut ? (
                        <kbd className="shrink-0 font-sans text-2xs text-stone-500">
                          {item.shortcut}
                        </kbd>
                      ) : null}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        );
      })}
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
