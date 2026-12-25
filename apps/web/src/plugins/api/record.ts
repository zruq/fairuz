import type {
  Highlight,
  HighlightFilter,
  HighlightWithText,
  Mistake,
  MistakePoint,
  NotePage,
  PageNames,
  TextFrom,
} from 'fairuz/next';
import {
  type Artifact,
  type AssessmentRunResult,
  comparePlaced,
  type Crop,
  dayOf,
  isByHeart,
  markdownToPlainText,
  type Mistake as SavedMistake,
  type MistakePoint as SavedPoint,
  type MistakeRecall,
  type NotePage as SavedNote,
  type ReadPagesState,
  type Resource,
} from '@fairuz/contracts';
import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useToday } from '../../lib/day-format.ts';
import { noteDisplayTitle } from '../../lib/default-titles.ts';
import { buildCropImageUrl } from '../../lib/rpc-client.ts';
import { useMistakeDrafts } from '../../state/mistake-drafts.ts';
import { saveUnsavedNotes } from '../../state/note-saving.ts';
import {
  artifactsQueryOptions,
  mistakesQueryOptions,
  notePagesQueryOptions,
  quizRunQueryOptions,
  type ReadPlaces,
  readPagesQueryOptions,
  readPlacesQueryOptions,
  resourceCropsQueryOptions,
} from '../../state/query-options.ts';
import {
  getReadyRpcClient,
  useArtifactsData,
  useMistakesData,
  useNotePagesData,
  useResourcesData,
  useRpcReady,
} from '../../state/use-workbench-data.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { filesNow, pageNamesOf, useLabels } from './files.ts';
import { findFile } from './going.ts';
import { theApp } from './the-app.ts';

/**
 * What the learner marked, wrote and got wrong, for plugins to read. It is all made of what the
 * window has already, so it changes with that.
 */

const BEGINS_CHARS = 200;
/** The words that go along with an exact place, as for a passage that was selected. */
const PLACE_CHARS = 2_000;

/** Never half of a letter that takes up two, such as 𝑥. */
const firstOf = (text: string, chars: number): string =>
  text.slice(0, chars).replace(/[\uD800-\uDBFF]$/, '');

const beginningOf = (text: string): string =>
  firstOf(text.replace(/\s+/g, ' ').trim(), BEGINS_CHARS);

// ─── Highlights ─────────────────────────────────────────────────────────────────────────────────

interface FileRecord {
  file: Resource;
  crops: readonly Crop[];
  /** What was read from the pictures of its pages, of those with highlights. */
  read: ReadonlyMap<number, ReadPlaces | null | undefined>;
}

/** The pages with highlights that were read from their picture. */
function readPagesWith(crops: readonly Crop[], state: ReadPagesState | undefined): number[] {
  const read = new Set(state?.pageNums);
  const marked = new Set(crops.filter(isTheirs).map(({ pageNum }) => pageNum));
  return [...marked].filter((page) => read.has(page));
}

/** Whether one is for the most part on the other, along a line or down the page. */
const isOver = (aStart: number, aSize: number, bStart: number, bSize: number): boolean =>
  Math.min(aStart + aSize, bStart + bSize) - Math.max(aStart, bStart) >= Math.min(aSize, bSize) / 2;

/** Goes by where it is: a page can have a text of its own, and pictures that were read beside it. */
function textFrom({ extractedText, pageNum, spot }: Crop, read: FileRecord['read']): TextFrom {
  if (!extractedText.trim()) return 'none';
  if (!read.has(pageNum) || spot.in === 'text') return 'file';
  const page = read.get(pageNum);
  // Not known yet, or for good: then it can be wrong.
  if (!page?.adds) return 'picture';
  const boxes = spot.boxes.length > 0 ? spot.boxes : [spot.bbox];
  const isOnRead = boxes.some((box) =>
    page.places.some(
      (word) =>
        isOver(box.x, box.width, word.x, word.width) &&
        isOver(box.y, box.height, word.y, word.height),
    ),
  );
  return isOnRead ? 'picture' : 'file';
}

const isTheirs = ({ byTutor, onlyAsked }: Crop): boolean => !byTutor && !onlyAsked;

