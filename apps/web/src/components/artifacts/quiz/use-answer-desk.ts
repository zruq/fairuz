import {
  type AnswerSketch,
  answerTo,
  type AssessmentItem,
  type AssessmentRun,
  picturesInAnswer,
  type RunAnswer,
  type RunSketches,
} from '@fairuz/contracts';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { pictureFile, type PictureFile } from '../../../lib/pictures.ts';
import {
  copyOf,
  isEmptyItem,
  pictureInTime,
  savedData,
} from '../../../plugins/items/item-content.ts';
import type { ItemData } from '../../../plugins/plugin.ts';
import type { NamedKind } from '../../../plugins/plugins.ts';
import { useDrawing, useItemKinds } from '../../../plugins/use-plugins.ts';
import { leftUnsaved, saveUnsaved } from '../../../state/autosave.ts';
import type { FieldPictures } from '../../rich-field/rich-field.tsx';
import { movingQuestion } from './moving-question.ts';
import { focusOnce } from './use-focus-result.ts';

/** An answer can have several sketches, each where its picture is in the text. */
export interface SketchRef {
  itemId: string;
  sketchId: string;
}

type SketchAt = SketchRef & { runId: string };

export interface SketchServer {
  load: (at: SketchAt) => Promise<AnswerSketch | null>;
  /** Null when nothing is left on the canvas. */
  save: (at: SketchAt, sketch: AnswerSketch | null) => Promise<void>;
  /** The answer has this picture of what was saved last. */
  pictured: (at: SketchAt, drawingId: string) => Promise<void>;
}

/** A sketch as it opens. */
export interface SketchStart {
  /** What it is drawn in. */
  drawing: NamedKind;
  data: ItemData | null;
  /** The server does not have it: saving it failed when it was open last. */
  isUnsaved?: boolean;
  /** The plugin it was drawn in is not there. */
  isOutOfReach?: boolean;
}

export const sketchSaveKey = (runId: string | null, { itemId, sketchId }: SketchRef) =>
  runId && `sketch:${runId}:${itemId}:${sketchId}`;

