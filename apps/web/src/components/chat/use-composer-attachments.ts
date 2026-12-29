import {
  type AttachmentRef,
  type Crop,
  type Drawing,
  type PluginReport,
  quizAttachment,
} from '@fairuz/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  attachmentKey,
  attachmentKeysIn,
  attachmentsToPlace,
  isNamedIn,
  removedAfterEdit,
  type WaitingAttachment,
  withSuggestion,
} from '../../lib/composer-attachments.ts';
import { quoteName } from '../../lib/side-chat.ts';
import {
  outgoingAttachments,
  useDetachCaptureMutation,
  usePutCaptureBackMutation,
} from '../../state/use-workbench-data.ts';
import {
  type AttachedQuiz,
  type QueuedMessage,
  useWorkbenchStore,
  workbenchStore,
} from '../../state/workbench-store.ts';
import type { FieldAttachments } from '../rich-field/rich-field.tsx';
import { reportName, useAttachmentNames } from './tokens/chat-items.tsx';

const NONE: readonly string[] = [];
const NO_CROPS: readonly Crop[] = [];
const captureKey = ({ id }: Crop) => attachmentKey({ kind: 'capture', id });

/**
 * Keeps a chat's message text and what is attached to it the same thing: what is attached
 * from elsewhere goes in at the cursor, and what is taken out of the text is not sent.
 */
