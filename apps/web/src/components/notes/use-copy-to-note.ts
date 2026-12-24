import { NOTE_PAGE_TITLE_MAX_CHARS } from '@fairuz/contracts';
import { useCreateNotePageMutation } from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { markdownToProseMirrorDoc } from './note-markdown.ts';

/** Puts a text into a new note, and opens that. */
export function useCopyToNote(projectId: string | undefined) {
  const { open } = useTabActions();
  const createNotePage = useCreateNotePageMutation();
  return {
    isPending: createNotePage.isPending,
    toNote: (title: string, markdown: string) => {
      if (!projectId) return;
      void createNotePage
        .mutateAsync({
          projectId,
          title: title.slice(0, NOTE_PAGE_TITLE_MAX_CHARS),
          content: JSON.stringify(markdownToProseMirrorDoc(markdown)),
          markdown,
        })
        // The menu that this was chosen in can be gone by then, and a callback of `mutate` with it.
        .then((created) => open({ kind: 'note', id: created.id }, { keep: true }))
        // The top of the window says why.
        .catch(() => undefined);
    },
  };
}
