import { ph, plural, t } from '@lingui/core/macro';
import {
  type NoteAddition,
  type NotePage,
  type NoteSwap,
  type SettleNoteChangesInput,
} from '@fairuz/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RpcError } from '../../lib/server-messages.ts';
import { MOD } from '../../lib/shortcuts.ts';
import { useIsUnsaved } from '../../state/autosave.ts';
import {
  claimNoteEditor,
  onNoteEditorReleased,
  registerLiveNoteEditor,
} from '../../state/note-insert-bridge.ts';
import {
  goesWithNote,
  isNoteDeleted,
  isNoteDropped,
  noteSaveKey,
  type NoteText,
} from '../../state/note-saving.ts';
import {
  useApplyNoteAdditionsMutation,
  useLoadNoteBefore,
  useNotesBefore,
  useSettleNoteChangesMutation,
  useNotePageAdditionsData,
  useNotePageOpening,
  useUpdateNotePageMutation,
} from '../../state/use-workbench-data.ts';
import type { Standings } from './extensions/tutor-changes.ts';
import type { NotesBefore } from './note-before.tsx';
import type { Written } from './note-changes.ts';
import type { NoteEditorHandle, NoteSnapshot } from './note-editor.tsx';

/**
 * Additions being applied right now in this window so two mounts never insert one twice.
 * Shared across `NoteStage` and the PDF reader's embedded `NoteEditor`.
 */
const additionsInFlight = new Set<string>();

/**
 * Additions handled by an editor but not yet committed to the server, by note page id and then by
 * the id of the addition. Any save of that note commits them together with the
 * content (`notePages.applyAdditions` is atomic and ignores already-resolved ids). They stay here
 * when the last commit fails after the editor closed: its text has them, and that is what is sent
 * again, or what the next editor starts with.
 */
const uncommittedAdditions = new Map<string, Map<string, Written>>();

export function recordUncommittedAdditions(notePageId: string, written: readonly Written[]): void {
  if (written.length === 0) return;
  const pending = uncommittedAdditions.get(notePageId) ?? new Map<string, Written>();
  for (const one of written) pending.set(one.id, one);
  uncommittedAdditions.set(notePageId, pending);
}

export function forgetUncommittedAdditions(notePageId: string, ids: string[]): void {
  const pending = uncommittedAdditions.get(notePageId);
  for (const id of ids) {
    pending?.delete(id);
    additionsInFlight.delete(id);
  }
  if (pending && pending.size === 0) uncommittedAdditions.delete(notePageId);
}

export function hasUncommittedAdditions(notePageId: string): boolean {
  return (uncommittedAdditions.get(notePageId)?.size ?? 0) > 0;
}

export function buildAdditionCommitPayload(
  notePageId: string,
  snapshot: NoteSnapshot,
): {
  ids: string[];
  payload: {
    notePageId: string;
    content: string;
    markdown: string;
    byLearner: boolean;
    applied: string[];
    failed: { id: string; error: string }[];
    swaps: { id: string; swap: NoteSwap }[];
  };
} | null {
  const pending = uncommittedAdditions.get(notePageId);
  if (!pending?.size) return null;
  const sent = Array.from(pending.values());
  return {
    ids: sent.map(({ id }) => id),
    payload: {
      notePageId,
      content: snapshot.content,
      markdown: snapshot.markdown,
      byLearner: snapshot.byLearner,
      applied: sent.flatMap((one) => ('error' in one ? [] : [one.id])),
      failed: sent.flatMap((one) => ('error' in one ? [one] : [])),
      swaps: sent.flatMap((one) =>
        'error' in one || one.swap === null ? [] : [{ id: one.id, swap: one.swap }],
      ),
    },
  };
}

/** True when a serialized note snapshot contains no visible text or non-empty blocks. */
export function isNoteSnapshotEmpty(snapshot: Omit<NoteSnapshot, 'byLearner'>): boolean {
  if (snapshot.markdown.trim().length > 0) return false;
  try {
    const parsed = JSON.parse(snapshot.content) as { type?: unknown; content?: unknown };
    if (parsed.type !== 'doc' || !Array.isArray(parsed.content)) return true;
    return parsed.content.every((node: unknown) => {
      if (!node || typeof node !== 'object') return true;
      const rec = node as { type?: unknown; content?: unknown };
      if (rec.type !== 'paragraph') return false;
      if (!Array.isArray(rec.content) || rec.content.length === 0) return true;
      return rec.content.every((child: unknown) => {
        if (!child || typeof child !== 'object') return true;
        const c = child as { type?: unknown; text?: unknown };
        return c.type === 'text' && (typeof c.text !== 'string' || c.text.trim().length === 0);
      });
    });
  } catch {
    return true;
  }
}

