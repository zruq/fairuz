import { Trans, useLingui } from '@lingui/react/macro';
import type { AssessmentItem, RunAnswer, RunSketches } from '@fairuz/contracts';
import { useSearch } from '@tanstack/react-router';
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { copyOf } from '../../../plugins/items/item-content.ts';
import { useTutor } from '../../../plugins/items/use-tutor.tsx';
import { PluginPart } from '../../../plugins/plugin-part.tsx';
import type { Item, ItemData, ItemViewHandle } from '../../../plugins/plugin.ts';
import { useAutosave } from '../../../state/autosave.ts';
import { useCoversRest, useDesk } from '../../frame/desk-place.tsx';
import { Button } from '../../ui/button.tsx';
import { ChatIcon } from '../../ui/icons.tsx';
import { Opening } from '../../ui/opening.tsx';
import { isSketch, type Sketches, sketchSaveKey, type SketchStart } from './use-sketches.ts';
import { QuestionWords } from './worksheet.tsx';
import './sketch.css';

/** After the last change, as for an item of a plugin. */
const SAVE_DELAY_MS = 800;

const AS_ANSWER = { isAnswer: true };

/**
 * Where an answer is drawn: the canvas over the whole window, with the question and what is written
 * beside it. What is drawn is saved all the while, so there is only one way out, and nothing to lose
 * on it.
 */
export function SketchDesk(props: SketchDeskProps) {
  const place = useDesk((s) => s.place);
  return place && createPortal(<Desk {...props} />, place);
}

interface SketchDeskProps {
  item: AssessmentItem;
  number: number;
  answer: RunAnswer;
  runId: string | null;
  sketches: RunSketches;
  desk: Sketches['desk'];
  onClose: () => Promise<void>;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  /** The time that is left, in a timed quiz. */
  clock?: ReactNode;
  /** The rest of the card: what they write, and what goes with it. */
  children: ReactNode;
}

