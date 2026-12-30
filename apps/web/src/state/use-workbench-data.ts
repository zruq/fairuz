import { useLingui } from '@lingui/react/macro';
import type {
  Answering,
  AcceptedSetup,
  ActiveViewContext,
  AiChoice,
  AppSettings,
  Artifact,
  AssessmentRun,
  AnswerSketch,
  AssessmentRunResult,
  CreateProjectInput,
  Crop,
  Drawing,
  EnsureNotePageForCropInput,
  EnsureNotePageForCropResult,
  MergedTopic,
  Mistake,
  NoteAddition,
  NoteBefore,
  NotePage,
  NotePageDetailResult,
  ApplyNoteAdditionsInput,
  SettleNoteChangesInput,
  Project,
  ProviderDescriptor,
  OfficeState,
  ProviderSetupState,
  SetupProviderId,
  ProviderId,
  PluginReport,
  QuizRef,
  AnswerRef,
  AttachmentRef,
  ProviderModelOption,
  RecentItem,
  RememberedIn,
  Resource,
  RunSketches,
  SaveArtifactInput,
  SaveDrawingInput,
  SkillDefinition,
  SideChatOrigin,
  Thread,
  ThreadDetailResult,
  ThreadMessage,
  UpdateAppSettingsInput,
  UpdateArtifactInput,
  UpdateMistakeInput,
  GreetResult,
  GuidedMove,
  GuidedReading,
} from '@fairuz/contracts';
import {
  chatTitleFromMessage,
  hasResult,
  type WorkRef,
  hasOwnText,
  type ReadingText,
  type Spot,
  threadTitleFromText,
  isPluginOn,
} from '@fairuz/contracts';
import type { JSONContent } from '@tiptap/react';
import {
  MutationObserver,
  type QueryClient,
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { appendNodesToStoredNote } from '../components/notes/highlight-to-note.ts';
import type { CaptureSubmission } from '../components/pdf/capture.ts';
import { attachmentKey, attachmentKeysIn } from '../lib/composer-attachments.ts';
import { readCachedProviderModels } from '../lib/provider-models-cache.ts';
import { tryInsertIntoLiveNoteEditor } from './note-insert-bridge.ts';
import { mergeRewoundThreadDetail } from '../lib/chat-restart.ts';
import { noteDisplayTitle } from '../lib/default-titles.ts';
import { usePageLabels, usePageNames } from '../lib/page-names.ts';
import {
  buildCropImageUrl,
  buildDrawingImageUrl,
  buildPagePreviewUrl,
  buildTutorDrawingUrl,
} from '../lib/rpc-client.ts';
import { RpcError, threadErrorFrom } from '../lib/server-messages.ts';
import { newsWaiting, reportsOnScreen, resolveActiveView } from './active-view.ts';
import { saveUnsaved, withoutSaving } from './autosave.ts';
import {
  changeSavedNote,
  draftSaveKey,
  type NoteText,
  noteTextSaved,
  savedText,
  saveNoteText,
  saveWithoutEditor,
  titleSaveKey,
  withoutNote,
} from './note-saving.ts';
import { DEFAULT_APP_SETTINGS, resolveEffectiveProviderId } from './provider-selection.ts';
import { endDraftsOfMistake } from './mistake-drafts.ts';
import { cacheGuidedReading } from './guided-readings.ts';
import { queryKeys } from './query-keys.ts';
import { ShownEarly } from './shown-early.ts';
import { askForWorkPlaces, cacheWorkPlace } from './work-places.ts';
import type { PageRange } from '../lib/page-layout.ts';
import { SOURCE_SHOWN_MS, useReaderFocus } from './reader-focus.ts';
import { msg } from '@lingui/core/macro';
import { i18n } from '../i18n/i18n.ts';
import {
  type AllPageHits,
  allPageHits,
  artifactDetailQueryOptions,
  artifactsQueryOptions,
  quizRunQueryOptions,
  topicsQueryOptions,
  guidedReadingsQueryOptions,
  mistakesQueryOptions,
  pdfFileQueryOptions,
  projectsQueryOptions,
  JUST_NOW_MS,
  providerModelsQueryOptions,
  providersQueryOptions,
  providerSetupQueryOptions,
  officeQueryOptions,
  resourceCropsQueryOptions,
  resourceManifestQueryOptions,
  pageLabelsQueryOptions,
  passageSpotsQueryOptions,
  readingTextQueryOptions,
  pdfSearchQueryOptions,
  recentItemsQueryOptions,
  searchQueryOptions,
  resourcesQueryOptions,
  settingsQueryOptions,
  skillsQueryOptions,
  threadDetailQueryOptions,
  threadsQueryOptions,
  noteBeforeTextQueryOptions,
  notePageAdditionsQueryOptions,
  notesBeforeQueryOptions,
  notePageDetailQueryOptions,
  type NoteOpening,
  notePageOpeningQueryOptions,
  notePagesQueryOptions,
} from './query-options.ts';
import {
  decrementInFlightArtifactUpdate,
  incrementInFlightArtifactUpdate,
  forgetPicked,
  newChatKey,
  pickedInNewChat,
  type RpcClientLike,
  useWorkbenchStore,
  type WhichChat,
  workbenchStore,
} from './workbench-store.ts';

const NO_SPOTS: Spot[] = [];
const NO_LABELS: readonly string[] = [];
const NO_RECENT: RecentItem[] = [];

export function getReadyRpcClient(): RpcClientLike {
  const client = workbenchStore.getState().rpcClient;
  if (!client) {
    throw new Error(i18n._(msg`Workbench client is still initializing`));
  }
  return client;
}

export function useRpcReady(): boolean {
  return useWorkbenchStore((s) => s.rpcClient !== null && s.connection.status === 'connected');
}

export function useProjectsData() {
  const ready = useRpcReady();
  const query = useQuery(projectsQueryOptions(ready));
  return {
    projects: query.data ?? [],
    isReady: query.isSuccess,
    query,
  };
}

/** Asks again for what the projects screen shows: reading and imports change it from elsewhere. */
export function useRefreshProjects() {
  const queryClient = useQueryClient();
  useEffect(() => {
    for (const queryKey of [queryKeys.projects, queryKeys.freeDays]) {
      void queryClient.invalidateQueries({
        queryKey,
        predicate: ({ state }) => Date.now() - state.dataUpdatedAt > JUST_NOW_MS,
      });
    }
  }, [queryClient]);
}

export function useResourcesData(projectId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(resourcesQueryOptions(projectId, ready));
  return {
    resources: query.data ?? [],
    isReady: Boolean(projectId && query.isSuccess),
    query,
  };
}

/** Loads the printed page numbers of the project's PDFs, for `usePageNames`. Mounted once. */
export function usePageLabelsSync(projectId: string | undefined) {
  const ready = useRpcReady();
  const { resources } = useResourcesData(projectId);
  const results = useQueries({ queries: resources.map((r) => pageLabelsQueryOptions(r, ready)) });
  // A string, not the results: they are a new array on every render.
  const loaded = results.map((r) => r.dataUpdatedAt).join();
  // Before the first picture, or a page would be “p. 12” for a moment and then “p. xii”.
  useLayoutEffect(() => {
    usePageLabels.getState().set(
      resources.flatMap((r, i) => {
        const labels = results[i]?.data;
        return labels?.length ? [[r.id, labels] as const] : [];
      }),
      resources.map((r) => r.id),
      resources.flatMap((r) =>
        hasOwnText(r.kind) && r.pageCount ? [[r.id, r.pageCount] as const] : [],
      ),
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [resources, loaded]);
}

/** The printed page numbers of a PDF in any project, open or not; null when it can't be found. */
export function usePdfPageLabels(projectId: string, resourceId: string): readonly string[] | null {
  const ready = useRpcReady();
  const { resources } = useResourcesData(projectId);
  const [labels] = useQueries({
    queries: resources
      .filter((r) => r.id === resourceId)
      .map((r) => pageLabelsQueryOptions(r, ready)),
  });
  return labels ? (labels.data ?? NO_LABELS) : null;
}

export function useThreadsData(projectId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(threadsQueryOptions(projectId, ready));
  return {
    threads: query.data ?? [],
    isReady: Boolean(projectId && query.isSuccess),
    query,
  };
}

export function useThreadDetailData(threadId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(threadDetailQueryOptions(threadId, ready));
  const messages: ThreadMessage[] = query.data?.messages ?? [];
  const captures: Crop[] = query.data?.captures ?? [];
  const queuedCaptureIds: string[] = query.data?.queuedCaptureIds ?? [];

  return {
    threadDetail: query.data ?? null,
    messages,
    captures,
    queuedCaptureIds,
    query,
  };
}

/**
 * Passages and areas that go out with the next message of a chat: the server sends every one it has
 * queued. The tutor's own crops are linked to the chat but never queued.
 */
export function useUnsentCaptures(threadId: string | undefined): Crop[] {
  const { threadDetail } = useThreadDetailData(threadId);
  const queuedHere = useWorkbenchStore((s) =>
    threadId ? s.pendingCaptureIdsByThread[threadId] : undefined,
  );
  return useMemo(() => {
    if (!threadDetail) return NO_CROPS;
    const queued = new Set([...threadDetail.queuedCaptureIds, ...(queuedHere ?? [])]);
    return threadDetail.captures.filter(({ id }) => queued.has(id));
  }, [threadDetail, queuedHere]);
}

const NO_CROPS: Crop[] = [];

/** Passages that a chat has not sent yet, by id. */
export interface WaitingPassages {
  all: ReadonlySet<string>;
  /** What the learner is writing about, without what is in a message that waits for its turn. */
  inBox: ReadonlySet<string>;
}

export function useWaitingPassages(threadId: string | undefined): WaitingPassages {
  const { threadDetail } = useThreadDetailData(threadId);
  const addedHere = useWorkbenchStore((s) =>
    threadId ? s.pendingCaptureIdsByThread[threadId] : undefined,
  );
  const messages = useWorkbenchStore((s) => (threadId ? s.queuedMessages[threadId] : undefined));
  // What a message on its way has is in the box no more, unless they write about it again.
  const isSending = useWorkbenchStore((s) => Boolean(threadId && s.sendingChats[threadId]));
  const inText = useWorkbenchStore(
    useShallow((s) =>
      threadId && (isSending || messages?.length)
        ? [...attachmentKeysIn(s.composerTexts[threadId] ?? '')]
        : [],
    ),
  );
  return useMemo(() => {
    const inQueue = new Set(messages?.flatMap(({ content }) => [...attachmentKeysIn(content)]));
    const all = new Set([...(threadDetail?.queuedCaptureIds ?? []), ...(addedHere ?? [])]);
    const isInBox = (id: string) => {
      const key = attachmentKey({ kind: 'capture', id });
      return inText.includes(key) || (!isSending && !inQueue.has(key));
    };
    return { all, inBox: new Set([...all].filter(isInBox)) };
  }, [threadDetail, addedHere, messages, isSending, inText]);
}

export function useResourceCropsData(
  projectId: string | undefined,
  resourceId: string | undefined,
) {
  const ready = useRpcReady();
  const query = useQuery(resourceCropsQueryOptions(projectId, resourceId, ready));
  return { crops: query.data ?? NO_CROPS, isReady: query.isSuccess, query };
}

/**
 * A list with Fairuz's default names ("Whiteboard 2", "Notes") in the interface language. The cache
 * keeps the stored names; a rename left unchanged compares equal to the shown one, so it is not
 * saved.
 */
export function useWithDisplayTitles<T extends { title: string }>(
  items: T[] | undefined,
  displayTitle: (item: T) => string,
): T[] {
  const { i18n: activeI18n } = useLingui();
  const { locale } = activeI18n;
  const pages = usePageNames();
  return useMemo(
    () =>
      (items ?? []).map((item) => {
        const title = displayTitle(item);
        return title === item.title ? item : { ...item, title };
      }),
    // `displayTitle` reads the active language and printed page numbers; a change of either has to
    // rebuild the list.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [items, displayTitle, locale, pages],
  );
}

// --- Rich project note pages ---

export function useNotePagesData(projectId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(notePagesQueryOptions(projectId, ready));
  const notePages = useWithDisplayTitles(query.data, noteDisplayTitle);
  return { notePages, isReady: Boolean(projectId && query.isSuccess), query };
}

export function useNotePageDetailData(notePageId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(notePageDetailQueryOptions(notePageId, ready));
  return { detail: query.data ?? null, query };
}

/** What an editor of it starts with. */
export function useNotePageOpening(note: NoteOpening) {
  const ready = useRpcReady();
  const query = useQuery(notePageOpeningQueryOptions(note, ready));
  return { detail: query.data ?? null, query };
}

const NO_ADDITIONS: NoteAddition[] = [];

export function useNotePageAdditionsData(notePageId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(notePageAdditionsQueryOptions(notePageId, ready));
  return { additions: query.data ?? NO_ADDITIONS, query };
}

const NONE_BEFORE: NoteBefore[] = [];

/** The versions of a note from before the tutor changed it, the newest first. */
export function useNotesBefore(notePageId: string | undefined): NoteBefore[] {
  const ready = useRpcReady();
  return useQuery(notesBeforeQueryOptions(notePageId, ready)).data ?? NONE_BEFORE;
}

export function useNoteBeforeText(notePageId: string, id: string) {
  const ready = useRpcReady();
  const query = useQuery(noteBeforeTextQueryOptions(notePageId, id, ready));
  return { text: query.data ?? null, query };
}

/** The blocks of a note from before a change, for Undo. */
export function useLoadNoteBefore() {
  const queryClient = useQueryClient();
  return useCallback(
    async (notePageId: string, id: string): Promise<unknown[] | null> => {
      const { content } = await queryClient.query(noteBeforeTextQueryOptions(notePageId, id, true));
      return (JSON.parse(content) as { content?: unknown[] }).content ?? null;
    },
    [queryClient],
  );
}

function upsertNotePageInCache(queryClient: QueryClient, notePage: NotePage): void {
  queryClient.setQueryData<NotePage[]>(queryKeys.notePages(notePage.projectId), (prev) =>
    prev?.some((n) => n.id === notePage.id)
      ? prev.map((n) => (n.id === notePage.id ? notePage : n))
      : [...(prev ?? []), notePage],
  );
}

export function useCreateNotePageMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      projectId: string;
      title?: string;
      content?: string;
      markdown?: string;
    }) => {
      const view = resolveActiveView(input.projectId);
      const created = await getReadyRpcClient().createNotePage({ ...input, view });
      upsertNotePageInCache(queryClient, created);
      return created;
    },
  });
}

