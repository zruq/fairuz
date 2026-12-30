import {
  type NormalizedBBox,
  type Passage,
  hasOwnText,
  type PdfPageHits,
  type ProviderId,
  type ReadingText,
  type Resource,
} from '@fairuz/contracts';
import { msg } from '@lingui/core/macro';
import { type QueryObserverResult, queryOptions, skipToken } from '@tanstack/react-query';
import { i18n } from '../i18n/i18n.ts';
import { cacheProviderModels, readCachedProviderModels } from '../lib/provider-models-cache.ts';
import { inTurn } from '../lib/in-turn.ts';
import { itemSaveKey, saveUnsaved } from './autosave.ts';
import { openDraft, openNote } from './note-saving.ts';
import { queryKeys } from './query-keys.ts';
import type { ShownText } from './reader-focus.ts';
import { type RpcClientLike, workbenchStore } from './workbench-store.ts';

/** Long enough to reopen the palette on the same results while going through them. */
const SEARCH_GC_TIME_MS = 60_000;

function getRequiredRpcClient(clientOverride?: RpcClientLike | null): RpcClientLike {
  const client = clientOverride ?? workbenchStore.getState().rpcClient;
  if (!client) {
    throw new Error(i18n._(msg`RPC client is not ready`));
  }
  return client;
}

export function projectsQueryOptions(ready: boolean, clientOverride?: RpcClientLike | null) {
  return queryOptions({
    queryKey: queryKeys.projects,
    queryFn: ready ? () => getRequiredRpcClient(clientOverride).listProjects() : skipToken,
  });
}

export function resourcesQueryOptions(
  projectId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.resources(projectId),
    queryFn:
      ready && projectId
        ? () => getRequiredRpcClient(clientOverride).listResources(projectId)
        : skipToken,
  });
}

/** Printed page numbers of a PDF. Without them pages go by their place in the file. */
export function pageLabelsQueryOptions(
  resource: Resource,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.pageLabels(resource.id, resource.sha256),
    queryFn: ready
      ? () => getRequiredRpcClient(clientOverride).getPageLabels(resource.id)
      : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    meta: { suppressGlobalError: true },
  });
}

/** Which of a file's pages were read from their picture; `pages.read` says when more were. */
export function readPagesQueryOptions(
  resource: Resource,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.readPages(resource.id, resource.sha256),
    queryFn: ready
      ? () => getRequiredRpcClient(clientOverride).getReadPages(resource.id)
      : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    meta: { suppressGlobalError: true },
  });
}

/** Where the words are that were read from the picture of a page. */
export interface ReadPlaces {
  /** The file has the right text there itself, and these are of its pictures. */
  adds: boolean;
  places: readonly NormalizedBBox[];
}

/** Of one page that was read. What was read of a file stays as it is. */
export function readPlacesQueryOptions(resource: Resource, pageNum: number, ready: boolean) {
  return queryOptions({
    queryKey: queryKeys.readPlaces(resource.id, resource.sha256, pageNum),
    queryFn: ready
      ? async (): Promise<ReadPlaces | null> => {
          const [page] = await getRequiredRpcClient().getReadPageWords(resource.id, [pageNum]);
          if (!page) return null;
          const places = page.lines.flatMap((line) =>
            line.map(([, x, y, width, height]) => ({ x, y, width, height })),
          );
          return { adds: page.adds, places };
        }
      : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    meta: { suppressGlobalError: true },
  });
}

function findPlace(
  client: RpcClientLike,
  resourceId: string,
  pageNum: number,
  {
    takesFirst,
    ...place
  }: (Passage & { takesFirst?: boolean }) | { picture: number; takesFirst?: undefined },
) {
  return client.findPassage(resourceId, { ...place, pageNum }, { takesFirst });
}

/** Where what is being shown is in its file, when that does not say it itself. */
export function passageSpotsQueryOptions(
  resource: Resource | null,
  shown: { page: number; text: ShownText } | null,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  const { page = 0, text } = shown ?? {};
  return queryOptions({
    queryKey: queryKeys.passageSpots(
      resource?.id ?? '',
      resource?.sha256 ?? '',
      page,
      text ?? { query: '' },
    ),
    queryFn:
      ready && resource && text && !('bbox' in text || 'spot' in text || 'drawings' in text)
        ? () => {
            const client = getRequiredRpcClient(clientOverride);
            return 'query' in text
              ? client.findSearchMatches(resource.id, page, text.query)
              : 'words' in text
                ? client.findSearchMatches(resource.id, page, text.words)
                : findPlace(client, resource.id, page, text);
          }
        : skipToken,
    // The page is open either way; it only has no highlight.
    meta: { suppressGlobalError: true },
  });
}