function Desk({
  item,
  number,
  answer,
  runId,
  sketches,
  desk,
  onClose,
  onJumpToPage,
  clock,
  children,
}: SketchDeskProps) {
  const { t } = useLingui();
  const { hasPanel, showsChat } = useDesk();
  const [start, setStart] = useState<SketchStart | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const handle = useRef<ItemViewHandle | null>(null);
  useCoversRest();

  const loadRef = useRef(desk.load);
  loadRef.current = desk.load;
  const load = useCallback(() => {
    let isWanted = true;
    setHasFailed(false);
    loadRef.current(item.id).then(
      (loaded) => isWanted && setStart(loaded),
      (err: unknown) => {
        console.error('[fairuz] a sketch could not be opened:', err);
        if (isWanted) setHasFailed(true);
      },
    );
    return () => {
      isWanted = false;
    };
  }, [item.id]);
  useEffect(load, [load]);

  async function close() {
    if (isClosing) return;
    setIsClosing(true);
    setError(null);
    try {
      await onClose();
    } catch (err) {
      console.error('[fairuz] a sketch could not be saved:', err);
      setError(t`The sketch could not be saved.`);
    } finally {
      setIsClosing(false);
    }
  }

  /** Before the canvas gets it, which would end a selection with it and forget that there was one. */
  function onKeyDownCapture(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== 'Escape' || !e.currentTarget.contains(e.target as Node)) return;
    if (handle.current?.usesEscape?.()) return;
    e.preventDefault();
    e.stopPropagation();
    void close();
  }

  const chatName = showsChat ? t`Hide the chat` : t`Show the chat`;
  const controls = (
    <div className="pointer-events-auto flex items-center gap-1 whitespace-nowrap fairuz-sheet p-1">
      {clock ? <span className="flex px-2">{clock}</span> : null}
      {hasPanel ? (
        <Button
          variant="ghost"
          icon={<ChatIcon size={16} />}
          onClick={() => useDesk.setState({ showsChat: !showsChat })}
          aria-expanded={showsChat}
          aria-label={chatName}
          title={chatName}
        />
      ) : null}
      <Button variant="primary" busy={isClosing} disabled={isClosing} onClick={() => void close()}>
        {t({ message: 'Done', context: 'finish editing' })}
      </Button>
    </div>
  );

  return (
    <section aria-label={t`Sketch for question ${number}`} className="sketch-desk">
      <div className="sketch-side">
        <QuestionWords
          item={item}
          number={number}
          onJumpToPage={onJumpToPage}
          className="sketch-question"
        />
        {children}
        {error ? (
          <p role="alert" className="mt-4 ps-13 pe-5 text-sm text-danger-words">
            {error}
          </p>
        ) : null}
      </div>
      <div className="sketch-canvas" onKeyDownCapture={onKeyDownCapture}>
        {start ? (
          <SketchCanvas
            itemId={item.id}
            runId={runId}
            start={start}
            // One that was taken out of the answer goes back in with Done, also when nothing changed.
            isPictured={
              start.data === null ||
              (isSketch(sketches, item.id, answer) && sketches[item.id]!.drawingId !== null)
            }
            title={t`Sketch for question ${number}`}
            desk={desk}
            controls={controls}
            handleRef={handle}
            onSaved={(isSaved) => setError(isSaved ? null : t`The sketch could not be saved.`)}
          />
        ) : (
          <>
            <div className="absolute end-3 top-3">{controls}</div>
            <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-stone-600">
              {hasFailed ? (
                <>
                  <p role="alert">
                    <Trans>The sketch could not be opened.</Trans>
                  </p>
                  <Button onClick={load}>
                    <Trans>Try again</Trans>
                  </Button>
                </>
              ) : (
                <Opening />
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function SketchCanvas({
  itemId,
  runId,
  start,
  isPictured,
  title,
  desk,
  controls,
  handleRef,
  onSaved,
}: {
  itemId: string;
  runId: string | null;
  start: SketchStart;
  /** The answer has a picture of what is on the canvas to begin with. */
  isPictured: boolean;
  title: string;
  desk: Sketches['desk'];
  controls: ReactNode;
  handleRef: RefObject<ItemViewHandle | null>;
  onSaved: (isSaved: boolean) => void;
}) {
  const { drawing } = start;
  const { pluginId, kind, is } = drawing;
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId }) ?? '';
  const { tutor, watch, notice } = useTutor({ pluginId, projectId, item: null });
  const [item] = useState((): Item => {
    const now = new Date().toISOString();
    // As one in a note, whose drawing is brought into view: it was left in another window size.
    return { id: '', kind, projectId, title, inNote: true, createdAt: now, updatedAt: now };
  });
  const [data] = useState(() => copyOf(start.data));

  /** What is on the canvas, once anything was drawn on it. */
  const read = useRef<(() => ItemData) | null>(null);
  /** What the answer has a picture of. */
  const pictured = useRef<unknown>(isPictured ? null : undefined);
  const autosave = useAutosave(
    sketchSaveKey(runId, itemId),
    async () => {
      if (!read.current) return;
      try {
        await desk.save(itemId, drawing, read.current());
        onSaved(true);
      } catch (err) {
        onSaved(false);
        throw err;
      }
    },
    SAVE_DELAY_MS,
    () => read.current?.() ?? null,
  );
  // What a view gets stays the same while it is open: it may say something each time that changes.
  const change = useCallback(
    (next: () => ItemData) => {
      // One of its own for each change, to tell what there is a picture of.
      read.current = () => next();
      autosave.touch();
    },
    [autosave],
  );
  const ready = useCallback(
    (handle: ItemViewHandle | null) => {
      handleRef.current = handle;
    },
    [handleRef],
  );

  useEffect(() => {
    if (start.isUnsaved && start.data) change(() => start.data!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const settle = async () => {
    await autosave.flush();
    const now = read.current;
    if (pictured.current === now) return;
    const drawn = now?.() ?? start.data;
    if (drawn) await desk.picture(itemId, drawing, drawn);
    pictured.current = now;
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const register = desk.settleRef;
  useEffect(() => {
    const settleNow = () => settleRef.current();
    register.current = settleNow;
    return () => {
      if (register.current === settleNow) register.current = null;
    };
  }, [register]);

  return (
    <PluginPart pluginId={pluginId} controls={controls}>
      <div className="relative h-full" data-own-find={is.hasFind || undefined} {...watch}>
        <is.View
          item={item}
          data={data}
          place="note"
          expanded
          readOnly={false}
          onChange={change}
          onReady={ready}
          header={null}
          subtitle={null}
          controls={controls}
          tutor={tutor}
          next={AS_ANSWER}
        />
        {notice}
      </div>
    </PluginPart>
  );
}