export function useUpdateNotePageMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (input: {
      notePageId: string;
      title?: string;
      content?: string;
      markdown?: string;
    }) => {
      const updated = await getReadyRpcClient().updateNotePage(input);
      noteTextSaved(input.notePageId, input);
      upsertNotePageInCache(queryClient, updated);
      queryClient.setQueryData<NotePageDetailResult | undefined>(
        queryKeys.notePageDetail(input.notePageId),
        (prev) =>
          prev
            ? {
                ...prev,
                notePage: updated,
                ...(input.content !== undefined ? { content: input.content } : {}),
                ...(input.markdown !== undefined ? { markdown: input.markdown } : {}),
              }
            : input.content !== undefined && input.markdown !== undefined
              ? { notePage: updated, content: input.content, markdown: input.markdown }
              : undefined,
      );
      return updated;
    },
  });
}

export function useApplyNoteAdditionsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (input: ApplyNoteAdditionsInput) => {
      const result = await getReadyRpcClient().applyNoteAdditions(input);
      noteTextSaved(input.notePageId, input);
      upsertNotePageInCache(queryClient, result.notePage);
      const resolved = new Set(result.additions.map((a) => a.id));
      queryClient.setQueryData<NoteAddition[]>(
        queryKeys.notePageAdditions(input.notePageId),
        (prev) => [
          ...(prev ?? []).filter((a) => !resolved.has(a.id)),
          // These can be undone.
          ...result.additions.filter((a) => a.swap !== null),
        ],
      );
      if (result.additions.some((a) => a.swap !== null)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.notesBefore(input.notePageId) });
      }
      return result;
    },
  });
}

export function useSettleNoteChangesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SettleNoteChangesInput) => {
      const settled = new Set(input.ids);
      queryClient.setQueryData<NoteAddition[]>(
        queryKeys.notePageAdditions(input.notePageId),
        (prev) =>
          input.to === 'kept'
            ? prev?.filter((a) => !settled.has(a.id))
            : prev?.map((a) =>
                settled.has(a.id)
                  ? { ...a, status: input.to === 'undone' ? 'undone' : 'applied' }
                  : a,
              ),
      );
      await getReadyRpcClient().settleNoteChanges(input);
    },
  });
}

/** Puts blocks at the end of a note: in its editor, which saves them, or in what is saved of it. */
async function appendToNote(
  queryClient: QueryClient,
  note: NotePage,
  nodes: JSONContent[],
  notice?: string,
): Promise<{ insertedLive: true } | { insertedLive: false; notePage: NotePage }> {
  const notePageId = note.id;
  if (tryInsertIntoLiveNoteEditor(notePageId, nodes, notice)) return { insertedLive: true };
  const rpc = getReadyRpcClient();
  const { appendNodesToSavedNote } = await import('../components/notes/append-to-saved-note.ts');
  return changeSavedNote(notePageId, async () => {
    // It can have opened meanwhile, and would save over this.
    if (tryInsertIntoLiveNoteEditor(notePageId, nodes, notice)) return { insertedLive: true };
    // Text its closed editor could not save must neither get lost nor overwrite this later.
    await saveNoteText(note);
    const detail = await rpc.getNotePage(notePageId);
    const { content, markdown } = appendNodesToSavedNote(detail, nodes);
    const notePage = await rpc.updateNotePage({ notePageId, content, markdown });
    upsertNotePageInCache(queryClient, notePage);
    queryClient.setQueryData<NotePageDetailResult>(queryKeys.notePageDetail(notePageId), {
      notePage,
      content,
      markdown,
    });
    return { notePage, insertedLive: false };
  });
}

export function useAppendNodesToNotePageMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (input: {
      notePage: NotePage;
      nodes: JSONContent[];
      notice?: string;
    }): Promise<{ notePage: NotePage; insertedLive: boolean }> => {
      const { notePage, nodes, notice } = input;
      return { notePage, ...(await appendToNote(queryClient, notePage, nodes, notice)) };
    },
  });
}

/**
 * `isOpenElsewhere`: another editor than where it is deleted has the note, and what is not saved there
 * is not dropped. That editor sees to it.
 */
export function useDeleteNotePageMutation({ isOpenElsewhere = false } = {}) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (notePage: NotePage) => {
      const remove = () => getReadyRpcClient().deleteNotePage(notePage.id);
      if (isOpenElsewhere) await withoutSaving([titleSaveKey(notePage.id)], remove);
      else await withoutNote(notePage, remove);
      queryClient.setQueryData<NotePage[]>(queryKeys.notePages(notePage.projectId), (prev) =>
        (prev ?? []).filter((n) => n.id !== notePage.id),
      );
      queryClient.removeQueries({ queryKey: queryKeys.notePageDetail(notePage.id) });
      queryClient.removeQueries({ queryKey: queryKeys.notePageAdditions(notePage.id) });
      return notePage.id;
    },
  });
}

async function ensureCropNote(
  queryClient: QueryClient,
  input: EnsureNotePageForCropInput,
): Promise<EnsureNotePageForCropResult> {
  const result = await getReadyRpcClient().ensureNotePageForCrop(input);
  upsertNotePageInCache(queryClient, result.notePage);
  if (result.isSaved) noteTextSaved(result.notePage.id, input);
  if (result.created && input.content !== undefined) {
    const { content, markdown = result.notePage.excerpt } = input;
    queryClient.setQueryData<NotePageDetailResult>(queryKeys.notePageDetail(result.notePage.id), {
      notePage: result.notePage,
      content,
      markdown,
    });
  }
  return result;
}

/** Puts blocks at the end of the note of a highlight, or makes it with them. */
async function addToHighlight(
  queryClient: QueryClient,
  cropId: string,
  nodes: JSONContent[],
  notice: string,
): Promise<NotePage> {
  // What they have just begun to write there goes first, or it would go over this later.
  await saveUnsaved(draftSaveKey(cropId));
  const text = appendNodesToStoredNote(null, '', nodes);
  const { notePage, created } = await ensureCropNote(queryClient, { cropId, ...text });
  if (created) return notePage;
  const added = await appendToNote(queryClient, notePage, nodes, notice);
  return added.insertedLive ? notePage : added.notePage;
}

export function useAddToHighlightMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      cropId,
      nodes,
      notice,
    }: {
      cropId: string;
      nodes: JSONContent[];
      notice: string;
    }) => addToHighlight(queryClient, cropId, nodes, notice),
  });
}

export function useEnsureCropNoteMutation(options?: { suppressGlobalError?: boolean }) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: options?.suppressGlobalError ? { suppressGlobalError: true } : undefined,
    mutationFn: (input: EnsureNotePageForCropInput) => ensureCropNote(queryClient, input),
  });
}

/**
 * For the note of a highlight that was deleted elsewhere while `now` was in its editor. The words that
 * were never saved go in a new note. When the highlight has one again by then, they go in that: before
 * what the tutor has just written there, or below what somebody has written in since.
 */