function hasWords(editor: NoteEditorHandle | null): boolean {
  const now = editor?.getSnapshot();
  return now ? !isNoteSnapshotEmpty(now) : false;
}

/**
 * A notice in the active UI language; each part is a whole sentence. Changes that were made are told
 * by a line of their own.
 */
export function formatAdditionNotice(
  applied: NoteAddition[],
  failedCount: number,
  failedChanges = 0,
): string | null {
  const parts: string[] = [];
  if (applied.length === 1) {
    const caption = applied[0]?.caption;
    parts.push(
      caption
        ? t({
            message: `Added “${caption}”.`,
            comment: 'Notice on a note page; caption is the title of the added section',
          })
        : t({ message: 'Added.', comment: 'Above a note or a comment that got something new' }),
    );
  } else if (applied.length > 1) {
    parts.push(
      t({
        message: plural(
          { sectionCount: applied.length },
          {
            one: 'Added # section.',
            other: 'Added # sections.',
          },
        ),
      }),
    );
  }
  if (failedCount > 0) {
    parts.push(
      t({
        message: plural(failedCount, {
          one: 'One addition could not be inserted.',
          other: '# additions could not be inserted.',
        }),
      }),
    );
  }
  if (failedChanges > 0) {
    parts.push(
      t({
        message: plural(failedChanges, {
          one: 'One change could not be made, and was left out.',
          other: '# changes could not be made, and were left out.',
        }),
      }),
    );
  }
  return parts.length > 0 ? parts.join(' ') : null;
}

function withUndoHint(notice: string): string {
  return t({
    message: `${notice} ${ph({ shortcut: `${MOD}Z` })} to undo.`,
    comment: 'notice is a sentence about what changed in the note; shortcut is e.g. Ctrl+Z or ⌘Z',
  });
}

/** Test helper to reset module-level addition tracking between unit tests. */
export function resetNoteAdditionSessionStateForTests(): void {
  additionsInFlight.clear();
  uncommittedAdditions.clear();
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : t`Could not save this.`);

interface EnsuredPage {
  notePage: NotePage;
  created: boolean;
}

/** What an editor knows of the page of its note, which is made with the first words. */
export interface PageBeingMade {
  /** Under way: a second save waits for it. */
  making: Promise<EnsuredPage | null> | null;
  /** The server has it, or may have it: it did not say no. */
  mayExist: boolean;
  /** How many saves there were. */
  saves: number;
}

export const noPageYet = (): PageBeingMade => ({ making: null, mayExist: false, saves: 0 });

/**
 * Saves a note, creating its page with the first words. Creating it again is safe, also when the
 * server had stored it but stopped before it could say so: it then returns the page it has, and the
 * words are saved to that one. A note without words is not worth a page, unless it had some.
 */
export async function saveNoteSnapshot(
  snapshot: NoteSnapshot,
  options: {
    notePageId: string | null;
    page: PageBeingMade;
    ensurePage: ((snapshot: NoteSnapshot) => Promise<EnsuredPage | null>) | undefined;
    update: (input: NoteSnapshot & { notePageId: string }) => Promise<unknown>;
  },
): Promise<void> {
  const { page, ensurePage } = options;
  const number = ++page.saves;
  let { notePageId } = options;
  if (!notePageId) {
    if (!ensurePage || (!page.mayExist && isNoteSnapshotEmpty(snapshot))) return;
    const first = page.making === null;
    page.mayExist = true;
    page.making ??= ensurePage(snapshot)
      .catch((err: unknown) => {
        if (err instanceof RpcError) page.mayExist = false;
        throw err;
      })
      .finally(() => {
        page.making = null;
      });
    const ensured = await page.making;
    // A newer save may not have had to wait. This one must not go over it.
    if (!ensured || (first && ensured.created) || number !== page.saves) return;
    notePageId = ensured.notePage.id;
  }
  await options.update({ notePageId, ...snapshot });
}