/** What fits a search. Anything can change between two searches, so nothing is kept. */
export function searchQueryOptions(
  projectId: string | undefined,
  query: string,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.search(projectId, query),
    queryFn:
      ready && projectId && query
        ? () => getRequiredRpcClient(clientOverride).searchProject(projectId, query)
        : skipToken,
    gcTime: SEARCH_GC_TIME_MS,
    meta: { suppressGlobalError: true },
  });
}

/** All pages of one PDF that fit a search. */
export function pdfSearchQueryOptions(
  projectId: string | undefined,
  resourceId: string | null,
  query: string,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.pdfSearch(projectId, resourceId, query),
    queryFn:
      ready && projectId && resourceId && query
        ? () => getRequiredRpcClient(clientOverride).searchPdfPages(projectId, resourceId, query)
        : skipToken,
    gcTime: SEARCH_GC_TIME_MS,
    meta: { suppressGlobalError: true },
  });
}

export interface AllPageHits {
  hits: ReadonlyMap<string, PdfPageHits>;
  isPending: boolean;
  /** For each PDF whose pages did not come: asks again. */
  retries: ReadonlyMap<string, () => void>;
}

/** The answers to `pdfSearchQueryOptions` for several PDFs, in the order of `resourceIds`. */
export function allPageHits(
  resourceIds: readonly string[],
  results: ReadonlyArray<QueryObserverResult<PdfPageHits>>,
): AllPageHits {
  return {
    hits: new Map(results.flatMap(({ data }) => (data ? [[data.resourceId, data]] : []))),
    isPending: results.some((result) => result.isPending),
    retries: new Map(
      results.flatMap(({ isError, data, refetch }, i) =>
        isError && !data ? [[resourceIds[i]!, () => void refetch()]] : [],
      ),
    ),
  };
}

export function recentItemsQueryOptions(
  projectId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.recentItems(projectId),
    queryFn:
      ready && projectId
        ? () => getRequiredRpcClient(clientOverride).listRecentItems(projectId)
        : skipToken,
    meta: { suppressGlobalError: true },
  });
}

export function threadsQueryOptions(
  projectId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.threads(projectId),
    queryFn:
      ready && projectId
        ? () => getRequiredRpcClient(clientOverride).listThreads({ projectId })
        : skipToken,
  });
}

export function threadDetailQueryOptions(
  threadId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.threadDetail(threadId),
    queryFn:
      ready && threadId
        ? () => getRequiredRpcClient(clientOverride).getThread(threadId)
        : skipToken,
  });
}

export function resourceCropsQueryOptions(
  projectId: string | undefined,
  resourceId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.crops(projectId, resourceId),
    queryFn:
      ready && projectId && resourceId
        ? () => getRequiredRpcClient(clientOverride).listCrops({ projectId, resourceId })
        : skipToken,
  });
}

/** What was loaded to open a page is not asked for again by the parts that then show it. */
export const JUST_NOW_MS = 1000;

/** Every highlight of a project. Read again each time it is shown: no list says when it changes. */
export function projectCropsQueryOptions(projectId: string, ready: boolean) {
  return queryOptions({
    queryKey: queryKeys.crops(projectId, undefined),
    queryFn: ready ? () => getRequiredRpcClient().listCrops({ projectId }) : skipToken,
    staleTime: JUST_NOW_MS,
  });
}

/** What stands around the highlights of a project. */
export function highlightSentencesQueryOptions(projectId: string, ready: boolean) {
  return queryOptions({
    queryKey: queryKeys.highlightSentences(projectId),
    queryFn: ready ? () => getRequiredRpcClient().getHighlightSentences(projectId) : skipToken,
    staleTime: 0,
  });
}

/** What the page of a project says of what is in it. Read again each time as well. */
export function overviewQueryOptions(projectId: string, ready: boolean) {
  return queryOptions({
    queryKey: queryKeys.overview(projectId),
    queryFn: ready ? () => getRequiredRpcClient().getProjectOverview(projectId) : skipToken,
    staleTime: JUST_NOW_MS,
  });
}

/** What is read together with the tutor in a project. */
export function guidedReadingsQueryOptions(projectId: string | undefined, ready: boolean) {
  return queryOptions({
    queryKey: queryKeys.guidedReadings(projectId),
    queryFn:
      ready && projectId ? () => getRequiredRpcClient().listGuidedReadings(projectId) : skipToken,
  });
}

/** The items of plugins in a project, without their data. */
export function pluginItemsQueryOptions(
  projectId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.pluginItems(projectId),
    queryFn:
      ready && projectId
        ? () => getRequiredRpcClient(clientOverride).listPluginItems(projectId)
        : skipToken,
  });
}

/**
 * An item's data, read once each time it is opened (`opening`): from then on the editor has what is
 * newest. What the last editor of it could not save goes first, or it would be missing here.
 */