export function useKeepUnsavedWords(cropId: string) {
  const ensureCropNote = useEnsureCropNoteMutation({ suppressGlobalError: true });
  const appendNodes = useAppendNodesToNotePageMutation();
  return async (deletedId: string, now: NoteText): Promise<void> => {
    const { wordsSince } = await import('../components/notes/words-since.ts');
    const nodes = wordsSince(savedText(deletedId), now);
    if (nodes.length === 0) return;
    const text = appendNodesToStoredNote(null, '', nodes);
    const key = draftSaveKey(cropId);
    saveWithoutEditor(key, text, async () => {
      const words = { cropId, ...text, isBegun: true };
      const { notePage, isSaved } = await ensureCropNote.mutateAsync(words);
      if (isSaved) return;
      // This was done already, and the answer got lost.
      const { content } = await getReadyRpcClient().getNotePage(notePage.id);
      if (content === text.content) return;
      // Not waited for: when that note is about to open, it waits for this.
      saveWithoutEditor(`${key}:${notePage.id}`, text, () =>
        appendNodes.mutateAsync({ notePage, nodes }),
      );
    });
  };
}

export function useDetachNotePageMutation(options?: { suppressGlobalError?: boolean }) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: options?.suppressGlobalError ? { suppressGlobalError: true } : undefined,
    mutationFn: async (note: NotePage) => {
      const notePageId = note.id;
      // From then on it is not the note of that highlight: these words would become a new one there.
      await saveNoteText(note);
      const detached = await getReadyRpcClient().detachNotePage(notePageId);
      upsertNotePageInCache(queryClient, detached);
      queryClient.setQueryData<NotePageDetailResult | undefined>(
        queryKeys.notePageDetail(notePageId),
        (prev) => (prev ? { ...prev, notePage: detached } : undefined),
      );
      return detached;
    },
  });
}

/** The text of a file that has its own. `isLost`: it cannot be read any more. */
export function useReadingTextData(resource: Resource | null): {
  text: ReadingText | null;
  isLost: boolean;
} {
  const query = useQuery(readingTextQueryOptions(resource, useRpcReady()));
  return { text: query.data ?? null, isLost: query.data === null || query.isError };
}

export function usePdfFileData(resource: Resource | null) {
  const ready = useRpcReady();
  const query = useQuery(pdfFileQueryOptions(resource, ready));
  const pdfBytes = query.data ?? null;
  const loadingPdf = query.isPending && query.fetchStatus === 'fetching';
  const pdfError = query.error
    ? query.error instanceof Error
      ? query.error.message
      : i18n._(msg`Failed to load this file`)
    : null;

  return { pdfBytes, loadingPdf, pdfError, query };
}

/**
 * What fits a search in a project. While a newer search is on its way the last one stays,
 * so the list does not blink; `isCurrent` tells them apart.
 */
export function useProjectSearch(projectId: string | undefined, query: string) {
  const ready = useRpcReady();
  // One search at a time: letters typed while one runs are looked up together after it.
  const [asked, setAsked] = useState(query);
  const { data, isPlaceholderData, isError, isFetching } = useQuery({
    ...searchQueryOptions(projectId, asked, ready),
    staleTime: 0,
    placeholderData: (previous, previousQuery) =>
      asked && previousQuery?.queryKey[1] === projectId ? previous : undefined,
  });
  if (asked !== query && !isFetching) setAsked(query);
  const isAnswer = asked === query && !isPlaceholderData;
  return { result: data, isCurrent: isAnswer && data !== undefined, isError: isAnswer && isError };
}

/** All the pages that fit, for the PDFs whose pages are asked for. */
export function usePdfPageHits(
  projectId: string | undefined,
  resourceIds: readonly string[],
  query: string,
): AllPageHits {
  const ready = useRpcReady();
  const results = useQueries({
    queries: resourceIds.map((id) => pdfSearchQueryOptions(projectId, id, query, ready)),
  });
  return allPageHits(resourceIds, results);
}

/** What the learner worked on lately in a project. */
export function useRecentItems(projectId: string | undefined): RecentItem[] {
  const ready = useRpcReady();
  const { data } = useQuery({ ...recentItemsQueryOptions(projectId, ready), staleTime: 0 });
  return data ?? NO_RECENT;
}

/** The text being shown in a PDF, and where it is on its page. */
export function useShownPassage(resource: Resource | null, visible: PageRange | null) {
  const ready = useRpcReady();
  const resourceId = resource?.id;
  const shown = useReaderFocus((s) => (resourceId ? s.passages[resourceId] : undefined)) ?? null;
  const pagesShown = useReaderFocus((s) => s.pagesShown);
  useEffect(() => {
    if (resourceId && visible) pagesShown(resourceId, visible);
  }, [resourceId, visible, shown, pagesShown]);
  const { data } = useQuery(passageSpotsQueryOptions(resource, shown, ready));
  const endPassage = useReaderFocus((s) => s.endPassage);
  // From when the learner can see it.
  const text = shown?.text;
  const known = useMemo<Spot[] | null>(() => {
    if (text && 'spot' in text) return [text.spot];
    // Drawn, and not tinted: `useReaderDrawings`.
    if (text && 'drawings' in text) return NO_SPOTS;
    return text && 'bbox' in text ? [{ in: 'page', bbox: text.bbox, boxes: [] }] : null;
  }, [text]);
  const spots = known ?? (shown && data) ?? null;
  const isEnding = Boolean(shown?.isBrief && shown.seen && spots);
  const request = shown?.request;
  useEffect(() => {
    if (!resourceId || !isEnding) return;
    const timer = window.setTimeout(() => endPassage(resourceId), SOURCE_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [resourceId, isEnding, request, endPassage]);
  return { shown, spots: spots ?? NO_SPOTS };
}

/** What has a strip over it in a file, by page. */
export function useCoveredWords(resource: Resource | null) {
  const ready = useRpcReady();
  const covers = useReaderFocus((s) => s.covers);
  const here = Object.values(covers).filter(({ resourceId }) => resourceId === resource?.id);
  return useQueries({
    queries: here.map(({ page, words }) =>
      passageSpotsQueryOptions(resource, { page, text: { words } }, ready),
    ),
    combine: useCallback(
      (results: Array<{ data?: Spot[] }>) =>
        results.flatMap(({ data }, i) => (data ? [{ page: here[i]!.page, spots: data }] : [])),
      // By what is covered: the list itself is another one each time.
      // oxlint-disable-next-line react-hooks/exhaustive-deps
      [covers, resource?.id],
    ),
  });
}

export function useProvidersData(): {
  providers: ProviderDescriptor[];
  isReady: boolean;
  isPending: boolean;
  /** At least once, whatever came of it. */
  hasLooked: boolean;
  /** When this was found out. */
  lookedAt: number;
} {
  const ready = useRpcReady();
  const providersQuery = useQuery(providersQueryOptions(ready));

  const providers = providersQuery.data?.providers ?? [];

  return {
    providers,
    // A later look that failed does not take back what is known.
    isReady: providersQuery.data !== undefined,
    isPending: providersQuery.isPending,
    hasLooked: providersQuery.isFetched,
    lookedAt: providersQuery.dataUpdatedAt,
  };
}

export interface ProviderCatalog {
  providerId: ProviderId;
  models: ProviderModelOption[];
  defaultModelId: string | null;
  supportsCustomModel: boolean;
  isFetching: boolean;
  /** The list could not be loaded, and there is no earlier one to show. */
  failed: boolean;
  retry: () => void;
}

/**
 * Each provider's models, or the list remembered from last time until there is an answer. Asking
 * starts the vendor's CLI, so `isEnabled` says for whom to do it; the one in use is asked at startup.
 */
export function useProviderCatalogs(
  providerIds: readonly ProviderId[],
  isEnabled: (providerId: ProviderId) => boolean,
): ProviderCatalog[] {
  const ready = useRpcReady();
  const [remembered] = useState(readCachedProviderModels);
  const queries = useQueries({
    queries: providerIds.map((id) => providerModelsQueryOptions(id, ready && isEnabled(id))),
  });
  return providerIds.map((providerId, index) => {
    const query = queries[index]!;
    const result = query.data ?? remembered[providerId];
    return {
      providerId,
      models: result?.models ?? [],
      defaultModelId: result?.defaultModelId ?? null,
      supportsCustomModel: result?.supportsCustomModel ?? false,
      isFetching: query.isFetching,
      failed: query.isError && !result,
      retry: () => void query.refetch(),
    };
  });
}

export function useSettingsData(): {
  settings: AppSettings;
  isReady: boolean;
  /**
   * There was an answer, or none could be had and the defaults hold. It stays so while they are
   * asked for again, as anything new on screen that needs them does after a failure.
   */
  isSettled: boolean;
} {
  const ready = useRpcReady();
  const query = useQuery(settingsQueryOptions(ready));
  return {
    settings: query.data ?? DEFAULT_APP_SETTINGS,
    isReady: query.isSuccess,
    isSettled: query.isFetched,
  };
}

const UPDATE_SETTINGS_KEY = ['updateSettings'] as const;

/** Saves settings. A choice shows at once, and goes back to what it was when it can't be saved. */
export function useUpdateSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: UPDATE_SETTINGS_KEY,
    meta: { suppressGlobalError: true },
    mutationFn: (input: UpdateAppSettingsInput): Promise<AppSettings> =>
      Promise.resolve().then(() => getReadyRpcClient().updateSettings(input)),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.settings });
      const before = queryClient.getQueryData<AppSettings>(queryKeys.settings);
      if (before) {
        pickedEarly.start(PICKED, pickedIn(before));
        queryClient.setQueryData(queryKeys.settings, {
          ...before,
          ...settingsToShow(input),
          ...withPickedAi(before, input),
          plugins: { ...before.plugins, ...input.plugins },
        });
      }
      return { before };
    },
    onError: (_err, input, context) => {
      const before = context?.before;
      if (!before) return;
      const undo = Object.fromEntries(
        Object.keys(settingsToShow(input)).map((key) => [key, before[key as keyof AppSettings]]),
      );
      const switches = Object.fromEntries(
        Object.keys(input.plugins ?? {}).map((id) => [id, isPluginOn(before.plugins, id)]),
      );
      queryClient.setQueryData<AppSettings>(queryKeys.settings, (now) =>
        now ? { ...now, ...undo, plugins: { ...now.plugins, ...switches } } : now,
      );
    },
    onSuccess: (updated, input) => {
      const { plugins, preferredProviderId, preferredModels, preferredEfforts } = input;
      // New chats start with that now, also one where something else was picked before.
      if (preferredProviderId !== undefined || preferredModels || preferredEfforts) {
        workbenchStore.setState({ composerAis: {} });
      }
      // The server leaves out what belongs to a plugin that is off.
      if (plugins) {
        void queryClient.invalidateQueries({ queryKey: ['search'] });
        void queryClient.invalidateQueries({ queryKey: ['recentItems'] });
        askForWorkPlaces(queryClient);
      }
      // With another change on its way, this answer would briefly undo it on screen.
      if (queryClient.isMutating({ mutationKey: UPDATE_SETTINGS_KEY }) === 1) {
        queryClient.setQueryData<AppSettings>(queryKeys.settings, updated);
      }
      pickedEarly.keep(PICKED, pickedIn(updated));
    },
    onSettled: (_saved, error) => {
      const end = pickedEarly.end(PICKED, error === null);
      if (!end?.hasFailed) return;
      queryClient.setQueryData<AppSettings>(
        queryKeys.settings,
        (now) => now && { ...now, ...end.saved },
      );
      // Of the others, what was there before can be a change that failed as well.
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings });
    },
  });
}