export interface UseNotePageSessionOptions {
  /** The page of the note, or `null` as long as nobody has made one, as on a new highlight. */
  notePageId: string | null;
  /** For the note of a highlight, which can be written in before it has an id: `draftSaveKey`. */
  draftKey?: string;
  /** Whether its editor is on screen, or about to be. Another one can have the note meanwhile. */
  isOpen?: boolean;
  /** Called right before saving what the learner did (e.g. `keep('note:id')` in NoteStage). */
  onWillSave?: (notePageId: string) => void;
  /**
   * Called on the first non-empty save when `notePageId` is `null`. Should idempotently create
   * (or retrieve) the attached note page and return it.
   */
  onEnsurePage?: (snapshot: NoteSnapshot) => Promise<EnsuredPage | null>;
  /**
   * Its note was deleted elsewhere while the learner had something in it that is not saved. Gets all
   * that the editor had at the end. Without this, that goes with the note.
   */
  onLeftOver?: (deletedId: string, now: NoteText) => Promise<void>;
}

const NOTHING_STANDS: Standings = { canTakeBack: [], undone: [], there: [] };

let openings = 0;
/** Another name each time an editor opens, so that it starts from what is newest by then. */
const nextOpening = () => String(++openings);

/**
 * Shared editing session hook for both `NoteStage` tabs and the compact `NoteEditor` in the PDF
 * reader's side panel:
 * - Acquires the in-window single-editor claim lock so two editors never overwrite each other.
 * - Registers the live editor inserter for highlights and tutor replies (`Ctrl+Z` undoable).
 * - Applies queued tutor `note_additions` and commits them atomically with retry backoff.
 * - Supports lazy page creation on first non-empty save when `notePageId` starts as `null`.
 * - Keeps what the tutor writes on such a page in that very moment: until the first words of the
 *   editor are there, it is not an editor of that page yet (`notePageId` here is null).
 *
 * It is for one note: from `null` to its first id, and never from one id to another.
 */