export function pluginItemOpeningQueryOptions(
  itemId: string,
  opening: string,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.pluginItemOpening(itemId, opening),
    queryFn: ready
      ? () =>
          // Not while the tutor changes it: this would be from before.
          inTurn(itemSaveKey(itemId), async () => {
            await saveUnsaved(itemSaveKey(itemId)).catch(() => undefined);
            return getRequiredRpcClient(clientOverride).getPluginItem(itemId);
          })
      : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export interface NoteOpening {
  notePageId: string | null;
  draftKey?: string;
  /** Null while another editor has the note. */
  opening: string | null;
}

export function notePagesQueryOptions(
  projectId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.notePages(projectId),
    queryFn:
      ready && projectId
        ? () => getRequiredRpcClient(clientOverride).listNotePages(projectId)
        : skipToken,
  });
}

/**
 * A note as an editor starts with it, read once each time it is opened (`opening`): from then on the
 * editor has what is newest. `draftKey` is for the note of a highlight, which may have no id yet.
 */
export function notePageOpeningQueryOptions(
  { notePageId, draftKey, opening }: NoteOpening,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.notePageOpening(notePageId, opening ?? ''),
    queryFn:
      ready && opening && (notePageId ?? draftKey)
        ? () =>
            notePageId
              ? openNote(notePageId, draftKey, () =>
                  getRequiredRpcClient(clientOverride).getNotePage(notePageId),
                )
              : openDraft(draftKey!)
        : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** A note page as it was saved last, for places that only show it. Each save updates it. */
export function notePageDetailQueryOptions(
  notePageId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.notePageDetail(notePageId),
    queryFn:
      ready && notePageId
        ? () => getRequiredRpcClient(clientOverride).getNotePage(notePageId)
        : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** What the tutor wrote for this note page and waits, and what it changed there last; refetched when announced. */
export function notePageAdditionsQueryOptions(
  notePageId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.notePageAdditions(notePageId),
    queryFn:
      ready && notePageId
        ? () => getRequiredRpcClient(clientOverride).listNoteAdditions(notePageId)
        : skipToken,
    gcTime: 0,
  });
}

/** From before the tutor changed the note. Asked for anew once it has changed it again. */
export function notesBeforeQueryOptions(
  notePageId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.notesBefore(notePageId),
    queryFn:
      ready && notePageId
        ? () => getRequiredRpcClient(clientOverride).listNotesBefore(notePageId)
        : skipToken,
  });
}

/** One of them never changes. */
export function noteBeforeTextQueryOptions(
  notePageId: string,
  id: string,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.noteBefore(notePageId, id),
    queryFn: ready
      ? () => getRequiredRpcClient(clientOverride).getNoteBefore(notePageId, id)
      : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function providersQueryOptions(ready: boolean, clientOverride?: RpcClientLike | null) {
  return queryOptions({
    queryKey: queryKeys.providers,
    meta: { startsProgram: true },
    queryFn: ready ? () => getRequiredRpcClient(clientOverride).listProviders() : skipToken,
  });
}

export function providerSetupQueryOptions(ready: boolean, clientOverride?: RpcClientLike | null) {
  return queryOptions({
    queryKey: queryKeys.providerSetup,
    meta: { suppressGlobalError: true },
    queryFn: ready ? () => getRequiredRpcClient(clientOverride).providerSetupStatus() : skipToken,
  });
}

export function backupQueryOptions(ready: boolean, clientOverride?: RpcClientLike | null) {
  return queryOptions({
    queryKey: queryKeys.backup,
    meta: { suppressGlobalError: true },
    queryFn: ready ? () => getRequiredRpcClient(clientOverride).backupState() : skipToken,
  });
}

export function officeQueryOptions(enabled: boolean, clientOverride?: RpcClientLike | null) {
  return queryOptions({
    queryKey: queryKeys.office,
    meta: { suppressGlobalError: true },
    queryFn: enabled ? () => getRequiredRpcClient(clientOverride).officeState() : skipToken,
  });
}

export function providerModelsQueryOptions(
  providerId: ProviderId | null,
  enabled: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.providerModels(providerId),
    meta: { suppressGlobalError: true, startsProgram: true },
    // Names that stand in for an answer are asked about again as soon as the picker opens.
    staleTime: ({ state }) => (state.data?.isStandIn ? 0 : 5 * 60_000),
    refetchOnWindowFocus: false,
    // The window asks at startup and the model button shares the answer. A `skipToken` from the
    // button, which waits for its picker, would leave them both without a function to ask with.
    enabled: enabled && providerId !== null,
    queryFn: providerId
      ? async () => {
          const result = await getRequiredRpcClient(clientOverride).listProviderModels(providerId);
          if (result.isStandIn) {
            return { ...(readCachedProviderModels()[providerId] ?? result), isStandIn: true };
          }
          cacheProviderModels(result);
          return result;
        }
      : skipToken,
  });
}