type PickedAi = Pick<AppSettings, 'preferredModels' | 'preferredEfforts'>;
const pickedIn = ({ preferredModels, preferredEfforts }: AppSettings): PickedAi => ({
  preferredModels,
  preferredEfforts,
});
/** The models and efforts, which are shown before they are saved. There is one set of them. */
const pickedEarly = new ShownEarly<PickedAi>();
const PICKED = 'picked';

/** The models and efforts with what was picked, merged as the server does it. */
function withPickedAi(
  now: AppSettings,
  { preferredModels = {}, preferredEfforts = {} }: UpdateAppSettingsInput,
): PickedAi {
  const models = { ...now.preferredModels };
  const efforts = { ...now.preferredEfforts };
  for (const id of Object.keys({ ...preferredModels, ...preferredEfforts }) as ProviderId[]) {
    const model = preferredModels[id];
    if (model) models[id] = model;
    else if (model === null) delete models[id];
    // An effort belongs to the model it was picked with.
    const effort = preferredEfforts[id];
    if (effort) efforts[id] = effort;
    else delete efforts[id];
  }
  return { preferredModels: models, preferredEfforts: efforts };
}

/** The changes that are shown as they are before the server answers. */
function settingsToShow({
  preferredModels: _models,
  preferredEfforts: _efforts,
  plugins: _plugins,
  ...simple
}: UpdateAppSettingsInput): Partial<AppSettings> {
  return simple;
}

export function useEffectiveProvider(): {
  effectiveProviderId: ProviderId | null;
  activeProvider: ProviderDescriptor | null;
  settings: AppSettings;
  providers: ProviderDescriptor[];
  /** Known only once the providers have been checked, which can take seconds. */
  needsProviderSetup: boolean;
  /** Still finding out which there are. */
  isChecking: boolean;
} {
  const { providers, hasLooked, isPending } = useProvidersData();
  const connected = useRpcReady();
  const { settings } = useSettingsData();
  const effectiveProviderId = resolveEffectiveProviderId({
    providers,
    settings,
  });
  const activeProvider = effectiveProviderId
    ? (providers.find((p) => p.id === effectiveProviderId) ?? null)
    : null;
  return {
    effectiveProviderId,
    activeProvider,
    settings,
    providers,
    needsProviderSetup: connected && hasLooked && !effectiveProviderId,
    isChecking: isPending,
  };
}

export function useCropImageUrlBuilder() {
  const bootstrap = useWorkbenchStore((s) =>
    s.connection.status === 'connected' ? s.connection.bootstrap : null,
  );
  return useCallback(
    (crop: Crop, messageId?: string): string | null => {
      if (!crop.imagePath || !bootstrap) return null;
      return buildCropImageUrl(bootstrap, crop, messageId);
    },
    [bootstrap],
  );
}

export function useProviderSetupStates(): ProviderSetupState[] {
  const ready = useRpcReady();
  return useQuery(providerSetupQueryOptions(ready)).data ?? EMPTY_SETUP_STATES;
}

const EMPTY_SETUP_STATES: ProviderSetupState[] = [];

type ProviderSetupAction =
  | { kind: 'install'; providerId: SetupProviderId }
  | { kind: 'signIn'; providerId: SetupProviderId }
  | { kind: 'signOut'; providerId: SetupProviderId }
  | { kind: 'uninstall'; providerId: SetupProviderId }
  | { kind: 'submitCode'; providerId: SetupProviderId; code: string }
  | { kind: 'cancel'; providerId: SetupProviderId };

/** Installs or uninstalls, signs in or out, or stops that; progress arrives as server events. */
export function useProviderSetupMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (action: ProviderSetupAction): Promise<ProviderSetupState> => {
      const client = getReadyRpcClient();
      const state =
        action.kind === 'install'
          ? await client.installProvider(action.providerId)
          : action.kind === 'signIn'
            ? await client.signInProvider(action.providerId)
            : action.kind === 'signOut'
              ? await client.signOutProvider(action.providerId)
              : action.kind === 'uninstall'
                ? await client.uninstallProvider(action.providerId)
                : action.kind === 'submitCode'
                  ? await client.submitProviderSignInCode(action.providerId, action.code)
                  : await client.cancelProviderSetup(action.providerId);
      queryClient.setQueryData<ProviderSetupState[]>(queryKeys.providerSetup, (prev) => {
        const current = prev?.find((s) => s.providerId === state.providerId);
        // A server event may already have moved this provider on.
        if (current && current.updatedAt > state.updatedAt) return prev;
        return [...(prev ?? []).filter((s) => s.providerId !== state.providerId), state];
      });
      return state;
    },
  });
}

/**
 * LibreOffice, and how far setting it up is. Finding out can start the learner's own to ask
 * its version, so it is looked for only when `wanted`.
 */
export function useOfficeState(wanted: boolean) {
  const ready = useRpcReady();
  return useQuery(officeQueryOptions(ready && wanted));
}

/** Sets LibreOffice up, stops that, or takes it away; progress arrives as server events. */
export function useOfficeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (action: 'setUp' | 'stop' | 'remove'): Promise<void> => {
      const client = getReadyRpcClient();
      const state = await {
        setUp: () => client.setUpOffice(),
        stop: () => client.stopOfficeSetup(),
        remove: () => client.removeOffice(),
      }[action]();
      queryClient.setQueryData<OfficeState>(queryKeys.office, state);
    },
  });
}

/** Looks for the CLIs again, reading the learner's PATH afresh. */
export async function recheckProviders(queryClient: QueryClient): Promise<void> {
  // A routine refresh already on its way would be joined, and it does not look again.
  await queryClient.cancelQueries({ queryKey: queryKeys.providers });
  try {
    await queryClient.query({
      queryKey: queryKeys.providers,
      queryFn: () => getReadyRpcClient().listProviders(true),
      staleTime: 0,
    });
  } catch {
    // The query cache reports it, as for any other failed query.
  }
}

/** The learner's own "look again", which also picks up a CLI they just added to their PATH. */
export function useRefreshProviders() {
  const queryClient = useQueryClient();
  return useCallback(() => recheckProviders(queryClient), [queryClient]);
}

export function useCreateProjectMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (input: CreateProjectInput): Promise<Project> => {
      const created = await getReadyRpcClient().createProject(input);
      queryClient.setQueryData<Project[]>(queryKeys.projects, (prev) => [
        created,
        ...(prev ?? []).filter((p) => p.id !== created.id),
      ]);
      return created;
    },
  });
}

/** Every window, this one too, learns of a change or a deletion from the server's event. */
export function useUpdateProjectMutation() {
  return useMutation({
    mutationFn: ({
      projectId,
      ...changes
    }: {
      projectId: string;
      name?: string;
      purpose?: string;
      tutorNote?: string;
    }) => getReadyRpcClient().updateProject(projectId, changes),
  });
}

/** Saves the setup the tutor proposed, with the learner's changes. */
export function useAcceptSetupMutation() {
  return useMutation({
    mutationFn: (setup: AcceptedSetup) => getReadyRpcClient().acceptProjectSetup(setup),
  });
}

/** What deleting a project takes along, counted when it is asked for. */
export function useProjectContents(projectId: string) {
  return useQuery({
    queryKey: queryKeys.projectContents(projectId),
    queryFn: () => getReadyRpcClient().getProjectContents(projectId),
    gcTime: 0,
    meta: { suppressGlobalError: true },
  });
}

export function useDeleteProjectMutation() {
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: (projectId: string) => getReadyRpcClient().deleteProject(projectId),
  });
}

export function useRenameResourceMutation() {
  return useMutation({
    mutationFn: ({ resourceId, title }: { resourceId: string; title: string }) =>
      getReadyRpcClient().renameResource(resourceId, title),
  });
}

/** What the learner leaves about a file, which stays as they wrote it. */
export function useSetAboutFileMutation() {
  return useMutation({
    mutationFn: ({ resourceId, about }: { resourceId: string; about: string }) =>
      getReadyRpcClient().setAboutFile(resourceId, about),
  });
}

/** What removing a file takes along, counted when it is asked for. */
export function useResourceContents(resourceId: string) {
  return useQuery({
    queryKey: queryKeys.resourceContents(resourceId),
    queryFn: () => getReadyRpcClient().getResourceContents(resourceId),
    gcTime: 0,
    meta: { suppressGlobalError: true },
  });
}

export function useDeleteResourceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: (resourceId: string) => getReadyRpcClient().deleteResource(resourceId),
    onSuccess: () => askForWorkPlaces(queryClient),
  });
}

export function useMarkProjectOpenedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (projectId: string): Promise<Project | null> => {
      const updated = await getReadyRpcClient().markProjectOpened(projectId);
      if (updated) {
        queryClient.setQueryData<Project[]>(queryKeys.projects, (prev) => {
          const rest = (prev ?? []).filter((p) => p.id !== updated.id);
          return [updated, ...rest];
        });
      }
      return updated;
    },
  });
}

/** Those of a whole project, for its pages and the sidebar: read again after one of a file changed. */
const readAllCropsAgain = (queryClient: QueryClient, projectId: string) =>
  void queryClient.invalidateQueries({ queryKey: queryKeys.crops(projectId, undefined) });

/** A list that is not loaded stays so: one made up of this alone would pass for all of them. */
function putInCropList(queryClient: QueryClient, crop: Crop): void {
  readAllCropsAgain(queryClient, crop.projectId);
  queryClient.setQueryData<Crop[]>(queryKeys.crops(crop.projectId, crop.resourceId), (prev) =>
    prev?.some((c) => c.id === crop.id)
      ? prev.map((c) => (c.id === crop.id ? crop : c))
      : prev && [...prev, crop],
  );
}

export function useCreateCropMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      projectId,
      resource,
      activeThreadId,
      submission,
    }: {
      projectId: string;
      resource: Resource;
      activeThreadId: string | undefined;
      submission: CaptureSubmission;
    }): Promise<{ crop: Crop; threadId: string | null }> => {
      // What is added to a new chat begins it.
      const isIntoNew = submission.mode === 'add_to_current' && !activeThreadId;
      const isNewThread = submission.mode === 'new_thread' || isIntoNew;
      const picked = isNewThread ? pickedInNewChat(projectId) : undefined;
      // `highlight` saves a plain highlight: no thread is created or joined, and the returned
      // crop can then carry a note (`useEnsureCropNoteMutation`).
      const result = await getReadyRpcClient().createCrop({
        projectId,
        resourceId: resource.id,
        pageNum: submission.pageNum,
        spot: submission.spot,
        dpi: 216,
        captureKind: submission.captureKind,
        extractedText: submission.extractedText,
        attachPng: submission.attachPng,
        createNewThread: isNewThread,
        ai: picked,
        threadId: submission.mode === 'add_to_current' ? activeThreadId : undefined,
      });

      putInCropList(queryClient, result.crop);

      if (isIntoNew && result.thread) takeUnsentAlong(projectId, result.thread.id);
      if (picked) forgetPicked(projectId);
      if (result.thread) {
        const nextThread = result.thread;
        queryClient.setQueryData<Thread[]>(queryKeys.threads(projectId), (prev) =>
          prev?.some((t) => t.id === nextThread.id)
            ? prev.map((t) => (t.id === nextThread.id ? nextThread : t))
            : prev && [nextThread, ...prev],
        );
        // Queue ONLY newly added capture IDs for the next turn (never re-upload old captures).
        workbenchStore.getState().queuePendingCapture(nextThread.id, result.crop.id);
        await queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(nextThread.id) });
        return { crop: result.crop, threadId: nextThread.id };
      }
      return { crop: result.crop, threadId: null };
    },
  });
}

