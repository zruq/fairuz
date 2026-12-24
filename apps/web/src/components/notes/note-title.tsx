import { useLingui } from '@lingui/react/macro';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { leftUnsaved, useAutosave } from '../../state/autosave.ts';
import { titleSaveKey } from '../../state/note-saving.ts';

const MAX_TITLE = 160;
const RENAME_DEBOUNCE_MS = 600;

/** The note's name, edited in place at the top of the page. Enter moves into the body. */
export const NoteTitle = forwardRef<
  HTMLTextAreaElement | null,
  {
    notePageId: string;
    title: string;
    onRename: (title: string) => Promise<unknown>;
    /** They took the new name back. */
    onKeepName: () => void;
    onEnter: () => void;
  }
>(function NoteTitle({ notePageId, title, onRename, onKeepName, onEnter }, ref) {
  const { t } = useLingui();
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  useImperativeHandle(ref, () => inputRef.current as HTMLTextAreaElement, []);
  /** What it was called last, when that could not be saved. */
  const [left] = useState(() => leftUnsaved(titleSaveKey(notePageId)) as string | null);
  const [draft, setDraft] = useState(left ?? title);
  const [focused, setFocused] = useState(false);
  const nameRef = useRef(left ?? title);
  /** The names that were sent from here: they come back as the title, also after a newer one. */
  const [sent] = useState(() => new Set<string>());
  const autosave = useAutosave(
    titleSaveKey(notePageId),
    () => {
      sent.add(nameRef.current);
      return onRename(nameRef.current);
    },
    RENAME_DEBOUNCE_MS,
    () => nameRef.current,
  );

  // Follow renames made elsewhere (the sidebar) unless the learner is typing here. They are newer
  // than a name that could not be saved.
  const seenRef = useRef(title);
  useEffect(() => {
    if (focused || title === seenRef.current) return;
    seenRef.current = title;
    if (autosave.isUnsaved && sent.has(title)) return;
    if (title !== nameRef.current) autosave.cancel();
    nameRef.current = title;
    setDraft(title);
  }, [title, focused, autosave, sent]);

  function edit(value: string) {
    setDraft(value);
    const next = value.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
    // An empty name is not saved; leaving the field brings the last one back.
    if (!next || next === nameRef.current) return;
    nameRef.current = next;
    autosave.touch();
  }

  // The note shows it when it fails.
  const saveNow = () => void autosave.flush().catch(() => undefined);

  // From now on this one tries, and says so.
  useEffect(() => {
    if (left === null) return;
    autosave.touch();
    autosave.flush().catch(() => undefined);
  }, [left, autosave]);

  return (
    <textarea
      ref={inputRef}
      rows={1}
      dir="auto"
      value={draft}
      maxLength={MAX_TITLE}
      placeholder={t({ message: 'Untitled', context: 'note' })}
      aria-label={t`Note name`}
      spellCheck
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        edit(e.target.value.replace(/\n/g, ''));
      }}
      onBlur={() => {
        setFocused(false);
        saveNow();
        setDraft(nameRef.current);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || (e.key === 'ArrowDown' && isCaretAtEnd(e.currentTarget))) {
          e.preventDefault();
          saveNow();
          onEnter();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          autosave.cancel();
          onKeepName();
          nameRef.current = title;
          setDraft(title);
          onEnter();
        }
      }}
      className="field-sizing-content fairuz-note-title mb-6 block w-full resize-none overflow-hidden bg-transparent text-stone-950 outline-none placeholder:text-stone-300"
    />
  );
});

function isCaretAtEnd(el: HTMLTextAreaElement) {
  return el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
}