export function settingsQueryOptions(ready: boolean, clientOverride?: RpcClientLike | null) {
  return queryOptions({
    queryKey: queryKeys.settings,
    queryFn: ready ? () => getRequiredRpcClient(clientOverride).getSettings() : skipToken,
  });
}

export function artifactsQueryOptions(
  projectId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.artifacts(projectId),
    queryFn:
      ready && projectId
        ? () => getRequiredRpcClient(clientOverride).listArtifacts({ projectId })
        : skipToken,
  });
}

export function artifactDetailQueryOptions(
  artifactId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.artifactDetail(artifactId),
    queryFn:
      ready && artifactId
        ? () => getRequiredRpcClient(clientOverride).getArtifact(artifactId)
        : skipToken,
  });
}

export function quizRunQueryOptions(
  projectId: string | undefined,
  artifactId: string | undefined,
  ready: boolean,
  runId?: string,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.quizRun(projectId, artifactId, runId),
    queryFn:
      ready && projectId && artifactId
        ? () =>
            getRequiredRpcClient(clientOverride).getCurrentQuizRun({ projectId, artifactId, runId })
        : skipToken,
  });
}

export function topicsQueryOptions(
  projectId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.topics(projectId),
    queryFn:
      ready && projectId
        ? () => getRequiredRpcClient(clientOverride).listTopics(projectId)
        : skipToken,
  });
}

export function mistakesQueryOptions(
  projectId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.mistakes(projectId),
    queryFn:
      ready && projectId
        ? () => getRequiredRpcClient(clientOverride).listMistakes({ projectId })
        : skipToken,
  });
}

export function resourceManifestQueryOptions(
  resourceId: string | undefined,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  return queryOptions({
    queryKey: queryKeys.manifest(resourceId),
    queryFn:
      ready && resourceId
        ? () => getRequiredRpcClient(clientOverride).getResourceManifest(resourceId)
        : skipToken,
  });
}

export function skillsQueryOptions(ready: boolean, clientOverride?: RpcClientLike | null) {
  return queryOptions({
    queryKey: queryKeys.skills,
    queryFn: ready ? () => getRequiredRpcClient(clientOverride).listSkills() : skipToken,
  });
}

/** The file's own text; null for one that cannot be read any more. */
export function readingTextQueryOptions(resource: Resource | null, ready: boolean) {
  const mayHave = ready && resource !== null && hasOwnText(resource.kind);
  return queryOptions({
    queryKey: queryKeys.readingText(resource?.id ?? '', resource?.sha256 ?? ''),
    queryFn: mayHave ? () => getRequiredRpcClient().getReadingText(resource.id) : skipToken,
    meta: { suppressGlobalError: true },
    // The addresses in it are of this run of the server.
    staleTime: Infinity,
  });
}

export function readingPartQueryOptions(text: ReadingText, part: number) {
  return queryOptions({
    queryKey: queryKeys.readingPart(text.root, part),
    queryFn: ({ signal }) => getRequiredRpcClient().fetchReadingPart(text, part, signal),
    meta: { suppressGlobalError: true },
    staleTime: Infinity,
  });
}

export function foundInTextQueryOptions(resourceId: string, text: ReadingText, query: string) {
  return queryOptions({
    queryKey: queryKeys.foundInText(text.root, query),
    queryFn: query ? () => getRequiredRpcClient().findInText(resourceId, query) : skipToken,
    staleTime: Infinity,
    gcTime: 60_000,
  });
}

/**
 * Loads raw PDF bytes through the active RPC client (live Electron server or in-memory preview).
 * Uses a short `gcTime` (30s) so switching briefly to Artifact/Gallery doesn't re-parse the active
 * PDF, while closed multi-hundred-MB scanned books still release promptly from renderer RAM.
 */
export const PDF_FILE_GC_TIME_MS = 30_000;
export function pdfFileQueryOptions(
  resource: Resource | null,
  ready: boolean,
  clientOverride?: RpcClientLike | null,
) {
  const canFetch = Boolean(ready && resource);
  return queryOptions({
    queryKey: queryKeys.pdfFile(resource?.id, resource?.sha256),
    meta: { suppressGlobalError: true },
    queryFn: canFetch
      ? ({ signal }) => {
          if (!resource) {
            throw new Error(i18n._(msg`Missing file`));
          }
          return getRequiredRpcClient(clientOverride).fetchResourcePdf(resource.id, signal);
        }
      : skipToken,
    staleTime: PDF_FILE_GC_TIME_MS,
    gcTime: PDF_FILE_GC_TIME_MS,
  });
}