/** What was written in the new chat that is open is in the chat that begins there. */
const takeUnsentAlong = (projectId: string, threadId: string) =>
  workbenchStore.getState().moveUnsent(newChatKey(projectId), threadId);

/**
 * Attaches an existing highlight to a chat, as at capture time: to the one that is open, or to a new
 * one that is titled from the passage. `attachPng`: its text alone would lose something.
 */
export function useDiscussCropMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      crop,
      resourceTitle,
      activeThreadId,
      which,
      attachPng,
    }: {
      crop: Crop;
      resourceTitle: string;
      /** The chat that is open. None while that is a new one. */
      activeThreadId: string | undefined;
      which: WhichChat;
      attachPng: boolean;
    }): Promise<{ crop: Crop; threadId: string }> => {
      const client = getReadyRpcClient();
      const threadId = which === 'open' ? activeThreadId : undefined;
      const title =
        threadTitleFromText(crop.extractedText) || `${resourceTitle}, p. ${crop.pageNum}`;
      const picked = threadId ? undefined : pickedInNewChat(crop.projectId);
      const thread = threadId
        ? null
        : await client.createThread({
            projectId: crop.projectId,
            scope: 'anchor',
            title,
            resourceId: crop.resourceId,
            pageNum: crop.pageNum,
            pinned: false,
            ai: picked,
          });
      if (thread && which === 'open') takeUnsentAlong(crop.projectId, thread.id);
      if (picked) forgetPicked(crop.projectId);
      const result = await client.attachCropToThread(crop.id, threadId ?? thread?.id ?? '', {
        attachPng,
      });
      putInCropList(queryClient, result.crop);
      const nextThread = result.thread ?? thread;
      if (!nextThread) throw new Error('The chat was not returned');
      addThread(queryClient, nextThread);
      workbenchStore.getState().queuePendingCapture(nextThread.id, result.crop.id);
      await queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(nextThread.id) });
      return { crop: result.crop, threadId: nextThread.id };
    },
  });
}

/** Sends a passage waiting in a chat with or without a picture of itself. */
export function useSetCapturePictureMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      crop,
      threadId,
      picture,
    }: {
      crop: Crop;
      threadId: string;
      picture: boolean;
    }) => {
      const updated = await getReadyRpcClient().setCropPicture(crop.id, threadId, picture);
      queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(threadId), (prev) =>
        prev
          ? { ...prev, captures: prev.captures.map((c) => (c.id === updated.id ? updated : c)) }
          : prev,
      );
      return updated;
    },
  });
}

/**
 * One after the other: undo can put a passage back while it is still being taken out. By the time
 * its turn comes the text can have changed again, or be sent.
 */
const IN_AND_OUT = { id: 'captures-in-and-out' };

/** Attachments (by `attachmentKey`) in messages on their way to the server. */
export const outgoingAttachments = new Set<string>();

/** Whether a passage is in the message box of a chat, or in a message waiting for its turn. */
function isWritten(threadId: string, cropId: string): boolean {
  const { composerTexts, queuedMessages } = workbenchStore.getState();
  const queued = (queuedMessages[threadId] ?? []).filter(({ isGoing }) => !isGoing);
  const key = attachmentKey({ kind: 'capture', id: cropId });
  return [composerTexts[threadId] ?? '', ...queued.map(({ content }) => content)].some((text) =>
    attachmentKeysIn(text).has(key),
  );
}

function isOnItsWay(threadId: string, cropId: string): boolean {
  const key = attachmentKey({ kind: 'capture', id: cropId });
  const queued = workbenchStore.getState().queuedMessages[threadId] ?? [];
  return (
    outgoingAttachments.has(key) ||
    queued.some(({ isGoing, content }) => isGoing && attachmentKeysIn(content).has(key))
  );
}

/**
 * Puts a passage in the message box that is in a message waiting for its turn. The chat lets go of it
 * once that one is sent, and then it is put back like one that was taken out, for what they write now.
 */
export function writeAgainAbout(threadId: string, crop: Crop, label: string): void {
  const { takenOutCaptures, setTakenOutCaptures, putInBox } = workbenchStore.getState();
  const others = (takenOutCaptures[threadId] ?? []).filter(({ id }) => id !== crop.id);
  setTakenOutCaptures(threadId, [...others, crop]);
  putInBox(threadId, { kind: 'item', ref: { kind: 'capture', id: crop.id }, label });
}

/** Whether it goes out with the next message of a chat. */
function isWaitingIn(queryClient: QueryClient, threadId: string, cropId: string): boolean {
  const queuedHere = workbenchStore.getState().pendingCaptureIdsByThread[threadId];
  const detail = queryClient.getQueryData<ThreadDetailResult>(queryKeys.threadDetail(threadId));
  return Boolean(queuedHere?.includes(cropId) || detail?.queuedCaptureIds.includes(cropId));
}

/**
 * Takes a capture off a chat before it is sent, once it was taken out of the message. A passage that
 * was only asked about leaves the page too; a highlight stays.
 */
export function useDetachCaptureMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: IN_AND_OUT,
    mutationFn: async ({ crop, threadId }: { crop: Crop; threadId: string }) => {
      if (isWritten(threadId, crop.id) || isOnItsWay(threadId, crop.id)) return;
      if (!isWaitingIn(queryClient, threadId, crop.id)) return;
      const result = await getReadyRpcClient().detachCropFromThread(crop.id, threadId);
      const store = workbenchStore.getState();
      const others = (store.takenOutCaptures[threadId] ?? []).filter((c) => c.id !== crop.id);
      store.setTakenOutCaptures(threadId, [...others, crop]);
      store.unqueuePendingCapture(threadId, crop.id);
      queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(threadId), (prev) =>
        prev
          ? {
              ...prev,
              thread: result.thread ?? prev.thread,
              // One that was sent before stays with its message.
              captures: prev.captures.filter(
                (c) => c.id !== crop.id || prev.messages.some((m) => m.captureIds.includes(c.id)),
              ),
              queuedCaptureIds: prev.queuedCaptureIds.filter((id) => id !== crop.id),
            }
          : prev,
      );
      if (result.crop) putInCropList(queryClient, result.crop);
      else {
        const queryKey = queryKeys.crops(crop.projectId, crop.resourceId);
        queryClient.setQueryData<Crop[]>(queryKey, (prev) => prev?.filter((c) => c.id !== crop.id));
        readAllCropsAgain(queryClient, crop.projectId);
      }
      if (result.thread) {
        const updated = result.thread;
        queryClient.setQueryData<Thread[]>(queryKeys.threads(crop.projectId), (prev) =>
          prev?.map((t) => (t.id === updated.id ? updated : t)),
        );
      }
      // One being fetched meanwhile may still have it.
      void queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(threadId) });
    },
  });
}

/** Puts a passage that was taken out of a chat's message back in it, as it was there. */
export function usePutCaptureBackMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    scope: IN_AND_OUT,
    // Its highlight or its file can be gone by now. Then it only leaves the text again.
    meta: { suppressGlobalError: true },
    mutationFn: async ({ crop, threadId }: { crop: Crop; threadId: string }) => {
      if (!isWritten(threadId, crop.id) || isWaitingIn(queryClient, threadId, crop.id)) return;
      const result = await getReadyRpcClient().attachCropToThread(crop.id, threadId, {
        picture: crop.imagePath !== null,
      });
      putInCropList(queryClient, result.crop);
      if (result.thread) {
        const updated = result.thread;
        queryClient.setQueryData<Thread[]>(queryKeys.threads(crop.projectId), (prev) =>
          prev?.map((t) => (t.id === updated.id ? updated : t)),
        );
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(threadId) });
    },
    onError: (_error, { crop, threadId }) => {
      const { takenOutCaptures, setTakenOutCaptures } = workbenchStore.getState();
      const others = (takenOutCaptures[threadId] ?? []).filter((c) => c.id !== crop.id);
      setTakenOutCaptures(threadId, others);
    },
  });
}

/**
 * Takes marks of the tutor in one file off, puts them back, or makes them highlights.
 * Resolves with those the file still has.
 */
export function useChangeMarksMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      projectId,
      resourceId,
      cropIds,
      to,
    }: {
      projectId: string;
      resourceId: string;
      cropIds: readonly string[];
      to: 'removed' | 'mark' | 'highlight';
    }): Promise<Crop[]> => {
      const left = await getReadyRpcClient().changeMarks(cropIds, to);
      const ids = new Set(cropIds);
      queryClient.setQueryData<Crop[]>(queryKeys.crops(projectId, resourceId), (prev) =>
        prev ? [...prev.filter(({ id }) => !ids.has(id)), ...left] : prev,
      );
      readAllCropsAgain(queryClient, projectId);
      return left;
    },
  });
}

/**
 * Removes a highlight. By default its attached note page cascades; pass `keepNote: true` to detach
 * the note so it survives as a standalone page. Resolves with what is left when a chat is about it:
 * a passage that was only asked about.
 */
export function useDeleteCropMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { crop: Crop; keepNote?: boolean }): Promise<Crop | null> => {
      const { crop, keepNote } = input;
      const note = queryClient
        .getQueryData<NotePage[]>(queryKeys.notePages(crop.projectId))
        ?.find(({ anchor }) => anchor?.cropId === crop.id);
      if (note && keepNote) await saveNoteText(note);
      const remove = () => getReadyRpcClient().deleteCrop(crop.id, keepNote);
      const result = await (note && !keepNote
        ? withoutNote(note, remove)
        : withoutSaving([draftSaveKey(crop.id)], remove));
      const { left } = result;
      queryClient.setQueryData<Crop[]>(queryKeys.crops(crop.projectId, crop.resourceId), (prev) =>
        prev?.flatMap((c) => (c.id === crop.id ? (left ?? []) : c)),
      );
      readAllCropsAgain(queryClient, crop.projectId);
      if (result.deletedNotePageId) {
        queryClient.setQueryData<NotePage[]>(queryKeys.notePages(crop.projectId), (prev) =>
          prev ? prev.filter((n) => n.id !== result.deletedNotePageId) : prev,
        );
        queryClient.removeQueries({
          queryKey: queryKeys.notePageDetail(result.deletedNotePageId),
        });
        queryClient.removeQueries({
          queryKey: queryKeys.notePageAdditions(result.deletedNotePageId),
        });
      } else if (result.detachedNotePageId) {
        queryClient.setQueryData<NotePage[]>(queryKeys.notePages(crop.projectId), (prev) =>
          prev
            ? prev.map((n) => (n.id === result.detachedNotePageId ? { ...n, anchor: null } : n))
            : prev,
        );
        queryClient.setQueryData<NotePageDetailResult | undefined>(
          queryKeys.notePageDetail(result.detachedNotePageId),
          (prev) => (prev ? { ...prev, notePage: { ...prev.notePage, anchor: null } } : undefined),
        );
      }
      return left;
    },
  });
}

