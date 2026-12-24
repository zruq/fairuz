import { noteUse } from '../../state/reading-time.ts';
import type { OpenPart } from './use-text-column.ts';

export interface FrameHandlers {
  /** A press on the text: whatever was open or shown has done its job. */
  onPress: () => void;
  /** Text was selected. */
  onSelect: (open: OpenPart, range: Range) => void;
  /** A press that selected nothing, at a point of the part. */
  onTap: (open: OpenPart, point: { x: number; y: number; target: Element }) => void;
  onLink: (open: OpenPart, link: Element) => void;
  /** The pointer or the focus is on a link, or no longer. */
  onPointLink: (open: OpenPart, link: Element | null) => void;
  /** Whether a click at this point would open something. */
  isActive: (open: OpenPart, point: { x: number; y: number }) => boolean;
  onZoom: (direction: 1 | -1) => void;
}

const linkAt = (target: EventTarget | null): Element | null =>
  // Not `instanceof`: a frame has classes of its own.
  (target as Element | null)?.closest?.('a[href], area[href]') ?? null;

/** Turns of the wheel, in pixels, that make the text one size larger. */
const WHEEL_STEP = 80;

/** The wheel with Ctrl, or two fingers on a touchpad, makes the text larger or smaller. */
export function zoomWithWheel(
  target: Document | HTMLElement,
  onZoom: (direction: 1 | -1) => void,
  signal: AbortSignal,
): void {
  let turned = 0;
  target.addEventListener(
    'wheel',
    (event) => {
      const e = event as WheelEvent;
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      turned += e.deltaY;
      if (Math.abs(turned) < WHEEL_STEP) return;
      onZoom(turned < 0 ? 1 : -1);
      turned = 0;
    },
    { signal, passive: false },
  );
}

/**
 * Tells the reader what happens in a frame. A frame keeps its events to itself, so keys and presses
 * are also repeated on the frame's element: the window's shortcuts work, and its menus close.
 */
export function listenToFrame(open: OpenPart, handlers: () => FrameHandlers): () => void {
  const { document } = open;
  const frame = document.defaultView!.frameElement as HTMLElement;
  const over = new AbortController();
  const options = { signal: over.signal };
  /** The press that is ending selected something, so it does not also follow a link. */
  let selected = false;

  const repeatKey = (e: KeyboardEvent) => {
    const { type, key, code, location, repeat, isComposing } = e;
    const { ctrlKey, shiftKey, altKey, metaKey } = e;
    const again = new KeyboardEvent(type, {
      key,
      code,
      location,
      repeat,
      isComposing,
      ctrlKey,
      shiftKey,
      altKey,
      metaKey,
      bubbles: true,
      cancelable: true,
    });
    if (!frame.dispatchEvent(again)) e.preventDefault();
  };
  const repeatPress = (e: MouseEvent) => {
    const { left, top } = frame.getBoundingClientRect();
    const { button, buttons, detail } = e;
    const [clientX, clientY] = [left + e.clientX * open.scale, top + e.clientY * open.scale];
    const init = { button, buttons, detail, clientX, clientY };
    const Kind = e.type.startsWith('pointer') ? PointerEvent : MouseEvent;
    frame.dispatchEvent(new Kind(e.type, { ...init, bubbles: true, cancelable: true }));
  };
  document.addEventListener('keydown', repeatKey, options);
  document.addEventListener('keyup', repeatKey, options);
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click'] as const) {
    document.addEventListener(type, repeatPress, options);
  }

  for (const type of ['pointermove', 'wheel'] as const) {
    document.addEventListener(type, noteUse, { ...options, passive: true });
  }

  document.addEventListener(
    'pointerdown',
    (e) => {
      selected = false;
      if (e.button === 0) handlers().onPress();
    },
    options,
  );
  const takeSelection = () => {
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0).cloneRange();
    // From here on it is a tint, which stays when the learner goes on to the bar or the chat.
    selection.removeAllRanges();
    selected = true;
    handlers().onSelect(open, range);
  };
  document.addEventListener('pointerup', takeSelection, options);
  document.addEventListener('touchend', takeSelection, options);
  document.addEventListener(
    'click',
    (e) => {
      const link = linkAt(e.target);
      // Nothing in the frame leads anywhere by itself.
      if (link) e.preventDefault();
      if (selected) return;
      if (link) handlers().onLink(open, link);
      else handlers().onTap(open, { x: e.clientX, y: e.clientY, target: e.target as Element });
    },
    options,
  );
  document.addEventListener(
    'auxclick',
    (e) => {
      if (linkAt(e.target)) e.preventDefault();
    },
    options,
  );
  document.addEventListener('dragstart', (e) => e.preventDefault(), options);

  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.buttons !== 0) return;
      const { onPointLink, isActive } = handlers();
      onPointLink(open, linkAt(e.target));
      const cursor = isActive(open, { x: e.clientX, y: e.clientY }) ? 'pointer' : '';
      document.documentElement.style.cursor = cursor;
    },
    options,
  );
  document.documentElement.addEventListener(
    'pointerleave',
    () => handlers().onPointLink(open, null),
    options,
  );
  document.addEventListener(
    'focusin',
    (e) => handlers().onPointLink(open, linkAt(e.target)),
    options,
  );
  document.addEventListener('focusout', () => handlers().onPointLink(open, null), options);

  zoomWithWheel(document, (direction) => handlers().onZoom(direction), over.signal);
  return () => over.abort();
}