export function useComposerAttachments({
  chatKey,
  threadId,
  text,
  onText,
  captures,
  capturesReady,
  drawings,
  quiz,
  reports,
  queued,
  suggestion,
  onSuggested,
}: {
  chatKey: string;
  threadId: string | undefined;
  text: string;
  onText: (text: string) => void;
  /** Passages and areas waiting in this chat. */
  captures: readonly Crop[];
  capturesReady: boolean;
  drawings: readonly Drawing[];
  quiz: AttachedQuiz | null;
  reports: readonly PluginReport[];
  queued: readonly QueuedMessage[];
  /** A message to start from, for the box to take once. */
  suggestion: string | null;
  /** The box took it; `filled` when it now holds it. */
  onSuggested: (filled: boolean) => void;
}) {
  const names = useAttachmentNames();
  const [field, setField] = useState<FieldAttachments | null>(null);
  const removed = useWorkbenchStore((s) => s.removedAttachments[chatKey] ?? NONE);
  const setRemoved = useWorkbenchStore((s) => s.setRemovedAttachments);
  const takenOut = useWorkbenchStore((s) => s.takenOutCaptures[chatKey] ?? NO_CROPS);
  // The text as of the last keystroke, which may not be rendered yet.
  const textRef = useRef(text);
  textRef.current = text;
  const inQueue = useMemo(
    () => new Set(queued.flatMap((message) => [...attachmentKeysIn(message.content)])),
    [queued],
  );

  const waiting = useMemo<WaitingAttachment[]>(
    () => [
      ...captures.map((crop) => ({
        ref: { kind: 'capture' as const, id: crop.id },
        label: names.capture(crop),
      })),
      ...drawings.map((drawing) => ({
        ref: { kind: 'drawing' as const, id: drawing.id },
        label: names.image(drawing.kind),
      })),
      ...(quiz ? [{ ref: quizAttachment(quiz.ref), label: quiz.label }] : []),
      ...reports.map((report) => ({
        ref: { kind: 'report' as const, id: report.id },
        label: reportName(report),
      })),
    ],
    [captures, drawings, quiz, reports, names],
  );

  /** With what was taken out, which undo and a paste put back: it is not in the chat again at once. */
  const known = useMemo(
    () => new Set([...waiting.map(({ ref }) => attachmentKey(ref)), ...takenOut.map(captureKey)]),
    [waiting, takenOut],
  );

  /** The last one, which another takes the place of while the learner leaves it as it is. */
  const suggested = useRef('');
  useEffect(() => {
    if (suggestion === null) return;
    const before = textRef.current;
    const next = withSuggestion(suggestion, before, waiting, suggested.current);
    const filled = next !== before || !before;
    if (filled) suggested.current = suggestion;
    textRef.current = next;
    onText(next);
    onSuggested(filled);
    if (!filled) field?.focus();
    // Only a new suggestion goes in the box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestion]);

  useEffect(() => {
    // A suggestion was just put in the text, which the box does not show yet.
    if (!field || textRef.current !== text) return;
    const skipped = new Set([...removed, ...inQueue, ...outgoingAttachments]);
    const placing = attachmentsToPlace(waiting, textRef.current, skipped);
    field.insert(placing);
    // Just added by the learner, who now writes about it.
    const added = threadId
      ? (workbenchStore.getState().pendingCaptureIdsByThread[threadId] ?? NONE)
      : NONE;
    if (placing.some(({ ref }) => ref.kind === 'quiz' || added.includes(ref.id))) field.focus();
    // A quote is nowhere but in the text.
    const gone = (ref: AttachmentRef) =>
      ref.kind !== 'quote' &&
      !known.has(attachmentKey(ref)) &&
      (ref.kind !== 'capture' || capturesReady);
    field.remove(gone);
  }, [field, threadId, text, waiting, known, capturesReady, removed, inQueue]);

  // What is only in the text goes in once, and after what is attached.
  const hasItems = useWorkbenchStore((s) => s.composerItems[chatKey] !== undefined);
  const isFocusAsked = useWorkbenchStore((s) => s.composerFocus === chatKey);
  useEffect(() => {
    if (!field || textRef.current !== text) return;
    const { takeComposerItems, focusComposer } = workbenchStore.getState();
    if (hasItems) {
      field.insert(takeComposerItems(chatKey).filter(({ ref }) => !isNamedIn(text, ref)));
    }
    if (!isFocusAsked) return;
    focusComposer(null);
    field.focus();
  }, [field, chatKey, text, hasItems, isFocusAsked]);

  const change = useCallback(
    (next: string) => {
      const before = workbenchStore.getState().removedAttachments[chatKey] ?? NONE;
      const after = removedAfterEdit(before, textRef.current, next);
      textRef.current = next;
      if (after !== before) setRemoved(chatKey, after);
      onText(next);
    },
    [chatKey, setRemoved, onText],
  );

  /** What was in a message that will not be sent goes with it. */
  const discard = useCallback(
    (content: string) => {
      const before = workbenchStore.getState().removedAttachments[chatKey] ?? NONE;
      setRemoved(chatKey, [...new Set([...before, ...attachmentKeysIn(content)])]);
    },
    [chatKey, setRemoved],
  );

  // Once it cannot come back there is nothing to remember.
  useEffect(() => {
    if (!capturesReady || removed.length === 0) return;
    const left = removed.filter((key) => known.has(key));
    if (left.length < removed.length) setRemoved(chatKey, left);
  }, [removed, known, capturesReady, chatKey, setRemoved]);

  // The page shows what the text says: a passage taken out leaves the chat at once, and the page if
  // it was put there for this message. In the text again, it is back in both.
  const detach = useDetachCaptureMutation();
  const putBack = usePutCaptureBackMutation();
  const written = new Set([...attachmentKeysIn(text), ...inQueue]);
  const toDetach = captures.filter((crop) => {
    const key = captureKey(crop);
    return removed.includes(key) && !written.has(key) && !outgoingAttachments.has(key);
  });
  const toPutBack = capturesReady
    ? takenOut.filter(
        (crop) => written.has(captureKey(crop)) && !captures.some(({ id }) => id === crop.id),
      )
    : NO_CROPS;
  const followRef = useRef(() => {});
  followRef.current = () => {
    if (!threadId) return;
    for (const crop of toDetach) detach.mutate({ crop, threadId });
    for (const crop of toPutBack) putBack.mutate({ crop, threadId });
  };
  const idsOf = (crops: readonly Crop[]) => crops.map(({ id }) => id).join();
  const changes = `${idsOf(toDetach)}|${idsOf(toPutBack)}`;
  useEffect(() => followRef.current(), [threadId, changes]);

  return {
    fieldRef: setField,
    /** Puts words of a reply where the cursor is, for the learner to write about. */
    quote: useCallback(
      (messageId: string, words: string, place?: string) => {
        const label = quoteName(words) ?? names.quote();
        const ref = { kind: 'quote' as const, id: messageId, itemId: place, text: words };
        field?.insert([{ ref, label }]);
        field?.focus();
      },
      [field, names],
    ),
    /** The text as of the last keystroke. */
    text: useCallback(() => textRef.current, []),
    change,
    discard,
    /** Marks a message's attachments as on their way while `send` runs. */
    sending: async <T>(content: string, send: () => Promise<T>): Promise<T> => {
      const keys = [...attachmentKeysIn(content)];
      for (const key of keys) outgoingAttachments.add(key);
      try {
        return await send();
      } finally {
        for (const key of keys) outgoingAttachments.delete(key);
      }
    },
  };
}