export function useCreateThreadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      projectId,
      title,
      sideChat,
    }: {
      projectId: string;
      title: string;
      /** Starts a side chat about a tutor reply. */
      sideChat?: SideChatOrigin;
    }): Promise<Thread> => {
      const created = await getReadyRpcClient().createThread({
        projectId,
        scope: 'project',
        title,
        resourceId: null,
        pageNum: null,
        pinned: false,
        ...(sideChat ? { sideChat } : {}),
      });
      addThread(queryClient, created);
      queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(created.id), {
        thread: created,
        messages: [],
        captures: [],
        queuedCaptureIds: [],
      });
      return created;
    },
  });
}

export function useTogglePinThreadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (thread: Thread): Promise<Thread> => {
      const updated = await getReadyRpcClient().updateThread(thread.id, {
        pinned: !thread.pinned,
      });
      queryClient.setQueryData<Thread[]>(queryKeys.threads(thread.projectId), (prev) =>
        prev?.map((t) => (t.id === updated.id ? updated : t)),
      );
      queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(updated.id), (prev) =>
        prev ? { ...prev, thread: updated } : prev,
      );
      return updated;
    },
  });
}

/** Carries out what the learner decided on a line that a reply offers to remember. */
export function useRememberMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      threadId: string;
      messageId: string;
      answer: RememberedIn | null;
    }): Promise<ThreadMessage> => {
      const { threadId, messageId, answer } = input;
      const message = await getReadyRpcClient().remember(threadId, messageId, answer);
      queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(threadId), (prev) =>
        prev
          ? { ...prev, messages: prev.messages.map((m) => (m.id === message.id ? message : m)) }
          : prev,
      );
      return message;
    },
  });
}

export function useRenameThreadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ thread, title }: { thread: Thread; title: string }): Promise<Thread> => {
      const updated = await getReadyRpcClient().updateThread(thread.id, { title });
      queryClient.setQueryData<Thread[]>(queryKeys.threads(thread.projectId), (prev) =>
        prev?.map((t) => (t.id === updated.id ? updated : t)),
      );
      queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(updated.id), (prev) =>
        prev ? { ...prev, thread: updated } : prev,
      );
      // It goes by its name wherever it says what it is about.
      void queryClient.invalidateQueries({ queryKey: queryKeys.topics(thread.projectId) });
      return updated;
    },
  });
}

export function useDeleteThreadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (thread: Thread): Promise<string> => {
      const threadId = await getReadyRpcClient().deleteThread(thread.id);
      workbenchStore.getState().clearThreadState(threadId);
      queryClient.setQueryData<Thread[]>(queryKeys.threads(thread.projectId), (prev) =>
        prev?.filter((t) => t.id !== threadId),
      );
      queryClient.removeQueries({ queryKey: queryKeys.threadDetail(threadId) });
      void queryClient.invalidateQueries({ queryKey: ['crops', thread.projectId] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      return threadId;
    },
  });
}

/**
 * Puts a chat at the top of the list of its project. One that was never loaded is left alone: with that
 * chat alone in it, it would count as loaded, and the tabs of all others would close.
 */
function addThread(queryClient: QueryClient, thread: Thread): void {
  queryClient.setQueryData<Thread[]>(
    queryKeys.threads(thread.projectId),
    (prev) => prev && [thread, ...prev.filter((t) => t.id !== thread.id)],
  );
}

export function useSendMessageMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async ({
      content,
      projectId,
      activeThreadId,
      ai,
      captureIds = [],
      heldCaptureIds = [],
      drawingIds,
      activeView,
      quizRef,
      answerRef,
      workRef,
      reports,
      skillId,
      hasWaited,
      onThreadCreated,
      onSent,
      title,
    }: {
      /** Empty when Fairuz brings the tutor a result and the learner says nothing. */
      content: string;
      projectId: string;
      activeThreadId: string | undefined;
      /** Who answers. A chat that begins with it keeps it. */
      ai: AiChoice;
      /** Passages and areas waiting in the chat that go out with this message. */
      captureIds?: string[];
      /** Those that belong to another message: they keep waiting. */
      heldCaptureIds?: string[];
      drawingIds?: string[];
      activeView?: ActiveViewContext;
      quizRef?: QuizRef;
      answerRef?: AnswerRef;
      /** The item of a plan that it says was ticked off. */
      workRef?: WorkRef;
      /** What plugins say. Without this, what is on screen in their items now and what happened. */
      reports?: readonly PluginReport[];
      /** The study aid the message starts, for those that run in the chat. */
      skillId?: string;
      /** It waited for its turn, and goes out by itself. */
      hasWaited?: boolean;
      onThreadCreated: (threadId: string) => void;
      /** The server has it. Also called when what sent it is no longer on screen. */
      onSent?: () => void;
      /** What a new chat is called when nothing is said. */
      title?: string;
    }): Promise<void> => {
      const store = workbenchStore.getState();
      // Only this chat has to be idle; other chats may be replying meanwhile.
      const chatKey = activeThreadId ?? newChatKey(projectId);
      const busy =
        Boolean(store.sendingChats[chatKey]) ||
        Boolean(activeThreadId && store.streamingTurns[activeThreadId]);
      const isEmpty = !content && !hasResult({ quizRef, workRef, reports });
      if (isEmpty || busy || !store.rpcClient) {
        return;
      }

      store.setSendingChat(chatKey, true, hasWaited);
      const told = reports ?? [...reportsOnScreen(projectId), ...newsWaiting(chatKey, projectId)];
      // At once, or a message that is written meanwhile would bring it too.
      const news = store.takeNews(told);
      let targetThreadId = activeThreadId;
      try {
        if (!targetThreadId) {
          const created = await store.rpcClient.createThread({
            projectId,
            scope: 'project',
            title: chatTitleFromMessage(content || (title ?? '')),
            resourceId: null,
            pageNum: null,
            pinned: false,
            ai,
          });
          addThread(queryClient, created);
          queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(created.id), {
            thread: created,
            messages: [],
            captures: [],
            queuedCaptureIds: [],
          });
          targetThreadId = created.id;
          // Shown from now on by its own id, and as busy as it was without one.
          workbenchStore.getState().setSendingChat(created.id, true, hasWaited);
          onThreadCreated(created.id);
        }

        const threadKey = targetThreadId;
        const latest = workbenchStore.getState();
        latest.setLastActiveThreadId(threadKey);
        latest.dismissThreadError(threadKey);
        latest.markAskedHere(threadKey);

        const sent = await store.rpcClient.sendMessage({
          threadId: threadKey,
          content,
          ...ai,
          captureIds,
          heldCaptureIds,
          drawingIds: drawingIds ?? [],
          activeView,
          quizRef,
          answerRef,
          workRef,
          reports: [...told],
          skillId,
        });
        onSent?.();

        queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(threadKey), (prev) => {
          if (!prev) return prev;
          const sentIds = new Set(sent.userMessage.captureIds);
          const queuedCaptureIds = prev.queuedCaptureIds.filter((id) => !sentIds.has(id));
          if (prev.messages.some((m) => m.id === sent.userMessage.id)) {
            return { ...prev, queuedCaptureIds };
          }
          return {
            ...prev,
            messages: [...prev.messages, sent.userMessage],
            queuedCaptureIds,
          };
        });

        for (const id of sent.userMessage.captureIds) {
          workbenchStore.getState().unqueuePendingCapture(threadKey, id);
        }
        // What the tutor suggested to do next is not offered again once it is said.
        const { projects } = queryKeys;
        const isStart = queryClient
          .getQueryData<Project[]>(projects)
          ?.some((p) => p.id === projectId && p.starts.some((s) => s.message === content));
        if (isStart) void queryClient.invalidateQueries({ queryKey: projects });
      } catch (err: unknown) {
        const fallback = i18n._(msg`Failed to send message`);
        workbenchStore.getState().giveBackReports(targetThreadId ?? chatKey, news);
        if (targetThreadId) {
          workbenchStore.getState().setThreadError(targetThreadId, threadErrorFrom(err, fallback));
        } else {
          workbenchStore.getState().setGlobalError(err instanceof Error ? err.message : fallback);
        }
        throw err;
      } finally {
        // One that was on its way off the page when it was sent is on it again.
        if (captureIds.length > 0) {
          void queryClient.invalidateQueries({ queryKey: ['crops', projectId] });
        }
        workbenchStore.getState().setSendingChat(chatKey, false);
        if (targetThreadId) workbenchStore.getState().setSendingChat(targetThreadId, false);
      }
    },
  });
}

/** Retry the unanswered last message, edit a sent message and resend, or regenerate a reply. */
export type RestartTurnRequest =
  | { kind: 'retry'; threadId: string }
  | {
      kind: 'edit';
      threadId: string;
      messageId: string;
      content: string;
      /** What it still goes out with; without this, all it had. */
      attachments?: AttachmentRef[];
      /** Set when the message answers the tutor's questions. */
      answerRef?: AnswerRef;
    }
  | { kind: 'regenerate'; threadId: string; messageId: string };

/**
 * Re-runs a turn with the AI the chat has now and the [Active View]. The server rewrites the
 * chat (never duplicating the learner message) and starts the turn; the rewound chat replaces
 * the cached one. Refused while this chat is sending or replying.
 */
export function useRestartTurnMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (
      request: RestartTurnRequest & { projectId: string; ai: AiChoice },
    ): Promise<void> => {
      const { threadId } = request;
      const store = workbenchStore.getState();
      if (store.sendingChats[threadId] || store.streamingTurns[threadId]) {
        throw new Error(i18n._(msg`Fairuz is still replying in this chat.`));
      }
      const client = store.rpcClient;
      if (!client) throw new Error(i18n._(msg`Not connected to the local server.`));

      store.setSendingChat(threadId, true);
      store.setLastActiveThreadId(threadId);
      store.dismissThreadError(threadId);
      store.markAskedHere(threadId);
      // What later messages had waits in the box again, also what was taken out of it before.
      const gone = (store.takenOutCaptures[threadId] ?? [])
        .filter(({ id }) => !isWaitingIn(queryClient, threadId, id))
        .map(({ id }) => attachmentKey({ kind: 'capture', id }));
      const removed = store.removedAttachments[threadId] ?? [];
      store.setRemovedAttachments(
        threadId,
        removed.filter((key) => !gone.includes(key)),
      );
      try {
        const base = {
          threadId,
          ...request.ai,
          activeView: resolveActiveView(request.projectId),
        };
        const result =
          request.kind === 'retry'
            ? await client.retryTurn(base)
            : request.kind === 'edit'
              ? await client.editMessage({
                  ...base,
                  messageId: request.messageId,
                  content: request.content,
                  attachments: request.attachments,
                  answerRef: request.answerRef,
                })
              : await client.regenerateReply({ ...base, messageId: request.messageId });
        queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(threadId), (prev) =>
          mergeRewoundThreadDetail(prev, result.detail),
        );
        // What was taken out of an edited message can have left its page.
        void queryClient.invalidateQueries({ queryKey: ['crops', request.projectId] });
      } catch (err: unknown) {
        // The reply is there and this window missed it: show it instead of an error.
        if (err instanceof RpcError && err.notice.code === 'nothing_to_retry') {
          await queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(threadId) });
          return;
        }
        workbenchStore
          .getState()
          .setThreadError(
            threadId,
            threadErrorFrom(err, i18n._(msg`Could not run the turn again`)),
          );
        throw err;
      } finally {
        workbenchStore.getState().setSendingChat(threadId, false);
      }
    },
  });
}