/** With the crop that each is, for what else is asked of it. */
function highlightsIn(
  files: readonly FileRecord[],
  notes: readonly SavedNote[],
  pageName: PageNames,
): { crop: Crop; highlight: Highlight }[] {
  const noteOn = new Map(notes.flatMap(({ id, anchor }) => (anchor ? [[anchor.cropId, id]] : [])));
  return files.flatMap(({ file, crops, read }) =>
    crops
      .filter(isTheirs)
      .toSorted((a, b) => comparePlaced(a, b) || a.createdAt.localeCompare(b.createdAt))
      .map((crop) => {
        const { id, pageNum: page, spot, extractedText, captureKind, createdAt } = crop;
        const highlight = {
          id,
          fileId: file.id,
          page,
          pageName: pageName(file.id, page) ?? String(page),
          // The window goes on with its own, whatever a plugin does with this one.
          place: { spot: structuredClone(spot), words: firstOf(extractedText, PLACE_CHARS) },
          isArea: captureKind === 'crop',
          begins: beginningOf(extractedText),
          textFrom: textFrom(crop, read),
          noteId: noteOn.get(id) ?? null,
          createdAt,
        };
        return { crop, highlight };
      }),
  );
}

export function useHighlights(
  projectId: string,
  { fileId }: HighlightFilter = {},
): readonly Highlight[] | undefined {
  const ready = useRpcReady();
  const { resources, isReady } = useResourcesData(projectId);
  const { notePages, isReady: hasNotes } = useNotePagesData(projectId);
  const files = useMemo(
    () => resources.filter(({ id }) => fileId === undefined || id === fileId),
    [resources, fileId],
  );
  const crops = useQueries({
    queries: files.map(({ id }) => resourceCropsQueryOptions(projectId, id, ready)),
    combine: (all) => (all.every(({ data }) => data) ? all.map(({ data }) => data!) : null),
  });
  const states = useQueries({
    queries: files.map((file) => readPagesQueryOptions(file, ready)),
    // Not to know it is no reason to show nothing.
    combine: (all) => (all.some(({ isPending }) => isPending) ? null : all.map(({ data }) => data)),
  });
  const readPages = useMemo(
    () =>
      files.flatMap((file, i) =>
        readPagesWith(crops?.[i] ?? [], states?.[i]).map((page) => ({ file, page })),
      ),
    [files, crops, states],
  );
  const places = useQueries({
    queries: readPages.map(({ file, page }) => readPlacesQueryOptions(file, page, ready)),
    combine: (all) => all.map(({ data }) => data),
  });
  const labels = useLabels(files);
  return useMemo(() => {
    if (!isReady || !hasNotes || !crops || !states) return undefined;
    const records = files.map((file, i) => ({
      file,
      crops: crops[i] ?? [],
      read: new Map(
        readPages.flatMap((one, at) => (one.file === file ? [[one.page, places[at]]] : [])),
      ),
    }));
    return highlightsIn(records, notePages, pageNamesOf(files, labels)).map((one) => one.highlight);
  }, [isReady, hasNotes, files, crops, states, readPages, places, labels, notePages]);
}

const fresh = { staleTime: 0 } as const;

async function highlightsNow(projectId: string, { fileId }: HighlightFilter = {}) {
  const { queryClient } = theApp();
  const all = await filesNow(projectId);
  const [notes, ...records] = await Promise.all([
    queryClient.fetchQuery({ ...notePagesQueryOptions(projectId, true), ...fresh }),
    ...all.files
      .filter(({ id }) => fileId === undefined || id === fileId)
      .map(async (file): Promise<FileRecord> => {
        const [crops, state] = await Promise.all([
          queryClient.fetchQuery({
            ...resourceCropsQueryOptions(projectId, file.id, true),
            ...fresh,
          }),
          queryClient
            .fetchQuery({ ...readPagesQueryOptions(file, true), ...fresh })
            .catch(() => undefined),
        ]);
        const read = await Promise.all(
          readPagesWith(crops, state).map(async (page) => {
            const options = readPlacesQueryOptions(file, page, true);
            return [page, await queryClient.fetchQuery(options).catch(() => undefined)] as const;
          }),
        );
        return { file, crops, read: new Map(read) };
      }),
  ]);
  return highlightsIn(records, notes, pageNamesOf(all.files, all.labels));
}

export const getHighlights = async (
  projectId: string,
  filter?: HighlightFilter,
): Promise<readonly Highlight[]> =>
  (await highlightsNow(projectId, filter)).map(({ highlight }) => highlight);

export async function getHighlightsWithText(
  projectId: string,
  { ids, ...filter }: HighlightFilter & { ids?: readonly string[] } = {},
): Promise<readonly HighlightWithText[]> {
  const all = await highlightsNow(projectId, filter);
  return all
    .filter(({ highlight }) => !ids || ids.includes(highlight.id))
    .map(({ crop, highlight }) => ({
      ...highlight,
      text: (crop.written ?? crop.extractedText).trim(),
    }));
}

