import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { Crop, NotePage, Resource } from '@fairuz/contracts';
import { usePageNames } from '../../lib/page-names.ts';
import {
  useAppendNodesToNotePageMutation,
  useChangeMarksMutation,
  useCreateNotePageMutation,
  useDeleteCropMutation,
  useDiscussCropMutation,
  useResourcesData,
} from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { type WhichChat, workbenchStore } from '../../state/workbench-store.ts';
import {
  appendNodesToStoredNote,
  buildHighlightNoteNodes,
  extractNoteNodes,
} from '../notes/highlight-to-note.ts';
import { type NoteTarget, useNoteTargets } from '../notes/use-note-targets.ts';

/** What can be done with a saved highlight. Failures reach the global error banner. */
export interface HighlightActions {
  /** Pages a highlight can be copied to; the ones on screen come first. */
  notePages: NoteTarget[];
  /** Copies it, with its note, to a page, or to a new page that then opens. */
  copyToNote: (crop: Crop, target: NotePage | null) => Promise<{ target: NotePage; seen: boolean }>;
  openNotePage: (notePageId: string) => void;
  openChat: (threadId: string) => void;
  /**
   * Puts it in the message box of a chat, to go out with the next message. `attachPng`: its text
   * alone would lose something. Resolves with the chat, which is there from then on.
   */
  ask: (crop: Crop, attachPng: boolean, which: WhichChat) => Promise<string>;
  /** Resolves with what is left of it when a chat is about it. */
  remove: (crop: Crop, keepNote?: boolean) => Promise<Crop | null>;
  /**
   * Takes marks of the tutor's off, puts them back, or makes them the learner's, as it does
   * with passages asked about. Resolves with those the file still has.
   */
  changeMarks: (
    marks: readonly Crop[],
    to: 'removed' | 'mark' | 'highlight',
  ) => Promise<readonly Crop[]>;
}

export function useHighlightActions({
  projectId,
  resource,
  noteOf,
  activeThreadId,
  onOpenThread,
}: {
  projectId: string | undefined;
  resource: Resource | null;
  /** The chat that is open. None while that is a new one. */
  activeThreadId: string | undefined;
  noteOf: (crop: Crop) => NotePage | null;
  onOpenThread: (threadId: string) => void;
}): HighlightActions {
  const { t } = useLingui();
  const pages = usePageNames();
  const { resources } = useResourcesData(projectId);
  const createNotePage = useCreateNotePageMutation();
  const appendToNotePage = useAppendNodesToNotePageMutation();
  const discussCrop = useDiscussCropMutation();
  const deleteCrop = useDeleteCropMutation();
  const changeMarks = useChangeMarksMutation();
  const tabActions = useTabActions();

  const targets = useNoteTargets(projectId);
  const openNotePage = (id: string) => tabActions.open({ kind: 'note', id }, { keep: true });

  async function nodesFor(crop: Crop, from: Resource) {
    const attached = noteOf(crop);
    const rpc = workbenchStore.getState().rpcClient;
    const noteNodes =
      attached && rpc ? extractNoteNodes(await rpc.getNotePage(attached.id), from.id) : [];
    return buildHighlightNoteNodes({
      crop,
      noteNodes,
      resource: from,
      includeResourceTitle: resources.length > 1,
    });
  }

  return {
    notePages: targets,
    openNotePage,
    openChat: onOpenThread,
    async copyToNote(crop, target) {
      if (!resource) throw new Error('No PDF is open');
      const nodes = await nodesFor(crop, resource);
      if (target) {
        const result = await appendToNotePage.mutateAsync({
          notePage: target,
          nodes,
          notice: t`Added highlight from p. ${ph({ page: pages.name(crop.resourceId, crop.pageNum) })}.`,
        });
        return { target: result.notePage, seen: result.insertedLive };
      }
      const { content, markdown } = appendNodesToStoredNote(null, '', nodes);
      const title = t({
        message: `Notes on ${ph({ title: resource.title })}`,
        comment:
          'Default title of a new note page; the title is the PDF or the chat it is made from',
      }).slice(0, 160);
      const created = await createNotePage.mutateAsync({
        projectId: crop.projectId,
        title,
        content,
        markdown,
      });
      openNotePage(created.id);
      return { target: created, seen: true };
    },
    async ask(crop, attachPng, which) {
      const result = await discussCrop.mutateAsync({
        crop,
        resourceTitle: resource?.title ?? '',
        activeThreadId,
        which,
        attachPng,
      });
      onOpenThread(result.threadId);
      return result.threadId;
    },
    async remove(crop, keepNote) {
      return deleteCrop.mutateAsync({ crop, keepNote });
    },
    async changeMarks(marks, to) {
      const [first] = marks;
      if (!first) return [];
      const { projectId: inProject, resourceId } = first;
      const cropIds = marks.map(({ id }) => id);
      return changeMarks.mutateAsync({ projectId: inProject, resourceId, cropIds, to });
    },
  };
}