// --- Artifacts, Attempts, Mistakes, Drawings, Manifest, Profile, Skills, Export ---

export function useArtifactsData(projectId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(artifactsQueryOptions(projectId, ready));
  return {
    artifacts: query.data ?? [],
    isReady: Boolean(projectId && query.isSuccess),
    query,
  };
}

export function useArtifactDetailData(artifactId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(artifactDetailQueryOptions(artifactId, ready));
  return { artifact: query.data ?? null, query };
}

export function useTopicsData(projectId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(topicsQueryOptions(projectId, ready));
  return { topics: query.data ?? [], query };
}

export function useMergeTopicsMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Pick<MergedTopic, 'topicId' | 'intoId'>) =>
      getReadyRpcClient().mergeTopics({ projectId, ...input }),
    onSuccess: (topics) => queryClient.setQueryData(queryKeys.topics(projectId), topics),
  });
}

export function useSeparateTopicMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Pick<MergedTopic, 'topicId'>) =>
      getReadyRpcClient().separateTopic({ projectId, ...input }),
    onSuccess: (topics) => queryClient.setQueryData(queryKeys.topics(projectId), topics),
  });
}

export function useMistakesData(projectId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(mistakesQueryOptions(projectId, ready));
  return { mistakes: query.data ?? [], query };
}

export function useResourceManifestData(resourceId: string | undefined) {
  const ready = useRpcReady();
  const query = useQuery(resourceManifestQueryOptions(resourceId, ready));
  return { manifest: query.data ?? null, query };
}

export function useSkillsData(): { skills: SkillDefinition[]; warnings: string[] } {
  const ready = useRpcReady();
  const query = useQuery(skillsQueryOptions(ready));
  return {
    skills: query.data?.skills ?? [],
    warnings: query.data?.warnings ?? [],
  };
}

/** Enough for a page shown the size of a card. */
const PAGE_CARD_DPI = 72;

/** Sharp on most screens at the size it is read. */
const PAGE_TO_READ_DPI = 144;

/** A page with what the learner drew on it and marked, near enough to read. */
export function usePageToReadUrlBuilder() {
  const bootstrap = useWorkbenchStore((s) =>
    s.connection.status === 'connected' ? s.connection.bootstrap : null,
  );
  return useCallback(
    (
      { id, kind, lastViewedAt }: Pick<Resource, 'id' | 'kind' | 'lastViewedAt'>,
      pageNum: number,
      /** Another word each time the highlights on it change. */
      marks: string,
    ): string | null =>
      bootstrap
        ? buildPagePreviewUrl(
            bootstrap,
            id,
            pageNum,
            PAGE_TO_READ_DPI,
            // Nobody draws on a file that is not open.
            lastViewedAt ?? '',
            hasOwnText(kind) ? marks : undefined,
          )
        : null,
    [bootstrap],
  );
}

/** A page of a file as a small picture. `ink`: with what was drawn on it (`buildPagePreviewUrl`). */
export function usePagePreviewUrlBuilder() {
  const bootstrap = useWorkbenchStore((s) =>
    s.connection.status === 'connected' ? s.connection.bootstrap : null,
  );
  return useCallback(
    (resourceId: string, pageNum: number, ink?: string): string | null =>
      bootstrap ? buildPagePreviewUrl(bootstrap, resourceId, pageNum, PAGE_CARD_DPI, ink) : null,
    [bootstrap],
  );
}

export function useDrawingImageUrlBuilder() {
  const bootstrap = useWorkbenchStore((s) =>
    s.connection.status === 'connected' ? s.connection.bootstrap : null,
  );
  return useCallback(
    (drawingId: string): string | null => {
      if (!bootstrap) return null;
      return buildDrawingImageUrl(bootstrap, drawingId);
    },
    [bootstrap],
  );
}

export function useTutorDrawingUrlBuilder() {
  const bootstrap = useWorkbenchStore((s) =>
    s.connection.status === 'connected' ? s.connection.bootstrap : null,
  );
  return useCallback(
    (drawingId: string, look: string): string | null =>
      bootstrap ? buildTutorDrawingUrl(bootstrap, drawingId, look) : null,
    [bootstrap],
  );
}

export function useSaveArtifactMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveArtifactInput): Promise<Artifact> => {
      const saved = await getReadyRpcClient().saveArtifact(input);
      queryClient.setQueryData<Artifact[]>(queryKeys.artifacts(saved.projectId), (prev) => {
        const list = prev ?? [];
        const next = list.some((a) => a.id === saved.id)
          ? list.map((a) => (a.id === saved.id ? saved : a))
          : [saved, ...list];
        next.sort((a, b) => Number(b.pinned) - Number(a.pinned));
        return next;
      });
      queryClient.setQueryData(queryKeys.artifactDetail(saved.id), saved);
      return saved;
    },
  });
}

// Per-artifact serialization queue so rapid successive updates (e.g. toggling two milestones
// back-to-back) execute in order and never clobber one another.
const artifactUpdateQueues = new Map<string, Promise<unknown>>();

function enqueueArtifactUpdate<T>(
  artifactIds: readonly string[],
  task: () => Promise<T>,
): Promise<T> {
  const previous = Promise.allSettled(
    artifactIds.map((id) => artifactUpdateQueues.get(id) ?? Promise.resolve()),
  );
  const next = previous.then(task);
  for (const id of artifactIds) artifactUpdateQueues.set(id, next);
  const done = () => {
    for (const id of artifactIds)
      if (artifactUpdateQueues.get(id) === next) artifactUpdateQueues.delete(id);
  };
  next.then(done, done);
  return next;
}

/** Changes saved work, at once on screen: `change` says what will come of it. */
function useArtifactChange<Input extends { artifactId: string }>(
  send: (input: Input) => Promise<Artifact>,
  change: (existing: Artifact, input: Input) => Artifact,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Input): Promise<Artifact> =>
      enqueueArtifactUpdate([input.artifactId], () => send(input)),
    onMutate: (input) => {
      incrementInFlightArtifactUpdate(input.artifactId);
      // Cancel refetches without awaiting so the optimistic cache write happens synchronously
      // and a rapid second click always reads the first click's updated payload.
      void queryClient.cancelQueries({ queryKey: queryKeys.artifactDetail(input.artifactId) });
      const prevDetail = queryClient.getQueryData<Artifact | null>(
        queryKeys.artifactDetail(input.artifactId),
      );
      let resolvedProjectId = prevDetail?.projectId;
      if (!resolvedProjectId) {
        for (const [key, data] of queryClient.getQueriesData<Artifact[]>({
          queryKey: queryKeys.artifactsAll,
        })) {
          if (Array.isArray(data) && data.some((a) => a.id === input.artifactId)) {
            const candidateProjectId = key[1];
            if (typeof candidateProjectId === 'string') {
              resolvedProjectId = candidateProjectId;
              break;
            }
          }
        }
      }

      const prevList = resolvedProjectId
        ? queryClient.getQueryData<Artifact[]>(queryKeys.artifacts(resolvedProjectId))
        : undefined;

      const applyOptimistic = (existing: Artifact): Artifact => ({
        ...change(existing, input),
        updatedAt: new Date().toISOString(),
      });

      if (prevDetail) {
        queryClient.setQueryData<Artifact>(
          queryKeys.artifactDetail(input.artifactId),
          applyOptimistic(prevDetail),
        );
      }
      if (resolvedProjectId && prevList) {
        void queryClient.cancelQueries({ queryKey: queryKeys.artifacts(resolvedProjectId) });
        const nextList = prevList.map((a) => (a.id === input.artifactId ? applyOptimistic(a) : a));
        nextList.sort((a, b) => Number(b.pinned) - Number(a.pinned));
        queryClient.setQueryData<Artifact[]>(queryKeys.artifacts(resolvedProjectId), nextList);
        if (!prevDetail) {
          const found = nextList.find((a) => a.id === input.artifactId);
          if (found) {
            queryClient.setQueryData<Artifact>(queryKeys.artifactDetail(input.artifactId), found);
          }
        }
      }

      return { prevDetail, prevList, resolvedProjectId };
    },
    onError: (_err, input, context) => {
      if (context?.prevDetail !== undefined) {
        queryClient.setQueryData(queryKeys.artifactDetail(input.artifactId), context.prevDetail);
      }
      if (context?.resolvedProjectId && context.prevList !== undefined) {
        queryClient.setQueryData(queryKeys.artifacts(context.resolvedProjectId), context.prevList);
      }
    },
    onSuccess: (updated) => {
      // Only commit the server echo directly into cache when no newer local edit is still in flight.
      const remaining = decrementInFlightArtifactUpdate(updated.id);
      if (remaining === 0) {
        queryClient.setQueryData<Artifact[]>(queryKeys.artifacts(updated.projectId), (prev) => {
          const list = prev ?? [];
          const next = list.map((a) => (a.id === updated.id ? updated : a));
          next.sort((a, b) => Number(b.pinned) - Number(a.pinned));
          return next;
        });
        queryClient.setQueryData(queryKeys.artifactDetail(updated.id), updated);
      }
    },
    onSettled: (_data, error, input) => {
      if (error) {
        decrementInFlightArtifactUpdate(input.artifactId);
      }
    },
  });
}

export function useUpdateArtifactMutation() {
  return useArtifactChange<UpdateArtifactInput>(
    (input) => getReadyRpcClient().updateArtifact(input),
    (existing, input) =>
      ({
        ...existing,
        title: input.title ?? existing.title,
        pinned: input.pinned ?? existing.pinned,
        payload: (input.payload ?? existing.payload) as Artifact['payload'],
      }) as Artifact,
  );
}