export async function getHighlightPicture({
  id,
  fileId,
}: Pick<Highlight, 'id' | 'fileId'>): Promise<Blob | null> {
  const file = await findFile(fileId);
  if (!file) return null;
  const all = await highlightsNow(file.projectId, { fileId });
  const crop = all.find(({ highlight }) => highlight.id === id)?.crop;
  const { connection } = workbenchStore.getState();
  if (!crop?.imagePath || connection.status !== 'connected') return null;
  const answer = await fetch(buildCropImageUrl(connection.bootstrap, crop));
  return answer.ok ? answer.blob() : null;
}

// ─── Notes ──────────────────────────────────────────────────────────────────────────────────────

const noteForPlugin = (note: SavedNote, pageName: PageNames): NotePage => {
  const { id, anchor, excerpt, updatedAt } = note;
  return {
    id,
    title: noteDisplayTitle(note),
    begins: beginningOf(markdownToPlainText(excerpt)),
    highlightId: anchor?.cropId ?? null,
    fileId: anchor?.resourceId ?? null,
    page: anchor?.pageNum ?? null,
    pageName: anchor && (pageName(anchor.resourceId, anchor.pageNum) ?? String(anchor.pageNum)),
    updatedAt,
  };
};

const lastFirst = (notes: readonly SavedNote[], pageName: PageNames): NotePage[] =>
  notes
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((note) => noteForPlugin(note, pageName));

export function useNotePages(projectId: string): readonly NotePage[] | undefined {
  const { query } = useNotePagesData(projectId);
  const { data } = query;
  const { resources, isReady } = useResourcesData(projectId);
  const labels = useLabels(resources);
  return useMemo(
    () => (data && isReady ? lastFirst(data, pageNamesOf(resources, labels)) : undefined),
    [data, isReady, resources, labels],
  );
}

export async function getNotePages(projectId: string): Promise<readonly NotePage[]> {
  const { queryClient } = theApp();
  const [notes, { files, labels }] = await Promise.all([
    queryClient.fetchQuery({ ...notePagesQueryOptions(projectId, true), ...fresh }),
    filesNow(projectId),
  ]);
  return lastFirst(notes, pageNamesOf(files, labels));
}

export async function getNotePagesWithText(
  projectId: string,
  { ids }: { ids?: readonly string[] } = {},
): Promise<readonly (NotePage & { text: string })[]> {
  // What is written now is saved in a pause, and so is the first word of a note on a highlight.
  await saveUnsavedNotes();
  const [notes, saved] = await Promise.all([
    getNotePages(projectId),
    getReadyRpcClient().getNoteTexts(projectId, ids),
  ]);
  const texts = new Map(saved.map(({ id, markdown }) => [id, markdown]));
  return notes.flatMap((note) => {
    const text = texts.get(note.id);
    return text === undefined ? [] : [{ ...note, text }];
  });
}

// ─── Mistakes ───────────────────────────────────────────────────────────────────────────────────

/** Whether the page of a mistake shows what holds in place of this, or has them find it first. */
function isOnItsPage(
  point: SavedPoint,
  { id, payload: { check } }: MistakePage,
  { today, drafts }: Pick<MistakeRecord, 'today' | 'drafts'>,
): boolean {
  if (isByHeart(point)) {
    // It is asked anew each day, and when they try again.
    const last = point.tries.at(-1);
    const isTried = last !== undefined && dayOf(new Date(last.at)) >= today;
    return isTried && !(`${id}/${point.id}` in drafts);
  }
  // While they write, or their words are looked at. Then what is left is for them to find first.
  if (id in drafts || check?.status === 'pending') return false;
  const isLeft = check !== null && !(check.status === 'done' && check.isUnderstood);
  return !isLeft || point.clearedAt !== null;
}

function pointForPlugin(point: SavedPoint, canShow: boolean, pageName: PageNames): MistakePoint {
  const { id, said, right, clearedAt, recall } = point;
  return {
    id,
    // Beside something by heart its page never has this.
    said: canShow || !recall ? (said.at(-1)?.words ?? null) : null,
    right: canShow ? right : null,
    isCleared: clearedAt !== null,
    byHeart: recall && {
      question: recall.ask,
      answer: canShow ? recall.answer : null,
      also: canShow ? [...recall.also] : [],
      at: canShow ? placeForPlugin(recall.place, pageName) : null,
    },
  };
}

