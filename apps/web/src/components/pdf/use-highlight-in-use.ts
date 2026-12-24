import { ph, plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { comparePlaced, type Crop, isPartUnderWay, type NotePage } from '@fairuz/contracts';
import { type RefObject, useCallback, useEffect, useMemo, useState } from 'react';
import { useReaderFocus } from '../../state/reader-focus.ts';
import type { StudyAid } from '../../state/use-study-aids.ts';
import type { WaitingPassages } from '../../state/use-workbench-data.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { isReadingOn, useReadingOfChat } from '../guided/use-guided-reading.ts';
import { useWorkOfChat } from '../guide/use-work.ts';
import type { BarTarget } from './action-bar.tsx';
import type { CaptureSubmission, PendingSelection, TextSelection } from './capture.ts';
import type { NoteIntent } from './highlight-note.tsx';
import type { HighlightActions } from './use-highlight-actions.ts';
import type { MarkTone } from './page-marks.tsx';
import type { OpenPanel } from './use-reader-panel.ts';

/** Opening the panel has resized the text by then. */
const PANEL_SETTLE_MS = 100;
const NOTICE_MS = 6000;

/** What a reader needs to work with the highlights of its file. */
export interface HighlightProps {
  crops: Crop[];
  activeThreadId: string | null;
  /** What that chat has not sent yet. */
  waiting: WaitingPassages;
  /** Saves a capture; resolves with the crop and its chat, so that what comes next can use it. */
  onCapture: (
    submission: CaptureSubmission,
  ) => Promise<{ crop: Crop; threadId: string | null } | void>;
  actions: HighlightActions;
  /** Attached note pages for crops in this file, keyed by `cropId`. */
  attachedNoteByCropId: ReadonlyMap<string, NotePage>;
}

interface Options extends HighlightProps {
  /** The page the URL or the tab names. */
  pageNum: number;
  onPageChange: (page: number) => void;
  viewport: RefObject<HTMLElement | null>;
  panel: OpenPanel;
  /** The text is laid out, so that something in it can be shown. */
  ready: boolean;
  /** Whether the tutor needs a picture of a saved highlight; null when that is not known yet. */
  needsPicture: (crop: Crop) => boolean | null;
  /** What saves a highlight again after it was removed. */
  again: (crop: Crop) => CaptureSubmission;
  /** Scrolls a highlight into view. With `history`, its page becomes the one being read. */
  reveal: (crop: Crop, history?: { replace?: boolean }) => void;
}

/** What was just done, in a line over the pages, with a way back. */
export interface ReaderNotice {
  text: string;
  action: { label: string; run: () => void };
}

/**
 * The passage in use, saved or only selected, and all that can be done with it: the same on the
 * pages of a file and in its text.
 */
export function useHighlightInUse<Selection extends PendingSelection | TextSelection>({
  crops,
  activeThreadId,
  waiting,
  onCapture,
  actions,
  attachedNoteByCropId,
  pageNum,
  onPageChange,
  viewport,
  panel,
  ready,
  needsPicture,
  again,
  reveal,
}: Options) {
  const { t } = useLingui();
  const work = useWorkOfChat(activeThreadId ?? undefined);
  const reading = useReadingOfChat(activeThreadId);
  const [pending, setPending] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  /** The highlight in use: `bar` shows what can be done with it, `intent` is meant for its note. */
  const [open, setOpen] = useState<{
    cropId: string;
    bar: boolean;
    intent: NoteIntent | null;
  } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<Crop | null>(null);
  const [notice, setNotice] = useState<ReaderNotice | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const anchors = useMemo(
    () => crops.toSorted((a, b) => comparePlaced(a, b) || a.createdAt.localeCompare(b.createdAt)),
    [crops],
  );
  /** Without what was only asked about. */
  const highlights = useMemo(() => anchors.filter((crop) => !crop.onlyAsked), [anchors]);
  /** The passage whose sign in the margin is under the pointer or in focus. */
  const [pointedCropId, setPointedCropId] = useState<string | null>(null);
  const openCropId = open?.cropId ?? null;
  const isBarOpen = open?.bar ?? false;
  /**
   * How a passage is tinted. Null for one that was only asked about: it is tinted like a selection
   * while the learner writes about it or points at its sign in the margin, and then not at all.
   */
  const toneOf = useCallback(
    ({ id, onlyAsked }: Crop): MarkTone | null => {
      const isOpen = id === openCropId;
      if (!onlyAsked) return isOpen ? 'open' : 'saved';
      return waiting.inBox.has(id) || id === pointedCropId || (isOpen && isBarOpen)
        ? 'pending'
        : null;
    },
    [openCropId, isBarOpen, waiting, pointedCropId],
  );
  const openCrop = open ? anchors.find((c) => c.id === open.cropId) : undefined;
  const noteOf = (crop: Crop) => attachedNoteByCropId.get(crop.id) ?? null;
  const hasNote = (crop: Crop) => Boolean(noteOf(crop)?.excerpt.trim());

  /** Shows what can be done with a saved highlight. */
  function openBar(crop: Crop) {
    setPending(null);
    setOpen({ cropId: crop.id, bar: true, intent: null });
  }

  // Another pane (chat, note citation) asked to open a highlight.
  const focusCropId = useReaderFocus((s) => s.cropId);
  const clearFocus = useReaderFocus((s) => s.clear);
  useEffect(() => {
    if (!focusCropId || !ready) return;
    const crop = crops.find((c) => c.id === focusCropId);
    if (!crop || crop.pageNum !== pageNum) return;
    openBar(crop);
    reveal(crop);
    clearFocus();
  }, [focusCropId, crops, pageNum, ready, clearFocus, reveal]);

  function jumpTo(crop: Crop) {
    setPending(null);
    // A note is read in the list itself; without one, what can be done with it is beside it.
    setOpen({ cropId: crop.id, bar: !hasNote(crop), intent: null });
    if (ready) reveal(crop, {});
    else if (crop.pageNum !== pageNum) onPageChange(crop.pageNum);
  }

  function openNote(crop: Crop, intent: NoteIntent | null) {
    setPending(null);
    setOpen({ cropId: crop.id, bar: false, intent });
    if (panel.tab === 'highlights') return;
    panel.show('highlights');
    // The panel takes room from the text: keep the passage in view beside its note.
    window.setTimeout(() => reveal(crop), PANEL_SETTLE_MS);
  }

  function closeNote() {
    setOpen(null);
    viewport.current?.focus({ preventScroll: true });
  }

  /** Runs one action of the bar. Failures reach the global error banner; nothing is lost. */
  async function act(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch {
      // Reported already; the selection stays, to try again.
    } finally {
      setBusy(false);
    }
  }

  /** The open highlight, or the selection saved as one. */
  async function savedCrop(): Promise<Crop | null> {
    // What the learner works with becomes theirs, also when the tutor marked it.
    if (openCrop?.byTutor || openCrop?.onlyAsked) {
      return (await actions.changeMarks([openCrop], 'highlight'))[0] ?? null;
    }
    if (openCrop) return openCrop;
    if (!pending) return null;
    const result = await onCapture({ ...pending, mode: 'highlight' });
    if (!result) return null;
    openBar(result.crop);
    return result.crop;
  }

  async function removeHighlight(crop: Crop, keepNote?: boolean) {
    const left = await actions.remove(crop, keepNote);
    setOpen(null);
    setConfirmRemove(null);
    if (hasNote(crop)) return;
    setNotice({
      text: crop.captureKind === 'crop' ? t`Area removed` : t`Highlight removed`,
      action: {
        label: t`Undo`,
        run: () =>
          void act(async () => {
            if (left) await actions.changeMarks([left], 'highlight');
            else await onCapture(again(crop));
          }),
      },
    });
  }

  /** Takes marks of the tutor's off the pages. */
  async function removeMarks(marks: readonly Crop[], undo?: () => void) {
    const left = await actions.changeMarks(marks, 'removed');
    setOpen(null);
    // One that became the learner's in another window stays, as the highlight it is.
    const removed = marks.filter(({ id }) => !left.some((c) => c.id === id && !c.onlyAsked));
    if (removed.length === 0) return;
    setNotice({
      text: t({
        message: plural(
          { count: removed.length },
          { one: '# mark removed', other: '# marks removed' },
        ),
        comment: 'Passages that the tutor had marked in a file',
      }),
      action: {
        label: t`Undo`,
        run: () =>
          void act(async () => {
            undo?.();
            await actions.changeMarks(removed, 'mark');
          }),
      },
    });
  }

  const addToChat = () =>
    void act(async () => {
      const picture = openCrop ? needsPicture(openCrop) : null;
      if (openCrop && activeThreadId && picture !== null) {
        await actions.ask(openCrop, picture, activeThreadId);
      } else if (pending) {
        await onCapture({ ...pending, mode: 'add_to_current' });
        setPending(null);
      }
      setOpen(null);
    });

  const ask = () =>
    void act(async () => {
      if (openCrop?.threadId) actions.openChat(openCrop.threadId);
      else if (openCrop) {
        const picture = needsPicture(openCrop);
        if (picture !== null) await actions.ask(openCrop, picture);
      } else if (pending) {
        await onCapture({ ...pending, mode: 'new_thread' });
        setPending(null);
      }
      setOpen(null);
    });

  /** Always in a chat of its own: what is made of it is none of what goes on in another. */
  const startAid = ({ skillId, message }: StudyAid) =>
    void act(async () => {
      let made: { projectId: string; threadId: string | null } | null = null;
      if (openCrop) {
        const picture = needsPicture(openCrop);
        if (picture === null) return;
        made = { projectId: openCrop.projectId, threadId: await actions.ask(openCrop, picture) };
      } else if (pending) {
        const result = await onCapture({ ...pending, mode: 'new_thread' });
        if (result) made = { projectId: result.crop.projectId, threadId: result.threadId };
        setPending(null);
      }
      setOpen(null);
      if (!made?.threadId) return;
      const { projectId, threadId } = made;
      // Its message box has the passage in a moment, and sends both.
      workbenchStore
        .getState()
        .requestNewChat({ kind: 'study_aid', projectId, threadId, skillId, message });
    });

  // Working on a plan item or reading together, the tutor is asked right there: a chat of its own would leave the work.
  const isAtWork = (work !== null && isPartUnderWay(work.part, work.place)) || isReadingOn(reading);
  const asksHere = isAtWork && !openCrop?.threadId;

  const barActions = {
    onToggleSaved: () =>
      void act(async () => {
        if (!openCrop || openCrop.onlyAsked) await savedCrop();
        else if (openCrop.byTutor) await removeMarks([openCrop]);
        else if (hasNote(openCrop)) setConfirmRemove(openCrop);
        else await removeHighlight(openCrop);
      }),
    /** Makes a mark of the tutor's a highlight. */
    onKeepMark: () =>
      void act(async () => {
        await savedCrop();
      }),
    onNote: () =>
      void act(async () => {
        const crop = await savedCrop();
        if (crop) openNote(crop, 'write');
      }),
    onTutorNote: () =>
      void act(async () => {
        const crop = await savedCrop();
        if (crop) openNote(crop, 'tutor');
      }),
    onAsk: asksHere ? addToChat : ask,
    onAddToChat: addToChat,
    onAid: startAid,
    onCopyToNote: (page: NotePage | null) =>
      void act(async () => {
        const crop = await savedCrop();
        if (!crop) return;
        const { target, seen } = await actions.copyToNote(crop, page);
        if (seen) return;
        setNotice({
          text: t({
            message: `Added to “${ph({ title: target.title })}”`,
            comment: 'The title of a note page',
          }),
          action: {
            label: t({ message: 'Open', context: 'open a note page' }),
            run: () => actions.openNotePage(target.id),
          },
        });
      }),
  };

  const barCrop = open?.bar ? openCrop : undefined;
  /** What the bar is about; where that is, is for each reader to say. */
  const barTarget: Omit<BarTarget, 'bbox' | 'lastLine'> | null = barCrop
    ? {
        captureKind: barCrop.captureKind,
        text: barCrop.extractedText,
        saved: {
          hasNote: hasNote(barCrop),
          threadId: barCrop.threadId,
          byTutor: barCrop.byTutor,
          onlyAsked: barCrop.onlyAsked,
        },
      }
    : pending
      ? { captureKind: pending.captureKind, text: pending.extractedText, saved: null }
      : null;

  /** Whether selecting its words again means this one. What was asked about and sent is over. */
  const stands = ({ id, onlyAsked }: Crop) => !onlyAsked || waiting.all.has(id);

  return {
    /** All that has a place on the pages: highlights, marks of the tutor's, passages asked about. */
    anchors,
    highlights,
    toneOf,
    stands,
    pointAt: setPointedCropId,
    noteOf,
    pending,
    setPending,
    open,
    setOpen,
    openBar,
    barCrop,
    barTarget,
    /** All that the bar needs besides its target. */
    bar: {
      ...barActions,
      busy,
      canAddToChat:
        activeThreadId !== null && !(barCrop && waiting.all.has(barCrop.id)) && !asksHere,
      notePages: actions.notePages,
    },
    /** The same for a note that the tutor left in the margin. */
    noteCard: {
      busy,
      onAsk: () =>
        void act(async () => {
          if (!openCrop) return;
          await actions.ask(openCrop, needsPicture(openCrop) ?? false, activeThreadId ?? undefined);
          setOpen(null);
        }),
      onRemove: () =>
        void act(async () => {
          if (openCrop) await removeMarks([openCrop]);
        }),
      onClose: closeNote,
    },
    jumpTo,
    openNote,
    closeNote,
    /** `undo` brings back what went with them. */
    removeMarks: (marks: readonly Crop[], undo?: () => void) =>
      void act(() => removeMarks(marks, undo)),
    notice,
    setNotice,
    confirmRemove,
    setConfirmRemove,
    /** From the dialog that asks what to do with the note. */
    removeConfirmed: (keepNote: boolean) =>
      void act(async () => {
        if (confirmRemove) await removeHighlight(confirmRemove, keepNote);
      }),
    busy,
    dismiss: () => {
      setPending(null);
      setOpen(null);
    },
  };
}

export type HighlightInUse = ReturnType<typeof useHighlightInUse<PendingSelection | TextSelection>>;
