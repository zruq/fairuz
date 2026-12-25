import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import {
  type Artifact,
  MISTAKE_QUIZ_SKILL_ID,
  type MistakeReading,
  type MistakeRecall,
  mentionLink,
} from '@fairuz/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { endMistakeDraft, useMistakeDrafts } from '../../../state/mistake-drafts.ts';
import { passageSpotsQueryOptions } from '../../../state/query-options.ts';
import { useReaderFocus } from '../../../state/reader-focus.ts';
import {
  useMistakesData,
  useResourcesData,
  useRpcReady,
  useThreadsData,
} from '../../../state/use-workbench-data.ts';
import { useTabActions } from '../../../state/use-workbench-tabs.ts';
import { newChatKey, useWorkbenchStore } from '../../../state/workbench-store.ts';
import { useNewChat } from '../../chat/use-new-chat.ts';
import { useCitationText } from '../../use-citation-text.ts';

/** Where the learner is with the mistake that a page is about; null until it is known. */
export function useMistakeOf({ id, projectId }: Pick<Artifact, 'id' | 'projectId'>) {
  const { mistakes } = useMistakesData(projectId);
  return mistakes.find(({ artifactId }) => artifactId === id) ?? null;
}

/** `saved` is what is there without a draft. */
export function useDraft(id: string, projectId: string, saved: string) {
  const [text, setText] = useState(() => useMistakeDrafts.getState()[id]?.text ?? saved);
  const [hadDraft] = useState(() => text !== saved);
  useEffect(() => {
    if (text !== saved) useMistakeDrafts.setState({ [id]: { projectId, text } });
    else endMistakeDraft(id);
  }, [id, projectId, text, saved]);
  return { text, setText, hadDraft };
}

/** The chat that goes on from the page. Until there is one, a new one is begun. */
export function useMistakeChat(
  { id, projectId, title }: Pick<Artifact, 'id' | 'projectId' | 'title'>,
  chatId: string | null,
) {
  const { t } = useLingui();
  const { newChat, open } = useTabActions();
  const { threads } = useThreadsData(projectId);
  const setComposerDraft = useWorkbenchStore((s) => s.setComposerDraft);
  const focusComposer = useWorkbenchStore((s) => s.focusComposer);
  const show = () => {
    if (!chatId) return;
    open({ kind: 'chat', id: chatId });
    focusComposer(chatId);
  };
  return {
    show,
    talk: () => {
      if (threads.some((thread) => thread.id === chatId)) {
        show();
        return;
      }
      newChat();
      setComposerDraft(
        t({
          message: `Can we talk about ${ph({ mistake: mentionLink({ kind: 'artifact', id }, title) })}?`,
          comment:
            'Drafted in the chat box; the learner sends it to the tutor as their own message. {mistake} is what the mistake is about',
        }),
        newChatKey(projectId),
      );
    },
  };
}

/** What the tutor makes for a mistake once they ask, each in a chat of its own. */
export function useStartedByMistake({ id, title }: Pick<Artifact, 'id' | 'title'>) {
  const { t } = useLingui();
  const chat = useNewChat();
  const link = () => mentionLink({ kind: 'artifact', id }, title);
  return {
    isBusy: chat.busy,
    quizMe: () =>
      chat.start(
        t({
          message: `Quiz me on ${ph({ mistake: link() })}.`,
          comment:
            'Message sent to the tutor for the learner. {mistake} is what the mistake is about',
        }),
        { skillId: MISTAKE_QUIZ_SKILL_ID },
      ),
    make: (skillId: string, what: string) =>
      chat.start(
        t({
          message: `Make me this for ${ph({ mistake: link() })}: ${what}`,
          comment:
            'Message sent to the tutor for the learner. {mistake} is what the mistake is about; {what} is something to do about it in the tutor’s words, such as “Flatten the plane, and watch which vectors end up at 0”',
        }),
        { skillId },
      ),
  };
}

/** A page as the learner knows it, with the name of its file when there are others. */
export function usePlaceText(projectId: string) {
  const { resources } = useResourcesData(projectId);
  const citationText = useCitationText();
  return ({ resourceId, pageNum }: { resourceId: string; pageNum: number }) => {
    const file = resources.length > 1 && resources.find(({ id }) => id === resourceId);
    const page = citationText({ resourceId, pageNum });
    return file ? `${file.title}, ${page}` : page;
  };
}

/** Opens pages of the project's files beside a mistake, which stays in view. */
export function usePagesBeside({ id }: Pick<Artifact, 'id'>) {
  const { openBeside } = useTabActions();
  const openPage = (resourceId: string, page: number) =>
    openBeside({ kind: 'pdf', id: resourceId }, { kind: 'artifact', id }, page);
  return {
    openReading: ({ resourceId, pageNum, firstWords, lastWords }: MistakeReading) => {
      openPage(resourceId, pageNum);
      const passage = firstWords ? { firstWords, lastWords } : null;
      useReaderFocus.getState().showSource(resourceId, pageNum, passage);
    },
    /** Where the answer is, which has a strip over it until it was tried. */
    openPlace: ({ resourceId, pageNum, words }: RecallPlace, isLifted = false) => {
      openPage(resourceId, pageNum);
      useReaderFocus.getState().showWords({ resourceId, page: pageNum, words }, isLifted);
    },
  };
}

type RecallPlace = NonNullable<MistakeRecall['place']>;

/**
 * Where the book has something to know by heart. Null when it can't be covered there: such a page
 * would give the answer away.
 */
export function useCoverablePlace(projectId: string, recall: MistakeRecall | null) {
  const ready = useRpcReady();
  const { resources } = useResourcesData(projectId);
  const place = recall?.place ?? null;
  const file = resources.find(({ id }) => id === place?.resourceId) ?? null;
  const { data: spots } = useQuery(
    passageSpotsQueryOptions(
      file,
      place && { page: place.pageNum, text: { words: place.words } },
      ready,
    ),
  );
  return file && spots && spots.length > 0 ? place : null;
}