const newSketchId = () => `sk_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** The same sketch can be named in two answers, once its picture was copied from one to the other. */
const nameOf = ({ itemId, sketchId }: SketchRef) => `${itemId} ${sketchId}`;

/**
 * The answer that has the whole window: a page to write on, with the sketch that is open in its place in
 * the text. What is drawn is saved while they draw, and the answer gets a picture of it once they close
 * it, are done, hand the quiz in or have it graded. When Fairuz ended before that, the picture is made
 * as soon as the quiz is open again.
 */
export function useAnswerDesk({
  run,
  items,
  answers,
  sketches,
  server,
  savePicture,
  ensureRun,
  putPicture,
  cardOf,
}: {
  run: AssessmentRun | null;
  items: ReadonlyArray<AssessmentItem & { questionId?: string }>;
  answers: Record<string, RunAnswer>;
  sketches: RunSketches;
  server: SketchServer | undefined;
  savePicture: ((picture: PictureFile, kind: 'ink') => Promise<string | null>) | undefined;
  ensureRun: () => Promise<string>;
  /** Resolves once the answer is saved with it. Null takes the sketch out. */
  putPicture: (sketch: SketchRef, drawingId: string | null) => Promise<void>;
  cardOf: (itemId: string) => HTMLElement | null;
}) {
  const drawing = useDrawing();
  const kinds = useItemKinds();
  const [onDesk, setOnDesk] = useState<{ itemId: string; sketchId: string | null } | null>(null);
  const openId = onDesk?.sketchId ?? null;
  /** A sketch could not be saved, so it stays open. */
  const [hasFailed, setHasFailed] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  /** Of the canvas that is open: saves what is on it, and puts the picture in the answer. */
  const settleRef = useRef<((isTimeUp: boolean) => Promise<void>) | null>(null);
  /** The fields of the answers, by their questions. */
  const fields = useRef(new Map<string, FieldPictures>());
  /** The pictures that were made here, by `nameOf`: `sketches` says so a moment later. */
  const pictured = useRef(new Map<string, string>());
  /** A new one, which is in the text already and opens in a moment. */
  const opening = useRef<string | null>(null);
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);

  /** What was drawn so far, with what of it did not reach the server. */
  async function load(sketch: SketchRef): Promise<SketchStart | null> {
    if (!drawing || !server) return null;
    const runId = run?.id;
    if (!runId) return { drawing, data: null };
    const key = sketchSaveKey(runId, sketch)!;
    await saveUnsaved(key).catch(() => undefined);
    const saved = await server.load({ runId, ...sketch });
    // The plugin it was drawn in can be off by now. Then the answer still has its picture.
    const its = saved
      ? kinds.find(({ pluginId, kind }) => pluginId === saved.pluginId && kind === saved.kind)
      : undefined;
    // In another plugin it would be empty, and the first line would be saved over it.
    if (saved && !its) return { drawing, data: null, isOutOfReach: true };
    const left = leftUnsaved(key) as ItemData | null;
    if (left) return { drawing: its ?? drawing, data: left, isUnsaved: true };
    if (!saved || !its) return { drawing, data: null };
    return { drawing: its, data: savedData(its.is, saved.data, saved.dataVersion) };
  }

  async function save(sketch: SketchRef, { pluginId, kind, is }: NamedKind, data: ItemData) {
    const drawn = isEmptyItem(is, data)
      ? null
      : { pluginId, kind, data: JSON.stringify(data), dataVersion: is.version };
    pictured.current.delete(nameOf(sketch));
    await server?.save({ runId: await ensureRun(), ...sketch }, drawn);
  }

  /**
   * Has the answer show what was saved last. A sketch with nothing on it goes. `isLatest` says whether
   * they drew more meanwhile: then this is no picture of what is saved by now, and the answer gets it
   * only when nobody waits for another (`isLast`).
   */
  async function picture(
    sketch: SketchRef,
    { is }: NamedKind,
    data: ItemData | null,
    isLatest: () => boolean = () => true,
    isLast = false,
  ): Promise<void> {
    if (!data || isEmptyItem(is, data)) {
      if (isHere.current) await putPicture(sketch, null);
      return;
    }
    const made = await pictureInTime(Promise.resolve(is.toImage?.(copyOf(data)) ?? null));
    if (made && !isLatest() && !isLast) return;
    const drawingId = made && (await savePicture?.(await pictureFile(made), 'ink'));
    if (!drawingId) throw new Error('There is no picture of the sketch.');
    // Whoever has the quiz open by now makes one of its own, and has the answers.
    if (!isHere.current || (!isLatest() && !isLast)) return;
    gaveUp.current.delete(nameOf(sketch));
    if (isLatest()) pictured.current.set(nameOf(sketch), drawingId);
    // The answer first: if Fairuz ends in between, the picture is only made once more.
    await putPicture(sketch, drawingId);
    const runId = await ensureRun();
    if (isLatest()) await server?.pictured({ runId, ...sketch }, drawingId);
  }

  /** Pictures that are being made although nobody is drawing. */
  const making = useRef(new Map<string, Promise<void>>());
  /** No picture could be made of these. That is tried again before the answer is graded. */
  const gaveUp = useRef(new Map<string, SketchRef>());

  function giveUp(sketch: SketchRef, err: unknown) {
    gaveUp.current.set(nameOf(sketch), sketch);
    console.error('[fairuz] no picture could be made of a sketch:', err);
  }

  function makePictures() {
    if (run?.status !== 'in_progress' || !drawing || !server) return;
    // Those that are on the screen: the answer to a question that was changed or taken out is not.
    for (const item of items) {
      const itemId = item.id;
      const { response, writtenCheck } = answerTo(item, answers[itemId]);
      if (writtenCheck && writtenCheck.status !== 'failed') continue;
      for (const { drawingId, sketchId } of picturesInAnswer(response)) {
        if (!sketchId || sketchId === opening.current) continue;
        if (itemId === onDesk?.itemId && sketchId === openId) continue;
        const sketch = { itemId, sketchId };
        const name = nameOf(sketch);
        if (making.current.has(name) || gaveUp.current.has(name)) continue;
        const saved = sketches[itemId]?.[sketchId];
        const latest = pictured.current.get(name) ?? saved?.drawingId;
        // Without anything saved it is from another answer, and only a picture.
        if (drawingId && (latest === drawingId || (!saved && !latest))) continue;
        const make = async () => {
          // Undo can bring back a sketch with the picture that it had before, or with none.
          if (latest) return putPicture(sketch, latest);
          const start = await load(sketch);
          if (!start || start.isOutOfReach) throw new Error('What it was drawn in is not there.');
          if (start.isUnsaved && start.data) await save(sketch, start.drawing, start.data);
          await picture(sketch, start.drawing, start.data);
        };
        making.current.set(
          name,
          make()
            .catch((err: unknown) => giveUp(sketch, err))
            .finally(() => making.current.delete(name)),
        );
      }
    }
  }
  useEffect(
    makePictures,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run?.id, run?.status, answers, sketches, openId, drawing],
  );

  /** Resolves once all that was drawn is saved. */
  async function settle(isTimeUp = false): Promise<void> {
    await settleRef.current?.(isTimeUp);
    await Promise.all(making.current.values());
  }

  /**
   * Before this answer is graded, or all of them. Resolves to the questions in whose answer a sketch
   * has no picture, or not the one of what was drawn last: nobody would see it. When the time is up,
   * what is there has to do.
   */
  async function unseen({
    itemId,
    isTimeUp,
  }: { itemId?: string; isTimeUp?: boolean } = {}): Promise<string[]> {
    const isAsked = (id: string) =>
      itemId === undefined ? items.some((item) => item.id === id) : id === itemId;
    const without = new Set<string>();
    try {
      await settle(isTimeUp);
    } catch (err) {
      console.error('[fairuz] a sketch could not be saved:', err);
      if (onDesk && isAsked(onDesk.itemId)) without.add(onDesk.itemId);
    }
    for (const [name, { itemId: id, sketchId }] of gaveUp.current) {
      // The one that is open was just tried.
      const isOpen = id === onDesk?.itemId && sketchId === openId;
      if (isAsked(id) && !isOpen) gaveUp.current.delete(name);
    }
    makePictures();
    await Promise.all(making.current.values());
    for (const sketch of gaveUp.current.values()) {
      if (isAsked(sketch.itemId)) without.add(sketch.itemId);
    }
    return [...without];
  }

  /** Does it once all is saved. When that fails they stay where they are, and are told. */
  async function onceSettled(go: () => void): Promise<void> {
    try {
      await settle();
      setHasFailed(false);
    } catch (err) {
      console.error('[fairuz] a sketch could not be saved:', err);
      setHasFailed(true);
      return;
    }
    go();
  }

  const rowOf = (itemId: string) =>
    (cardOf(itemId)?.firstElementChild ?? null) as HTMLElement | null;

  function show(itemId: string, sketchId: string | null) {
    if (sketchId) {
      gaveUp.current.delete(nameOf({ itemId, sketchId }));
      // Done goes back to the text, and what they type then goes under what they drew.
      fields.current.get(itemId)?.placeUnder(sketchId);
    }
    // On the desk all is where it stays already.
    const open = () => {
      flushSync(() => setOnDesk({ itemId, sketchId }));
      opening.current = null;
    };
    if (onDesk?.itemId === itemId) return open();
    movingQuestion(rowOf(itemId), 'desk', () => {
      open();
      if (!sketchId) fields.current.get(itemId)?.focus();
    });
  }

  function leave() {
    if (!onDesk) return;
    const { itemId } = onDesk;
    const card = cardOf(itemId);
    movingQuestion(rowOf(itemId), 'card', () => {
      flushSync(() => setOnDesk(null));
      fields.current.get(itemId)?.focus();
      focusOnce(card);
      card?.scrollIntoView({ block: 'nearest' });
    });
  }

  return {
    canDraw: Boolean(drawing && server && savePicture),
    onDesk,
    hasFailed,
    setHasFailed,
    isLeaving,
    /** For the field of an answer, once it is there. */
    setField: (itemId: string, field: FieldPictures | null) => {
      if (field) fields.current.set(itemId, field);
      else fields.current.delete(itemId);
    },
    fieldOf: (itemId: string) => fields.current.get(itemId) ?? null,
    write: (itemId: string) => show(itemId, null),
    /** A new sketch, where the cursor is. */
    draw: (itemId: string) =>
      onceSettled(() => {
        const sketchId = newSketchId();
        opening.current = sketchId;
        fields.current.get(itemId)?.insert({ sketchId });
        show(itemId, sketchId);
      }),
    goOn: ({ itemId, sketchId }: SketchRef) => onceSettled(() => show(itemId, sketchId)),
    /** Its picture stays in the text, and they go on writing under it. */
    closeSketch: () =>
      onceSettled(() => {
        if (!onDesk?.sketchId) return;
        const { itemId, sketchId } = onDesk;
        flushSync(() => setOnDesk({ itemId, sketchId: null }));
        const field = fields.current.get(itemId);
        field?.placeUnder(sketchId);
        field?.goOn();
      }),
    /** Back to the card, once all is saved. */
    done: async () => {
      if (isLeaving) return;
      setIsLeaving(true);
      await onceSettled(leave);
      setIsLeaving(false);
    },
    /** Back to the card for what goes on from there, once `unseen` says that nothing is missing. */
    leave,
    unseen,
    /** What the canvas needs. */
    canvas: { load, save, picture, giveUp, settleRef },
  };
}

export type AnswerDeskState = ReturnType<typeof useAnswerDesk>;
