import type { AnswerSketch, AssessmentRun, RunAnswer, RunSketches } from '@fairuz/contracts';
import { useEffect, useRef, useState } from 'react';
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
import { movingQuestion } from './moving-question.ts';
import { focusOnce } from './use-focus-result.ts';

interface SketchAt {
  runId: string;
  itemId: string;
}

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
}

export const sketchSaveKey = (runId: string | null, itemId: string) =>
  runId && `sketch:${runId}:${itemId}`;

/** Whether the picture that an answer has is the one of its sketch, and not one that they attached. */
export function isSketch(sketches: RunSketches, itemId: string, answer: RunAnswer): boolean {
  const sketch = sketches[itemId];
  if (!sketch || !answer.drawingId) return false;
  // They drew more since, and that has no picture yet.
  return sketch.drawingId === null || sketch.drawingId === answer.drawingId;
}

/**
 * The answers of a sitting that are drawn. What is on the canvas is saved while they draw, and the
 * answer gets a picture of it once they are done, hand the quiz in or have it graded. When Fairuz
 * ended before that, the picture is made as soon as the quiz is open again.
 */
export function useSketches({
  run,
  answers,
  sketches,
  server,
  savePicture,
  ensureRun,
  putPicture,
  cardOf,
}: {
  run: AssessmentRun | null;
  answers: Record<string, RunAnswer>;
  sketches: RunSketches;
  server: SketchServer | undefined;
  savePicture: ((picture: PictureFile, kind: 'ink') => Promise<string | null>) | undefined;
  ensureRun: () => Promise<string>;
  /** Resolves once the answer is saved with it. */
  putPicture: (itemId: string, drawingId: string | null) => Promise<void>;
  cardOf: (itemId: string) => HTMLElement | null;
}) {
  const drawing = useDrawing();
  const kinds = useItemKinds();
  /** The question that the canvas is up for. */
  const [openId, setOpenId] = useState<string | null>(null);
  /** Of the canvas that is up: saves what is on it, and puts the picture in the answer. */
  const settleRef = useRef<(() => Promise<void>) | null>(null);
  /** Those that got their picture here: `sketches` says so a moment later. */
  const pictured = useRef(new Set<string>());
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);

  /** What was drawn so far, with what of it did not reach the server. */
  async function load(itemId: string): Promise<SketchStart | null> {
    if (!drawing || !server) return null;
    const runId = run?.id;
    if (!runId) return { drawing, data: null };
    const key = sketchSaveKey(runId, itemId)!;
    await saveUnsaved(key).catch(() => undefined);
    const saved = await server.load({ runId, itemId });
    // The plugin it was drawn in can be off by now. Then the answer still has its picture.
    const its = saved
      ? kinds.find(({ pluginId, kind }) => pluginId === saved.pluginId && kind === saved.kind)
      : undefined;
    const left = leftUnsaved(key) as ItemData | null;
    if (left) return { drawing: its ?? drawing, data: left, isUnsaved: true };
    if (!saved || !its) return { drawing, data: null };
    return { drawing: its, data: savedData(its.is, saved.data, saved.dataVersion) };
  }

  async function save(itemId: string, { pluginId, kind, is }: NamedKind, data: ItemData) {
    const sketch = isEmptyItem(is, data)
      ? null
      : { pluginId, kind, data: JSON.stringify(data), dataVersion: is.version };
    pictured.current.delete(itemId);
    await server?.save({ runId: await ensureRun(), itemId }, sketch);
  }

  /** Has the answer show what was saved last. */
  async function picture(itemId: string, { is }: NamedKind, data: ItemData): Promise<void> {
    const made = await pictureInTime(
      Promise.resolve(isEmptyItem(is, data) ? null : is.toImage?.(copyOf(data))).then((blob) => ({
        blob: blob ?? null,
      })),
    );
    if (!made) throw new Error('There is no picture of the sketch.');
    if (!made.blob) {
      if (isHere.current) await putPicture(itemId, null);
      return;
    }
    const drawingId = await savePicture?.(await pictureFile(made.blob), 'ink');
    if (!drawingId) throw new Error('There is no picture of the sketch.');
    // Whoever has the quiz open by now makes one of its own, and has the answers.
    if (!isHere.current) return;
    // The answer first: if Fairuz ends in between, the picture is only made once more.
    await putPicture(itemId, drawingId);
    pictured.current.add(itemId);
    await server?.pictured({ runId: await ensureRun(), itemId }, drawingId);
  }

  /** Pictures that are being made although nobody is drawing. */
  const making = useRef(new Map<string, Promise<void>>());
  useEffect(() => {
    if (run?.status !== 'in_progress' || !drawing) return;
    for (const [itemId, { drawingId }] of Object.entries(sketches)) {
      const check = answers[itemId]?.writtenCheck;
      const isLocked = check && check.status !== 'failed';
      const isMade = drawingId !== null || pictured.current.has(itemId);
      if (isMade || isLocked || itemId === openId || making.current.has(itemId)) continue;
      const make = async () => {
        const start = await load(itemId);
        if (!start?.data) return;
        if (start.isUnsaved) await save(itemId, start.drawing, start.data);
        await picture(itemId, start.drawing, start.data);
      };
      making.current.set(
        itemId,
        make()
          .catch((err: unknown) => {
            // It is there all the same once they go on with it.
            console.error('[fairuz] no picture could be made of a sketch:', err);
          })
          .finally(() => making.current.delete(itemId)),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.id, run?.status, sketches, openId, drawing]);

  /** Resolves once every answer has what was drawn. */
  async function settle(): Promise<void> {
    await settleRef.current?.();
    await Promise.all(making.current.values());
  }

  const rowOf = (itemId: string) =>
    (cardOf(itemId)?.firstElementChild ?? null) as HTMLElement | null;

  function open(itemId: string) {
    movingQuestion(rowOf(itemId), 'desk', () => setOpenId(itemId));
  }

  /** Once all is saved. When that fails they stay where they are. */
  async function close(): Promise<void> {
    if (openId === null) return;
    await settle();
    const card = cardOf(openId);
    movingQuestion(rowOf(openId), 'card', () => {
      setOpenId(null);
      queueMicrotask(() => focusOnce(card));
    });
  }

  return {
    canDraw: Boolean(drawing && server && savePicture),
    openId,
    open,
    close,
    settle,
    /** What the canvas needs. */
    desk: { load, save, picture, settleRef },
  };
}

export type Sketches = ReturnType<typeof useSketches>;