function placeForPlugin(place: MistakeRecall['place'], pageName: PageNames) {
  const name = place && pageName(place.resourceId, place.pageNum);
  if (!name) return null;
  return { fileId: place.resourceId, page: place.pageNum, pageName: name, place: place.words };
}

type MistakePage = Extract<Artifact, { primitive: 'mistake' }>;

interface MistakeRecord {
  mistakes: readonly SavedMistake[];
  artifacts: readonly Artifact[];
  /** By the id of a quiz about a mistake. Without one, nobody knows whether it was handed in. */
  runs: ReadonlyMap<string, AssessmentRunResult | null>;
  today: string;
  /** What they are writing on the pages of mistakes. */
  drafts: Readonly<Record<string, unknown>>;
  pageName: PageNames;
}

function mistakesIn(record: MistakeRecord): Mistake[] {
  const { mistakes, artifacts, runs, pageName } = record;
  return mistakes
    .filter(({ resolved }) => !resolved)
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap(({ id, artifactId, topic, createdAt }) => {
      const page = artifacts.find((one) => one.id === artifactId);
      if (page?.primitive !== 'mistake') return [];
      // Nothing gives an answer away before it is in, also one of a quiz not begun yet.
      const isAsked = quizzesAbout([id], artifacts).some(
        (quiz) => runs.get(quiz)?.run?.status !== 'submitted',
      );
      return [
        {
          id: artifactId,
          title: topic,
          createdAt,
          points: page.payload.points.map((point) =>
            pointForPlugin(point, !isAsked || isOnItsPage(point, page, record), pageName),
          ),
        },
      ];
    });
}

const quizzesAbout = (mistakeIds: readonly string[], artifacts: readonly Artifact[]): string[] =>
  artifacts.flatMap(({ id, primitive, payload }) =>
    primitive === 'assessment' && payload.mistakeId && mistakeIds.includes(payload.mistakeId)
      ? [id]
      : [],
  );

const openIds = (mistakes: readonly SavedMistake[]) =>
  mistakes.flatMap(({ id, resolved }) => (resolved ? [] : [id]));

export function useMistakes(projectId: string): readonly Mistake[] | undefined {
  const ready = useRpcReady();
  const today = useToday();
  const drafts = useMistakeDrafts();
  const { query } = useMistakesData(projectId);
  const { artifacts, isReady } = useArtifactsData(projectId);
  const { resources, isReady: hasFiles } = useResourcesData(projectId);
  const labels = useLabels(resources);
  const mistakes = query.data;
  const quizzes = useMemo(
    () => quizzesAbout(openIds(mistakes ?? []), artifacts),
    [mistakes, artifacts],
  );
  const runs = useQueries({
    queries: quizzes.map((id) => quizRunQueryOptions(projectId, id, ready)),
    combine: (all) => all.map(({ data }) => data ?? null),
  });
  return useMemo(() => {
    if (!mistakes || !isReady || !hasFiles) return undefined;
    return mistakesIn({
      mistakes,
      artifacts,
      runs: new Map(quizzes.map((id, i) => [id, runs[i] ?? null])),
      today,
      drafts,
      pageName: pageNamesOf(resources, labels),
    });
  }, [mistakes, artifacts, isReady, resources, hasFiles, labels, quizzes, runs, today, drafts]);
}

export async function getMistakes(projectId: string): Promise<readonly Mistake[]> {
  const { queryClient } = theApp();
  const [mistakes, artifacts, { files, labels }] = await Promise.all([
    queryClient.fetchQuery({ ...mistakesQueryOptions(projectId, true), ...fresh }),
    queryClient.fetchQuery({ ...artifactsQueryOptions(projectId, true), ...fresh }),
    filesNow(projectId),
  ]);
  const runs = await Promise.all(
    quizzesAbout(openIds(mistakes), artifacts).map(
      async (id) =>
        [
          id,
          // One that can't be read counts as not handed in. Past the query of the app, which says
          // what went wrong.
          await getReadyRpcClient()
            .getCurrentQuizRun({ projectId, artifactId: id })
            .catch(() => null),
        ] as const,
    ),
  );
  return mistakesIn({
    mistakes,
    artifacts,
    runs: new Map(runs),
    today: dayOf(new Date()),
    drafts: useMistakeDrafts.getState(),
    pageName: pageNamesOf(files, labels),
  });
}