export function useDeleteArtifactMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      artifactId,
      projectId,
      withAnswers,
    }: {
      artifactId: string;
      projectId: string;
      withAnswers?: boolean;
    }): Promise<boolean> => {
      const deleted = await getReadyRpcClient().deleteArtifact(artifactId, withAnswers);
      if (deleted) {
        queryClient.setQueryData<Artifact[]>(queryKeys.artifacts(projectId), (prev) =>
          (prev ?? []).filter((a) => a.id !== artifactId),
        );
        queryClient.removeQueries({ queryKey: queryKeys.artifactDetail(artifactId) });
        endDraftsOfMistake(artifactId);
        // A mistake goes with its page, and the score on one with its quiz.
        void queryClient.invalidateQueries({ queryKey: queryKeys.mistakes(projectId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.topics(projectId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      }
      return deleted;
    },
  });
}

/** Keeps days free in every project, or uses them again. `cameWith` is what they are part of. */
export const keepDaysFree = (queryClient: QueryClient, change: DaysToKeepFree) =>
  new MutationObserver(queryClient, {
    mutationFn: ({ days, isFree, cameWith }: DaysToKeepFree) =>
      getReadyRpcClient().keepDaysFree(days, isFree, cameWith),
    onSuccess: ({ freeDays }) => queryClient.setQueryData<string[]>(queryKeys.freeDays, freeDays),
  }).mutate(change);

interface DaysToKeepFree {
  days: readonly string[];
  isFree: boolean;
  cameWith?: string;
}

/**
 * Takes the learner to a step of what they work on. What was made for it, such as its note, is in
 * the lists once this resolves: a tab of something that is not would close again.
 */
export function useOpenWorkMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: WorkRef & { stepId?: string; again?: boolean }) =>
      enqueueArtifactUpdate([input.source.id], () => getReadyRpcClient().openWork(input)),
    onSuccess: async ({ place, thread }) => {
      cacheWorkPlace(queryClient, place);
      const { projectId } = thread;
      queryClient.setQueryData<Thread[]>(queryKeys.threads(projectId), (prev) =>
        prev && !prev.some((t) => t.id === thread.id) ? [thread, ...prev] : prev,
      );
      const lists = [
        { queryKey: queryKeys.notePages(projectId), id: place.noteId },
        { queryKey: queryKeys.pluginItems(projectId), id: place.boardId },
      ];
      await Promise.all(
        lists.map(async ({ queryKey, id }) => {
          const known = queryClient.getQueryData<{ id: string }[]>(queryKey);
          if (id && known && !known.some((x) => x.id === id)) {
            await queryClient.refetchQueries({ queryKey });
          }
        }),
      );
    },
  });
}

/** Hands in the work of the step they are at. */
export function useHandInMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (threadId: string) => getReadyRpcClient().handInWork(threadId),
    onSuccess: (place) => cacheWorkPlace(queryClient, place),
  });
}

/**
 * Lets the tutor speak by itself in a chat, when it has something to say there: `ask` asks the
 * server for it. False while that chat is busy.
 */
export function useGreetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async ({
      threadId,
      ask,
    }: {
      threadId: string;
      ask: () => Promise<GreetResult>;
    }): Promise<boolean> => {
      const store = workbenchStore.getState();
      if (store.sendingChats[threadId] || store.streamingTurns[threadId]) return false;
      store.setSendingChat(threadId, true);
      store.markAskedHere(threadId);
      try {
        const { turn, isBusy } = await ask();
        if (!turn) return !isBusy;
        workbenchStore.getState().dismissThreadError(threadId);
        const { userMessage } = turn;
        queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail(threadId), (prev) =>
          prev && !prev.messages.some((m) => m.id === userMessage.id)
            ? { ...prev, messages: [...prev.messages, userMessage] }
            : prev,
        );
        return true;
      } catch (err: unknown) {
        workbenchStore
          .getState()
          .setThreadError(threadId, threadErrorFrom(err, i18n._(msg`Failed to send message`)));
        throw err;
      } finally {
        workbenchStore.getState().setSendingChat(threadId, false);
      }
    },
  });
}

/** What is read together with the tutor in a project. */
export function useGuidedReadings(projectId: string | undefined): readonly GuidedReading[] {
  const ready = useRpcReady();
  const { data } = useQuery(guidedReadingsQueryOptions(projectId, ready));
  return data ?? NO_READINGS;
}

const NO_READINGS: readonly GuidedReading[] = [];

/** Takes the learner on in something they read together. */
export function useGoInReadingMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { threadId: string; from: string; move: GuidedMove }) =>
      getReadyRpcClient().goInReading(input),
    onSuccess: (reading) => cacheGuidedReading(queryClient, reading),
  });
}

/** A saved item from any project, or null when it was deleted. */
export function useFindArtifact() {
  return useCallback((artifactId: string) => getReadyRpcClient().getArtifact(artifactId), []);
}

/** The days that the learner keeps free, also those that have passed. */
export function useFreeDaysData() {
  const connected = useWorkbenchStore((s) => s.connection.status === 'connected');
  const query = useQuery({ ...freeDaysQueryOptions, enabled: connected });
  return {
    freeDays: query.data ?? NO_FREE_DAYS,
    isReady: query.isSuccess,
    /** They came, or could not be read. */
    isSettled: !query.isPending,
  };
}
const NO_FREE_DAYS: string[] = [];
export const freeDaysQueryOptions = queryOptions({
  queryKey: queryKeys.freeDays,
  queryFn: () => getReadyRpcClient().listFreeDays(),
  // What opens once they came or could not be read asks for them too. That must not begin it again.
  retryOnMount: false,
});

/** The sitting a quiz shows (the one under way, else the last), or another one by `runId`. */
export function useQuizRunData(
  projectId: string | undefined,
  artifactId: string | undefined,
  runId?: string,
) {
  const ready = useRpcReady();
  const query = useQuery(quizRunQueryOptions(projectId, artifactId, ready, runId));
  return { result: query.data ?? null, query };
}

/** The same for several quizzes, null for each that is not loaded. */
export function useQuizRunsData(projectId: string, artifactIds: readonly string[]) {
  const ready = useRpcReady();
  return useQueries({
    queries: artifactIds.map((id) => quizRunQueryOptions(projectId, id, ready)),
    combine: (queries) => queries.map((query) => query.data ?? null),
  });
}

/** Quiz sittings: start, autosave answers, check a written answer, submit, and regrade one. */
export function useQuizRunMutations(projectId: string, artifactId: string) {
  const queryClient = useQueryClient();
  const key = queryKeys.quizRun(projectId, artifactId);
  const putRun = (run: AssessmentRun) =>
    queryClient.setQueryData<AssessmentRunResult>(key, (prev) => ({
      run,
      attempts: run.status === 'submitted' ? (prev?.attempts ?? []) : [],
      history: prev?.history ?? [],
      threadId: prev?.threadId ?? null,
      sketches: prev?.run?.id === run.id ? prev.sketches : {},
    }));
  type SketchPlace = { runId: string; itemId: string; sketchId: string };
  const putSketch = (
    { runId, itemId, sketchId }: SketchPlace,
    sketch: RunSketches[string][string] | null,
  ) =>
    queryClient.setQueryData<AssessmentRunResult>(key, (prev) => {
      if (prev?.run?.id !== runId) return prev;
      const { [sketchId]: _, ...others } = prev.sketches[itemId] ?? {};
      const its = sketch ? { ...others, [sketchId]: sketch } : others;
      return { ...prev, sketches: { ...prev.sketches, [itemId]: its } };
    });

  /** What they draw as an answer: see `useAnswerDesk`. */
  const sketches = {
    load: (at: SketchPlace) => getReadyRpcClient().getAnswerSketch(at),
    save: async (at: SketchPlace, sketch: AnswerSketch | null) => {
      await getReadyRpcClient().saveAnswerSketch({ ...at, sketch });
      putSketch(at, sketch && { drawingId: null });
    },
    pictured: async (at: SketchPlace, drawingId: string) => {
      await getReadyRpcClient().sketchPictured({ ...at, drawingId });
      putSketch(at, { drawingId });
    },
  };

  const start = useMutation({
    mutationFn: async (itemIds?: string[]) => {
      const run = await getReadyRpcClient().startQuizRun({ projectId, artifactId, itemIds });
      await queryClient.cancelQueries({ queryKey: key });
      putRun(run);
      return run;
    },
  });
  const save = useMutation({
    mutationFn: async (input: {
      runId: string;
      answers: AssessmentRun['answers'];
      elapsedSeconds?: number;
    }) => getReadyRpcClient().saveQuizAnswers(input),
    // For what else shows the quiz, such as a message about it.
    onSuccess: (run) => {
      const current = queryClient.getQueryData<AssessmentRunResult>(key)?.run;
      if (run && run.id === current?.id && current.status !== 'submitted') putRun(run);
    },
  });
  const submit = useMutation({
    mutationFn: async (
      input: {
        runId: string;
        answers: AssessmentRun['answers'];
        elapsedSeconds?: number;
      } & Partial<Answering>,
    ) => {
      const result = await getReadyRpcClient().submitQuizRun(input);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<AssessmentRunResult>(key, result);
      return result;
    },
  });
  const regrade = useMutation({
    mutationFn: async (input: { attemptId: string } & Partial<Answering>) => {
      const attempt = await getReadyRpcClient().regradeQuizAnswer(input);
      queryClient.setQueryData<AssessmentRunResult>(key, (prev) =>
        prev
          ? { ...prev, attempts: prev.attempts.map((a) => (a.id === attempt.id ? attempt : a)) }
          : prev,
      );
      return attempt;
    },
  });
  const check = useMutation({
    mutationFn: async (
      input: {
        runId: string;
        itemId: string;
        questionId?: string | null;
        response: string;
      } & Partial<Answering>,
    ) => {
      const run = await getReadyRpcClient().checkQuizAnswer(input);
      putRun(run);
      return run;
    },
  });
  return { start, save, submit, regrade, check, sketches };
}

export function useUpdateMistakeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateMistakeInput & { projectId: string }): Promise<Mistake> => {
      const { projectId, ...patch } = input;
      const updated = await getReadyRpcClient().updateMistake(patch);
      queryClient.setQueryData<Mistake[]>(queryKeys.mistakes(projectId), (prev) => {
        const list = (prev ?? []).map((m) => (m.id === updated.id ? updated : m));
        list.sort((a, b) => Number(a.resolved) - Number(b.resolved));
        return list;
      });
      return updated;
    },
  });
}

/** What came of it is in the page and the list, which the server sends to every window. */
export function useRecallMistakeMutation() {
  return useMutation({
    mutationFn: (input: { mistakeId: string; pointId: string; answer: string }) =>
      getReadyRpcClient().recallMistake(input),
  });
}

export function useSaveDrawingMutation() {
  return useMutation({
    mutationFn: (input: SaveDrawingInput): Promise<Drawing> =>
      getReadyRpcClient().saveDrawing(input),
  });
}

export function useExportMarkdownMutation() {
  return useMutation({
    mutationFn: async ({
      projectId,
      writeToDisk = true,
    }: {
      projectId: string;
      writeToDisk?: boolean;
    }) => getReadyRpcClient().exportProjectMarkdown(projectId, writeToDisk),
  });
}
