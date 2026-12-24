import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  collectNoteImageRefs,
  collectNoteItemRefs,
  NOTE_PAGE_TITLE_MAX_CHARS,
  type NoteBefore,
  type NotePage,
} from '@fairuz/contracts';
import { useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { useCreateNotePageMutation, useNoteBeforeText } from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { RichMarkdown } from '../rich-markdown.tsx';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';
import { UndoIcon } from '../ui/icons.tsx';
import { MenuItem } from '../ui/menu.tsx';
import { Select } from '../ui/select.tsx';

/** The versions of a note from before the tutor changed it, and whether one is being looked at. */
export interface NotesBefore {
  /** The newest first. */
  versions: readonly NoteBefore[];
  isOpen: boolean;
  setOpen: (isOpen: boolean) => void;
}

/** In the menu of a note, for a week after the tutor changed it. */
export function NoteBeforeItem({ before }: { before: NotesBefore }) {
  if (before.versions.length === 0) return null;
  return (
    <MenuItem onClick={() => before.setOpen(true)}>
      <UndoIcon size={14} />
      <Trans>Before Fairuz changed it…</Trans>
    </MenuItem>
  );
}

/**
 * How the note was, to read and to copy from. It asks nothing of what Undo knows, and never
 * writes in the note, so that whatever was undone, kept or written since, the old words are here.
 */
export function NoteBeforeDialog({
  notePage,
  before,
}: {
  notePage: NotePage;
  before: NotesBefore;
}) {
  const { t } = useLingui();
  return (
    <DialogRoot open={before.isOpen && before.versions.length > 0} onOpenChange={before.setOpen}>
      <DialogContent
        wide
        title={t`Before Fairuz changed it`}
        description={t`This is how the note was before the change. It stays here for a week after that, whatever you write in the note.`}
      >
        <Versions notePage={notePage} before={before} />
      </DialogContent>
    </DialogRoot>
  );
}

function hasPictures(content: string): boolean {
  const doc = JSON.parse(content) as unknown;
  return collectNoteImageRefs(doc).length > 0 || collectNoteItemRefs(doc).length > 0;
}

function Versions({ notePage, before }: { notePage: NotePage; before: NotesBefore }) {
  const { t } = useLingui();
  const { date } = useFormatters();
  const { open } = useTabActions();
  const createNotePage = useCreateNotePageMutation();
  const { versions } = before;
  const [picked, setPicked] = useState(versions[0]!.id);
  const [isCopied, setIsCopied] = useState(false);
  const { text, query } = useNoteBeforeText(notePage.id, picked);

  const options = versions.map(({ id, at, caption }) => {
    const when = date(at, { dateStyle: 'medium', timeStyle: 'short' });
    return { value: id, label: caption ? `${when} · ${caption}` : when };
  });

  async function copy() {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text.markdown);
      setIsCopied(true);
      window.setTimeout(() => setIsCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  function titleOfCopy(): string {
    const named = (name: string) =>
      t({
        message: `${ph({ name })} (as it was)`,
        comment:
          'Names a copy of a note from before the tutor changed it; name is that of the note',
      });
    // A long name is cut, and never what says that this is another note.
    const { title } = notePage;
    const tooMany = named(title).length - NOTE_PAGE_TITLE_MAX_CHARS;
    return tooMany > 0
      ? named(`${title.slice(0, title.length - tooMany - 1).trimEnd()}…`)
      : named(title);
  }

  async function saveAsNote() {
    if (!text) return;
    const { projectId } = notePage;
    // The window says so when it fails.
    const made = await createNotePage
      .mutateAsync({ projectId, title: titleOfCopy(), ...text })
      .catch(() => null);
    if (!made) return;
    before.setOpen(false);
    open({ kind: 'note', id: made.id }, { keep: true });
  }

  return (
    <>
      {options.length > 1 ? (
        <Select
          label={t`Which version`}
          value={picked}
          options={options}
          onChange={setPicked}
          className="mb-3 w-full"
        />
      ) : null}
      <div className="max-h-[50vh] min-h-24 overflow-y-auto rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm">
        {text ? (
          text.markdown.trim() ? (
            <RichMarkdown content={text.markdown} citedResourceId={notePage.anchor?.resourceId} />
          ) : (
            <p className="text-stone-600">
              <Trans comment="A note, as it was before">There was nothing in it.</Trans>
            </p>
          )
        ) : (
          <p className="text-xs text-stone-500">
            {query.isError
              ? t`Could not open this note.`
              : t({ message: 'Opening…', context: 'loading' })}
          </p>
        )}
      </div>
      {text && hasPictures(text.content) ? (
        <p className="mt-2 text-xs text-stone-600">
          <Trans>
            Pictures and sketches are only named here. They are there again when you save this as a
            note of its own.
          </Trans>
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="ghost" disabled={!text} onClick={() => void copy()} className="me-auto">
          {isCopied ? t({ message: 'Copied', context: 'clipboard' }) : t`Copy as Markdown`}
        </Button>
        <Button
          variant="secondary"
          disabled={!text || createNotePage.isPending}
          onClick={() => void saveAsNote()}
        >
          <Trans>Save as a note of its own</Trans>
        </Button>
        <DialogClose
          render={
            <Button variant="primary">
              <Trans>Close</Trans>
            </Button>
          }
        />
      </DialogFooter>
    </>
  );
}
