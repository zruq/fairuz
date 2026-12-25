import { useLingui } from '@lingui/react/macro';
import { type KeyboardEvent, type PointerEvent, type RefObject, useRef } from 'react';
import { TUTOR_PANE_MAX_WIDTH, TUTOR_PANE_MIN_WIDTH } from '../state/layout-preferences.ts';

interface PaneResizeHandleProps {
  /** The pane this handle sits on the leading edge of. */
  paneRef: RefObject<HTMLElement | null>;
  /** Width while dragging (not saved yet). */
  onDrag: (width: number) => void;
  /** Width to keep once the drag or key press ends. */
  onCommit: (width: number) => void;
  /** Back to the size that follows the window. */
  onReset: () => void;
}

const KEY_STEP = 32;
/** Space the pane next to this one keeps, in CSS pixels (20rem). */
const NEIGHBOUR_MIN_WIDTH = 320;

function isRtl(el: HTMLElement): boolean {
  return getComputedStyle(el).direction === 'rtl';
}

/** Widest the pane can grow before squeezing the pane beside it below its minimum. */
function maxWidthFor(pane: HTMLElement): number {
  const neighbour = pane.previousElementSibling;
  const room = neighbour
    ? pane.getBoundingClientRect().width +
      neighbour.getBoundingClientRect().width -
      NEIGHBOUR_MIN_WIDTH
    : TUTOR_PANE_MAX_WIDTH;
  return Math.max(TUTOR_PANE_MIN_WIDTH, Math.min(TUTOR_PANE_MAX_WIDTH, room));
}

/**
 * Drag handle on the inline-start edge of a side pane. Drag, or focus it and use the arrow keys;
 * double-click returns to the default width.
 */
export function PaneResizeHandle({ paneRef, onDrag, onCommit, onReset }: PaneResizeHandleProps) {
  const { t } = useLingui();
  const drag = useRef<{
    startX: number;
    startWidth: number;
    width: number;
    max: number;
    dir: 1 | -1;
  } | null>(null);

  function clamp(width: number, max: number): number {
    return Math.min(max, Math.max(TUTOR_PANE_MIN_WIDTH, width));
  }

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    const pane = paneRef.current;
    if (!pane || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const startWidth = pane.getBoundingClientRect().width;
    // The pane sits at the inline end, so dragging toward the start widens it.
    drag.current = {
      startX: e.clientX,
      startWidth,
      width: startWidth,
      max: maxWidthFor(pane),
      dir: isRtl(pane) ? 1 : -1,
    };
    document.documentElement.dataset.resizing = 'col';
  }

  function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state) return;
    state.width = clamp(state.startWidth + (e.clientX - state.startX) * state.dir, state.max);
    onDrag(state.width);
  }

  function endDrag() {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    delete document.documentElement.dataset.resizing;
    if (Math.abs(state.width - state.startWidth) >= 1) onCommit(state.width);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const pane = paneRef.current;
    if (!pane) return;
    const width = pane.getBoundingClientRect().width;
    const max = maxWidthFor(pane);
    const towardStart = isRtl(pane) ? 'ArrowRight' : 'ArrowLeft';
    const towardEnd = isRtl(pane) ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === towardStart) onCommit(clamp(width + KEY_STEP, max));
    else if (e.key === towardEnd) onCommit(clamp(width - KEY_STEP, max));
    else if (e.key === 'Home') onCommit(TUTOR_PANE_MIN_WIDTH);
    else if (e.key === 'Enter') onReset();
    else return;
    e.preventDefault();
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t`Resize chat`}
      aria-valuemin={TUTOR_PANE_MIN_WIDTH}
      aria-valuemax={TUTOR_PANE_MAX_WIDTH}
      aria-valuenow={Math.round(paneRef.current?.getBoundingClientRect().width ?? 0)}
      tabIndex={0}
      title={t`Drag to resize. Double-click to reset.`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
      className="group absolute inset-y-0 start-0 z-20 w-2 -translate-x-1/2 cursor-col-resize touch-none outline-none rtl:translate-x-1/2"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 start-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors group-hover:bg-nuqta/60 group-focus-visible:bg-nuqta group-active:bg-nuqta rtl:translate-x-1/2"
      />
    </div>
  );
}
