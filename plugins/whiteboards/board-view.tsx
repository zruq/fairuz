import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { type ItemViewProps, type Tutor, useWords } from 'fairuz';
import { ToChat } from 'fairuz/next';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Canvas } from './canvas';
import { selectionPicture } from './picture';
import { showDrawing } from './show-drawing';
import { usesEscape } from './uses-escape';
import * as words from './words';

/** For so long after the learner did something, the tutor's drawing leaves the view where it is. */
const BUSY_MS = 3_000;

/** A whiteboard in its tab, or a sketch where it is in a note. */
export function BoardView({
  item,
  data,
  place,
  readOnly,
  onChange,
  onReady,
  header,
  controls,
  expanded = false,
  tutor,
  next,
}: ItemViewProps) {
  const container = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  /** Null until the saved drawing is on the canvas. */
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [selectedCount, setSelectedCount] = useState(0);
  const isInNote = place === 'note';
  const isAnswer = next?.isAnswer ?? false;
  useKeepPlace(container, api, isInNote, expanded, isAnswer);
  /** When the learner last did something here. */
  const lastUse = useRef(0);
  const use = () => {
    lastUse.current = Date.now();
  };

  return (
    <div
      ref={container}
      onPointerDownCapture={use}
      onPointerMoveCapture={(e) => {
        if (e.buttons > 0) use();
      }}
      onWheelCapture={use}
      onKeyDownCapture={use}
      className="h-full w-full"
    >
      <Canvas
        data={data}
        readOnly={readOnly}
        controls={isInNote ? controls : undefined}
        isExpanded={expanded}
        isAnswer={isAnswer}
        // A sketch was left where it fits in the note, which is another place in a tab.
        scrollToContent={item.inNote}
        onApi={(ready) => {
          apiRef.current = ready;
        }}
        onReady={() => {
          const ready = apiRef.current;
          if (!ready) return;
          setApi(ready);
          onReady({
            usesEscape: () => usesEscape(ready.getAppState()),
            show: (after, before) =>
              showDrawing(ready, after, before, Date.now() - lastUse.current < BUSY_MS),
          });
        }}
        onChange={onChange}
        onSelect={setSelectedCount}
      />
      {header
        ? createPortal(
            <BoardToChat api={api} tutor={tutor} hasSelection={selectedCount > 0} />,
            header,
          )
        : null}
    </div>
  );
}

/**
 * Excalidraw remembers where it is on the page and only follows the window. A note scrolls by itself,
 * and what is above a sketch can grow.
 */
function useKeepPlace(
  container: RefObject<HTMLDivElement | null>,
  api: ExcalidrawImperativeAPI | null,
  isInNote: boolean,
  expanded: boolean,
  isAnswer: boolean,
) {
  useEffect(() => {
    const el = container.current;
    if (!el || !api || !isInNote) return;
    const refresh = () => api.refresh();
    let frame = requestAnimationFrame(refresh);
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    });
    observer.observe(el);
    document.addEventListener('scroll', refresh, { capture: true, passive: true });
    window.addEventListener('resize', refresh);
    el.addEventListener('pointerenter', refresh);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('scroll', refresh, { capture: true });
      window.removeEventListener('resize', refresh);
      el.removeEventListener('pointerenter', refresh);
    };
  }, [container, api, isInNote]);

  useEffect(() => {
    if (!api || !isInNote) return;
    const el = container.current;
    let frame = 0;
    let framesLeft = 20;
    const center = () => {
      api.refresh();
      // It learns its new size a moment later, and centres for the size it knows.
      const { width, height } = api.getAppState();
      const isSizeKnown =
        !el || (Math.abs(width - el.clientWidth) < 1 && Math.abs(height - el.clientHeight) < 1);
      if (!isSizeKnown && framesLeft > 0) {
        framesLeft -= 1;
        frame = requestAnimationFrame(center);
        return;
      }
      if (api.getSceneElements().length === 0) return;
      // One that is larger than the canvas would show a corner of itself. In a note there is little
      // room, and it would be too small to go on with.
      if (isAnswer && el) {
        api.scrollToContent(undefined, {
          fitToContent: true,
          animate: false,
          canvasOffsets: besidePanels(el),
        });
      } else api.scrollToContent();
    };
    frame = requestAnimationFrame(center);
    return () => cancelAnimationFrame(frame);
  }, [container, api, isInNote, expanded, isAnswer]);
}

/** The tools lie over the edges of the canvas, and the colours over the corner where writing begins. */
function besidePanels(canvas: HTMLElement) {
  const edge = { top: 60, bottom: 60, left: 24, right: 24 };
  const panel = canvas.querySelector('.App-menu__left')?.getBoundingClientRect();
  if (!panel || panel.width === 0) return edge;
  const { left, right } = canvas.getBoundingClientRect();
  // At the right in Arabic.
  const isAtLeft = panel.left - left < right - panel.right;
  return isAtLeft
    ? { ...edge, left: panel.right - left + 12 }
    : { ...edge, right: right - panel.left + 12 };
}

/** Puts a picture of the board in a chat, or of what is selected on it. */
function BoardToChat({
  api,
  tutor,
  hasSelection,
}: {
  api: ExcalidrawImperativeAPI | null;
  tutor: Tutor;
  hasSelection: boolean;
}) {
  const { say } = useWords();

  async function picture(): Promise<Blob | null> {
    if (!api) return null;
    const tell = (message: string) => api.setToast({ message, closable: true, duration: 2500 });
    try {
      const drawn = await selectionPicture(api);
      if (!drawn) tell(say(words.drawFirst));
      return drawn;
    } catch (err) {
      tell(err instanceof Error ? err.message : say(words.couldNotAdd));
      return null;
    }
  }

  return (
    <ToChat
      tutor={tutor}
      what={picture}
      disabled={!api}
      title={hasSelection ? say(words.addSelected) : undefined}
    />
  );
}
