import { Trans, useLingui } from '@lingui/react/macro';
import { useSearch } from '@tanstack/react-router';
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { copyOf } from '../../../plugins/items/item-content.ts';
import { useTutor } from '../../../plugins/items/use-tutor.tsx';
import type { Item, ItemData, ItemViewHandle } from '../../../plugins/plugin.ts';
import { PluginPart } from '../../../plugins/plugin-part.tsx';
import { useAutosave } from '../../../state/autosave.ts';
import { Button } from '../../ui/button.tsx';
import { Opening } from '../../ui/opening.tsx';
import {
  type AnswerDeskState,
  type SketchRef,
  sketchSaveKey,
  type SketchStart,
} from './use-answer-desk.ts';

/** After the last change, as for an item of a plugin. */
const SAVE_DELAY_MS = 800;

/** So often a picture is made again because they drew meanwhile. */
const ROUNDS = 3;

const AS_ANSWER = { isAnswer: true };

interface AnswerCanvasProps {
  sketch: SketchRef;
  title: string;
  runId: string | null;
  /** The answer has a picture of what is on the canvas to begin with. */
  isPictured: boolean;
  desk: AnswerDeskState;
}

/** A sketch while they draw it, in its place in the text of the answer. */
export function AnswerCanvas(props: AnswerCanvasProps) {
  const { desk, title } = props;
  const { itemId, sketchId } = props.sketch;
  const [start, setStart] = useState<SketchStart | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  const handle = useRef<ItemViewHandle | null>(null);

  const loadRef = useRef(desk.canvas.load);
  loadRef.current = desk.canvas.load;
  const load = useCallback(() => {
    let isWanted = true;
    setHasFailed(false);
    loadRef.current({ itemId, sketchId }).then(
      (loaded) => isWanted && setStart(loaded),
      (err: unknown) => {
        console.error('[fairuz] a sketch could not be opened:', err);
        if (isWanted) setHasFailed(true);
      },
    );
    return () => {
      isWanted = false;
    };
  }, [itemId, sketchId]);
  useEffect(load, [load]);

  // Once the field is on the desk: it can come from the card with the sketch that opens in it.
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => place.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, []);

  /** Before the canvas gets it, which would end a selection with it and forget that there was one. */
  function onKeyDownCapture(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== 'Escape' || !e.currentTarget.contains(e.target as Node)) return;
    if (handle.current?.usesEscape?.()) return;
    e.preventDefault();
    e.stopPropagation();
    void desk.closeSketch();
  }

  return (
    <div
      ref={place}
      role="group"
      aria-label={title}
      // The field leaves all that is pressed in here to the canvas, see `field-image.tsx`.
      className="answer-canvas"
      onKeyDownCapture={onKeyDownCapture}
    >
      {start && !start.isOutOfReach ? (
        <Canvas {...props} start={start} handleRef={handle} />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-stone-600">
          {hasFailed || start ? (
            <>
              <p role="alert">
                <Trans>The sketch could not be opened.</Trans>
              </p>
              <div className="flex gap-2">
                <Button onClick={load}>
                  <Trans>Try again</Trans>
                </Button>
                <CloseSketch desk={desk} />
              </div>
            </>
          ) : (
            <Opening />
          )}
        </div>
      )}
    </div>
  );
}

function CloseSketch({ desk }: { desk: AnswerDeskState }) {
  const { t } = useLingui();
  return (
    <Button onClick={() => void desk.closeSketch()}>
      {t({ message: 'Close sketch', comment: 'It stays in the answer, as a picture' })}
    </Button>
  );
}

function Canvas({
  sketch,
  runId,
  start,
  isPictured,
  title,
  desk,
  handleRef,
}: AnswerCanvasProps & {
  start: SketchStart;
  handleRef: RefObject<ItemViewHandle | null>;
}) {
  const { canvas, setHasFailed } = desk;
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
    sketchSaveKey(runId, sketch),
    async () => {
      if (!read.current) return;
      try {
        await canvas.save(sketch, drawing, read.current());
        setHasFailed(false);
      } catch (err) {
        setHasFailed(true);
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

  const settle = async (isTimeUp: boolean) => {
    for (let left = isTimeUp ? 1 : ROUNDS; ; left -= 1) {
      await autosave.flush();
      const now = read.current;
      if (pictured.current === now) return;
      const isLatest = () => read.current === now;
      try {
        await canvas.picture(sketch, drawing, now?.() ?? start.data, isLatest, left === 1);
      } catch (err) {
        // All of it is saved, so they can leave. Before it is graded that is tried again.
        canvas.giveUp(sketch, err);
        return;
      }
      if (isLatest()) pictured.current = now;
      // They drew more while the picture was made. Who never stops does not hold up the rest: what came
      // last is saved, and gets its picture once the canvas is closed.
      else if (left === 1) return;
    }
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const register = canvas.settleRef;
  useEffect(() => {
    const settleNow = (isTimeUp: boolean) => settleRef.current(isTimeUp);
    register.current = settleNow;
    return () => {
      if (register.current === settleNow) register.current = null;
    };
  }, [register]);

  return (
    <PluginPart pluginId={pluginId}>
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
          controls={<CloseSketch desk={desk} />}
          tutor={tutor}
          next={AS_ANSWER}
        />
        {notice}
      </div>
    </PluginPart>
  );
}
