import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { Button, type ItemViewProps, type Tutor, useWords } from 'fairuz';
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
}: ItemViewProps) {
  const container = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  /** Null until the saved drawing is on the canvas. */
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [selectedCount, setSelectedCount] = useState(0);
  const isInNote = place === 'note';
  useKeepPlace(container, api, isInNote, expanded);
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
            <SendToChat api={api} tutor={tutor} hasSelection={selectedCount > 0} />,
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
      if (api.getSceneElements().length > 0) api.scrollToContent();
    };
    frame = requestAnimationFrame(center);
    return () => cancelAnimationFrame(frame);
  }, [container, api, isInNote, expanded]);
}

function SendToChat({
  api,
  tutor,
  hasSelection,
}: {
  api: ExcalidrawImperativeAPI | null;
  tutor: Tutor;
  hasSelection: boolean;
}) {
  const { say } = useWords();
  const [isSending, setIsSending] = useState(false);

  async function send() {
    if (!api || isSending) return;
    setIsSending(true);
    const tell = (message: string) => api.setToast({ message, closable: true, duration: 2500 });
    try {
      const picture = await selectionPicture(api);
      if (!picture) {
        tell(say(words.drawFirst));
        return;
      }
      await tutor.sendToChat(picture);
      tell(say(words.attached));
    } catch (err) {
      tell(err instanceof Error ? err.message : say(words.couldNotSend));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <Button
      variant="primary"
      icon="send"
      busy={isSending}
      disabled={isSending || !api}
      onClick={() => void send()}
      title={say(words.attachImage)}
    >
      {say(isSending ? words.sending : hasSelection ? words.sendSelection : words.sendWhiteboard)}
    </Button>
  );
}
