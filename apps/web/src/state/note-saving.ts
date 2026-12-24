import type { NotePage, NotePageDetailResult } from '@fairuz/contracts';
import { inTurn } from '../lib/in-turn.ts';
import {
  Autosave,
  leaveOnceSaved,
  leftUnsaved,
  registerEditor,
  saveAllUnsaved,
  saveUnsaved,
  sendAgain,
  withoutSaving,
} from './autosave.ts';
import { untilNoteEditorIsThere } from './note-insert-bridge.ts';
import { LONGEST_MS, until } from './work-under-way.ts';

export type NoteText = Pick<NotePageDetailResult, 'content' | 'markdown'>;

/** A note an editor starts with. */
export interface OpenedNote extends NoteText {
  /** It is what the last editor could not save, so it still has to be. */
  isUnsaved: boolean;
}

/** For the `Autosave` of its editor. */
export const noteSaveKey = (notePageId: string) => `note:${notePageId}`;

export const titleSaveKey = (notePageId: string) => `note-title:${notePageId}`;

/**
 * The same for the note of a highlight, before its first words are saved. There can be a page by then:
 * when the tutor has just made it, what it wrote there is not in the editor yet.
 */
export const draftSaveKey = (cropId: string) => `note-on:${cropId}`;

/** What is typed in a note, also in one that was only just begun. */
export async function saveNoteText({ id, anchor }: NotePage): Promise<void> {
  if (anchor) await saveUnsaved(draftSaveKey(anchor.cropId));
  await saveUnsaved(noteSaveKey(id));
}

/** Of all notes, what an editor has that is not saved yet. */
export const saveUnsavedNotes = (): Promise<void> =>
  saveAllUnsaved(noteSaveKey(''), titleSaveKey(''), draftSaveKey(''));

/** What the server has of each note, as far as this window knows. */
const savedTexts = new Map<string, NoteText>();

export const savedText = (notePageId: string): NoteText | null =>
  savedTexts.get(notePageId) ?? null;

/** Of a save that had only the name in it, there is nothing to know. */
export function noteTextSaved(notePageId: string, { content, markdown }: Partial<NoteText>): void {
  if (content === undefined || markdown === undefined) return;
  savedTexts.set(notePageId, { content, markdown });
}

/** Nothing can be saved to these any more. */
const deletedNotes = new Set<string>();

export const isNoteDeleted = (notePageId: string): boolean => deletedNotes.has(notePageId);

/** `cropId` is the highlight it was on. */
export function noteDeleted(notePageId: string, cropId: string | null): void {
  deletedNotes.add(notePageId);
  sendAgain(noteSaveKey(notePageId));
  // Its editor can still hold them as the first words on that highlight.
  if (cropId) sendAgain(draftSaveKey(cropId));
}

/** What is not saved of these goes with them, once they are deleted. */
const droppedNotes = new Map<string, Promise<unknown>>();

export const isNoteDropped = (notePageId: string): boolean => droppedNotes.has(notePageId);

/** Whether that is so. A save has to wait for this: it could make the note anew. */
export async function goesWithNote(notePageId: string): Promise<boolean> {
  await droppedNotes.get(notePageId)?.catch(() => undefined);
  return isNoteDropped(notePageId);
}

/**
 * For deleting a note in its own editor, or with its highlight: nothing of it is saved any more, also
 * not what is typed there until it is gone.
 */
export async function withoutNote<T>(
  { id, anchor }: NotePage,
  remove: () => Promise<T>,
): Promise<T> {
  // The first words on a highlight can still be a draft when it has a note.
  const draft = anchor ? [draftSaveKey(anchor.cropId)] : [];
  const removing = withoutSaving([...draft, noteSaveKey(id), titleSaveKey(id)], async () => {
    try {
      return await remove();
    } catch (err) {
      // The answer can get lost, and the news of it not.
      if (!isNoteDeleted(id)) droppedNotes.delete(id);
      throw err;
    }
  });
  droppedNotes.set(id, removing);
  return removing;
}

/**
 * Saves a text that no editor has, as if one had just closed with it: when that fails, the next one
 * of `key` starts with it.
 */
export function saveWithoutEditor(key: string, text: NoteText, save: () => Promise<unknown>): void {
  const autosave = new Autosave(key, save, 0, () => text);
  autosave.touch();
  void leaveOnceSaved(autosave, registerEditor(autosave.flush));
}

/** What the last editor still holds goes first. When that fails, it is what the next one gets. */
async function latest(key: string, read: () => Promise<NoteText>): Promise<OpenedNote> {
  try {
    await saveUnsaved(key);
  } catch {
    const left = leftUnsaved(key) as NoteText | null;
    if (left) return { content: left.content, markdown: left.markdown, isUnsaved: true };
  }
  const { content, markdown } = await read();
  return { content, markdown, isUnsaved: false };
}

/**
 * Reads a note for an editor that opens. From then on that editor has what is newest, so whoever adds
 * to the note meanwhile (`changeSavedNote`) waits until it is there. A note that can't be edited has
 * none, so nobody waits for ever.
 */
export function openNote(
  notePageId: string,
  draftKey: string | undefined,
  read: () => Promise<NoteText>,
): Promise<OpenedNote> {
  const { promise, resolve, reject } = Promise.withResolvers<OpenedNote>();
  const key = noteSaveKey(notePageId);
  // Another one can have the claim by the time that the note is read, and starts after this.
  const isThere = untilNoteEditorIsThere(notePageId);
  void inTurn(key, async () => {
    try {
      // From an editor that never heard that the note had been made. It would go over what is newer.
      if (draftKey) await saveUnsaved(draftKey);
      // When its name can't be saved either, the note shows that (`NoteTitle`).
      const name = saveUnsaved(titleSaveKey(notePageId)).catch(() => undefined);
      const [note] = await Promise.all([latest(key, read), name]);
      if (!note.isUnsaved) noteTextSaved(notePageId, note);
      resolve(note);
    } catch (err) {
      reject(err);
      return;
    }
    await until(performance.now() + LONGEST_MS, isThere, null);
  });
  return promise;
}

/** The note of a highlight that has none yet, as far as anybody knows. */
export const openDraft = (draftKey: string): Promise<OpenedNote> =>
  latest(draftKey, async () => ({ content: null, markdown: '' }));

/** Changes what is saved of a note, unless it is open by then: `change` finds out. */
export const changeSavedNote = <T>(notePageId: string, change: () => Promise<T>): Promise<T> =>
  inTurn(noteSaveKey(notePageId), change);