export function useNotePageSession({
  notePageId: pageId,
  draftKey,
  isOpen = true,
  onWillSave,
  onEnsurePage,
  onLeftOver,
}: UseNotePageSessionOptions) {
  const editorRef = useRef<NoteEditorHandle | null>(null);
  const [page] = useState(noPageYet);
  /** The page that the editor opened with, or that has its words by now. */
  const [ownPageId, setOwnPageId] = useState<string | null>(null);
  if (pageId && ownPageId !== pageId && !page.mayExist && !hasWords(editorRef.current)) {
    setOwnPageId(pageId);
  }
  const notePageId = ownPageId === pageId ? pageId : null;

  const { additions, query: additionsQuery } = useNotePageAdditionsData(notePageId ?? undefined);
  const areAdditionsRead = !additionsQuery.isFetching;
  const updateNotePage = useUpdateNotePageMutation();
  const applyAdditions = useApplyNoteAdditionsMutation();
  const settleChanges = useSettleNoteChangesMutation();
  const loadNoteBefore = useLoadNoteBefore();

  const mountedRef = useRef(true);
  const onWillSaveRef = useRef(onWillSave);
  onWillSaveRef.current = onWillSave;
  const onEnsurePageRef = useRef(onEnsurePage);
  onEnsurePageRef.current = onEnsurePage;
  const onLeftOverRef = useRef(onLeftOver);
  onLeftOverRef.current = onLeftOver;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [editorReady, setEditorReady] = useState(false);
  /** Of the text, and of the name: that one is saved does not mean that the other is. */
  const [textError, setTextError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resolveAttempts, setResolveAttempts] = useState(0);
  /** `opening` is null while another editor has the note, or this one is not open. */
  const [claimState, setClaimState] = useState<{
    id: string | null;
    opening: string | null;
    /** Before it has asked, nobody is in its way. */
    isBlocked?: boolean;
  }>({ id: pageId, opening: null });

  // Acquire single-editor lock for this page, also while its words are not there yet.
  useEffect(() => {
    if (!isOpen) {
      setClaimState({ id: null, opening: null });
      setEditorReady(false);
      return;
    }
    if (!pageId) {
      setClaimState({ id: null, opening: nextOpening() });
      return;
    }
    let release = claimNoteEditor(pageId);
    if (release) {
      setClaimState({ id: pageId, opening: nextOpening() });
      return () => release?.();
    }
    // Blocked: take over as soon as the other editor (reader or tab) lets go.
    setClaimState({ id: pageId, opening: null, isBlocked: true });
    const unsubscribe = onNoteEditorReleased((releasedId) => {
      if (releasedId !== pageId || release) return;
      release = claimNoteEditor(pageId);
      if (release) setClaimState({ id: pageId, opening: nextOpening() });
    });
    return () => {
      unsubscribe();
      release?.();
    };
  }, [pageId, isOpen]);

  const opening = claimState.id === pageId ? claimState.opening : null;
  const claimed = opening !== null;
  const blockedByOtherEditor =
    isOpen && pageId !== null && claimState.id === pageId && claimState.isBlocked === true;
  const { detail, query: detailQuery } = useNotePageOpening({ notePageId, draftKey, opening });

  const tellServerRef = useRef<(to: 'undone' | 'there') => void>(() => undefined);
  const saved = useCallback((snapshot: NoteSnapshot) => {
    editorRef.current?.markCommitted(snapshot.content);
    if (mountedRef.current) setTextError(null);
    tellServerRef.current('there');
    tellServerRef.current('undone');
  }, []);
  /** For the caller to throw again, so that the editor knows its text is not saved. */
  const notSaved = useCallback((err: unknown) => {
    if (mountedRef.current) setTextError(errorText(err));
    return err;
  }, []);

  /** Commits `snapshot` together with every uncommitted addition of this note. */
  const commitWithAdditions = useCallback(
    async (snapshot: NoteSnapshot) => {
      if (!notePageId) return;
      const batch = buildAdditionCommitPayload(notePageId, snapshot);
      if (!batch) return;
      try {
        await applyAdditions.mutateAsync(batch.payload);
        forgetUncommittedAdditions(notePageId, batch.ids);
        saved(snapshot);
        if (mountedRef.current) setResolveAttempts(0);
      } catch (err) {
        if (mountedRef.current) setResolveAttempts((n) => n + 1);
        throw notSaved(err);
      }
    },
    [notePageId, applyAdditions, saved, notSaved],
  );

  // Retry a failed commit with backoff while the note stays open: what the tutor wrote waits for it.
  useEffect(() => {
    if (!pageId || !claimed || !editorReady || resolveAttempts === 0) return;
    const delay = Math.min(30_000, 2_000 * 2 ** (resolveAttempts - 1));
    const timer = window.setTimeout(() => {
      editorRef.current?.save().catch(() => undefined);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [pageId, claimed, editorReady, resolveAttempts]);

  // It opened with what the last editor could not save. From now on this one tries, and says so.
  const isUnsaved = detail?.isUnsaved ?? false;
  useEffect(() => {
    if (!editorReady || !isUnsaved) return;
    // The editor that could not save it may have made the page all the same. Then it has to be told
    // also that everything was erased.
    page.mayExist = true;
    editorRef.current?.save().catch(() => undefined);
  }, [editorReady, isUnsaved, page]);

  // Apply queued tutor Markdown additions once the editor is hydrated and holds the lock.
  useEffect(() => {
    const handle = editorRef.current;
    if (!notePageId || !claimed || !editorReady || !handle) return;
    // They go in as they were written: the next one can change something in the one before.
    if (!areAdditionsRead) return;
    const fresh = additions.filter((a) => a.status === 'pending' && !additionsInFlight.has(a.id));
    if (fresh.length === 0) return;

    for (const a of fresh) additionsInFlight.add(a.id);
    const written = handle.write(fresh);
    const failed = new Set(written.flatMap((one) => ('error' in one ? [one.id] : [])));
    // The second try of a reply goes to the end as well where the first is not there any more.
    const atEnd = new Set(
      written.flatMap((one) => ('isAtEnd' in one && one.isAtEnd ? [one.id] : [])),
    );
    const added = fresh.filter((a) => atEnd.has(a.id));
    const notMade = fresh.filter((a) => failed.has(a.id));
    const failedChanges = notMade.filter((a) => a.place !== null).length;
    const message = formatAdditionNotice(added, notMade.length - failedChanges, failedChanges);
    if (message) setNotice(added.length > 0 ? withUndoHint(message) : message);

    recordUncommittedAdditions(notePageId, written);
    // This commits them. A failure is tried again above.
    handle.save().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run when editor is ready or additions arrive
  }, [notePageId, claimed, editorReady, additions, areAdditionsRead]);

  const ensurePage = useCallback(async (snapshot: NoteSnapshot): Promise<EnsuredPage | null> => {
    const ensured = (await onEnsurePageRef.current?.(snapshot)) ?? null;
    if (ensured && mountedRef.current) setOwnPageId(ensured.notePage.id);
    return ensured;
  }, []);

  /** Resolves once the server has `snapshot`; rejects when it does not. */
  const handleSave = useCallback(
    async (snapshot: NoteSnapshot): Promise<void> => {
      if (pageId && isNoteDropped(pageId) && (await goesWithNote(pageId))) return;
      // When nothing in it was ever on that page, it makes the next one like any other.
      if (notePageId && isNoteDeleted(notePageId)) {
        // An editor that opened with what could not be saved does not know whose that is.
        const isTheirs = snapshot.byLearner || isUnsaved;
        return isTheirs ? onLeftOverRef.current?.(notePageId, snapshot) : undefined;
      }
      if (notePageId) {
        if (snapshot.byLearner) onWillSaveRef.current?.(notePageId);
        if (hasUncommittedAdditions(notePageId)) {
          page.saves++;
          return commitWithAdditions(snapshot);
        }
      }
      try {
        await saveNoteSnapshot(snapshot, {
          notePageId,
          page,
          ensurePage,
          update: updateNotePage.mutateAsync,
        });
      } catch (err) {
        if (pageId && !notePageId && mountedRef.current) setResolveAttempts((n) => n + 1);
        throw notSaved(err);
      }
      saved(snapshot);
    },
    [
      commitWithAdditions,
      pageId,
      notePageId,
      isUnsaved,
      page,
      ensurePage,
      updateNotePage,
      saved,
      notSaved,
    ],
  );

  /** What replies changed in the note, the last one last. */
  const changes = useMemo(
    () =>
      additions.flatMap(({ id, turnId, caption, status, swap }) =>
        swap ? [{ id, turnId, caption, swap, isUndone: status === 'undone' }] : [],
      ),
    [additions],
  );
  const changesRef = useRef(changes);
  changesRef.current = changes;
  const [standings, setStandings] = useState<Standings>(NOTHING_STANDS);
  const standingsRef = useRef(standings);
  standingsRef.current = standings;
  const last = changes.findLast(({ id }) => standings.canTakeBack.includes(id));
  const settle = useCallback(
    async (ids: readonly string[], to: SettleNoteChangesInput['to']): Promise<boolean> => {
      if (!notePageId || ids.length === 0) return true;
      // The window says so when it fails.
      return settleChanges.mutateAsync({ notePageId, ids: [...ids], to }).then(
        () => true,
        () => false,
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the mutation is a new one each time
    [notePageId],
  );
  // Ctrl+Z takes a change back as well, and redo brings it in again. The server hears of either, so
  // that it need not be guessed when the note opens again. What it refused is said with the next save.
  const isUndoneThere = useRef(new Map<string, boolean>());
  const tellServer = useCallback(
    (to: 'undone' | 'there') => {
      const now = new Set(standingsRef.current[to]);
      const ids = changesRef.current
        .filter(({ id, isUndone }) => {
          const known = isUndoneThere.current.get(id) ?? isUndone;
          return now.has(id) && known !== (to === 'undone');
        })
        .map(({ id }) => id);
      if (ids.length === 0) return;
      void settle(ids, to).then((isHeard) => {
        // What it was before is known when it is refused, though the window shows the new one.
        for (const id of ids) isUndoneThere.current.set(id, isHeard === (to === 'undone'));
      });
    },
    [settle],
  );
  useEffect(() => {
    if (!claimed || !editorReady) return;
    // What was said when it was undone is not so any more.
    if (changes.some(({ id, isUndone }) => isUndone && standings.there.includes(id))) {
      setNotice(null);
    }
    tellServer('there');
    if (!changes.some(({ id, isUndone }) => !isUndone && standings.undone.includes(id))) return;
    // Only once the note is saved without them, or they could not be undone after a crash.
    editorRef.current?.save().then(
      () => tellServer('undone'),
      () => undefined,
    );
  }, [claimed, editorReady, changes, standings, tellServer]);
  tellServerRef.current = tellServer;
  /** A second click while the first is still at work has nothing more to do. */
  const isUndoing = useRef(false);
  const versions = useNotesBefore(notePageId ?? undefined);
  const [isBeforeOpen, setBeforeOpen] = useState(false);
  const before: NotesBefore = { versions, isOpen: isBeforeOpen, setOpen: setBeforeOpen };
  const idsOfReply = () =>
    changes
      .filter(({ id, turnId }) => turnId === last?.turnId && standings.there.includes(id))
      .map(({ id }) => id);
  const undoReply = async (ofReply: readonly string[]) => {
    if (!notePageId || ofReply.length === 0) return;
    // Without it Undo goes place by place, as it does when they wrote in the note since.
    const note = await loadNoteBefore(notePageId, ofReply[0]!).catch(() => null);
    const editor = editorRef.current;
    const taken = editor?.takeBack(new Set(ofReply), note);
    if (!editor || !taken) return;
    if (taken.isLeft) {
      setNotice(
        t`So much is different since that this can’t be undone here. How it was before is in the ⋯ menu.`,
      );
      setBeforeOpen(true);
      await settle(ofReply, 'kept');
      return;
    }
    const { atEnd } = taken;
    setNotice(
      atEnd > 0
        ? t({
            message: plural(atEnd, {
              one: 'You have written in one of the places since, so what stood there before is at the end now.',
              other:
                'You have written in # of the places since, so what stood there before is at the end now.',
            }),
          })
        : null,
    );
    // The server hears of it only once the note is saved without the change.
    const isSaved = await editor.save().then(
      () => true,
      () => false,
    );
    if (isSaved) await settle(ofReply, 'undone');
  };
  const change =
    claimed && editorReady && last
      ? {
          caption: last.caption,
          /** Of the last reply, as `keep` is. What one before it changed can be undone after that. */
          undo: () => {
            if (isUndoing.current) return;
            isUndoing.current = true;
            void undoReply(idsOfReply()).finally(() => {
              isUndoing.current = false;
            });
          },
          keep: () => void settle(idsOfReply(), 'kept'),
        }
      : null;

  const names = useRef(0);
  /** Resolves once the server has the new name; rejects when it does not. */
  const rename = useCallback(
    async (title: string): Promise<void> => {
      if (!notePageId) return;
      const number = ++names.current;
      try {
        await updateNotePage.mutateAsync({ notePageId, title });
        if (mountedRef.current) setNameError(null);
      } catch (err) {
        if (mountedRef.current && number === names.current) setNameError(errorText(err));
        throw err;
      }
    },
    [notePageId, updateNotePage],
  );
  /** The learner took the new name back: that it could not be saved matters to nobody. */
  const keepName = useCallback(() => {
    names.current++;
    setNameError(null);
  }, []);

  // Register live editor inserter for highlights and tutor replies (`Ctrl+Z` undoable).
  useEffect(() => {
    if (!pageId || !claimed || !editorReady) return;
    return registerLiveNoteEditor(pageId, (nodes, nextNotice) => {
      const editor = editorRef.current;
      if (!editor?.appendNodes(nodes)) return false;
      // The editor keeps what could not be saved.
      editor.save().catch(() => undefined);
      if (nextNotice) setNotice(withUndoHint(nextNotice));
      return true;
    });
  }, [pageId, claimed, editorReady]);

  const isUnsavedNow = useIsUnsaved(notePageId ? noteSaveKey(notePageId) : (draftKey ?? ''));

  return {
    /** Null while there is no page, or the words of its editor are not on it yet. */
    notePageId,
    editorRef,
    editorReady,
    setEditorReady,
    /** Its page was made with words of this editor, or may have been. */
    hasMadePage: () => page.mayExist,
    detail,
    detailQuery,
    claimed,
    blockedByOtherEditor,
    saveError: textError ?? nameError,
    notice,
    setNotice,
    /** What the tutor changed in the note, while the learner can take it back. */
    change,
    /** For the editor: where that is. */
    changes,
    setStandings,
    before,
    /** Its text. Its name is only shown, and saved, where the note has a page. */
    saving: isUnsavedNow,
    handleSave,
    rename,
    keepName,
  };
}
