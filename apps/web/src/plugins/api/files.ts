import type { Chapter, PlaceOnPage, ProjectFile } from 'fairuz';
import type { PageNames, PageText } from 'fairuz/next';
import {
  hasOwnText,
  MAX_PAGE_TEXTS,
  type Resource,
  type TutorMarkInput,
  TutorMarkInputSchema,
} from '@fairuz/contracts';
import { skipToken, useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { nameOfPage } from '../../lib/page-names.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { pageLabelsQueryOptions, resourcesQueryOptions } from '../../state/query-options.ts';
import { queryKeys } from '../../state/query-keys.ts';
import {
  getReadyRpcClient,
  usePdfPageLabels,
  useResourcesData,
  useRpcReady,
} from '../../state/use-workbench-data.ts';
import { findTab, getProjectTabs, tabKey, useProjectTabs } from '../../state/workbench-tabs.ts';
import { shownAt } from '../items/place-on-page.ts';
import { theApp } from './the-app.ts';

/** The files of a project for plugins: what they are called, and where the learner is in them. */

/** None before anything was open in a project. */
type Tabs = ReturnType<typeof getProjectTabs>;

const openPage = (tabs: Tabs, id: string) =>
  tabs && findTab(tabs, tabKey({ kind: 'pdf', id }))?.tab.page;

function fileForPlugin(
  { id, projectId, title, kind, pageCount, lastPage }: Resource,
  tabs: Tabs,
  labels: readonly string[] | undefined,
): ProjectFile {
  // The list of files does not hear of every page that is turned.
  const page = openPage(tabs, id) ?? lastPage ?? null;
  const pageName = page === null ? null : nameIn({ kind, pageCount }, labels, page);
  return { id, projectId, title, page, pageName };
}

/** By the number that is printed there, when the labels of the file are known and it has one. */
const nameIn = (
  { kind, pageCount }: Pick<Resource, 'kind' | 'pageCount'>,
  labels: readonly string[] | null | undefined,
  page: number,
): string => nameOfPage(labels ?? [], page, hasOwnText(kind) ? pageCount : undefined);

/** `labels` in the order of `files`. */
export const pageNamesOf =
  (files: readonly Resource[], labels: readonly (readonly string[] | undefined)[]): PageNames =>
  (fileId, page) => {
    const at = files.findIndex(({ id }) => id === fileId);
    const file = files[at];
    const isThere = Number.isInteger(page) && page > 0 && page <= (file?.pageCount ?? page);
    return file && isThere ? nameIn(file, labels[at], page) : null;
  };

export function useLabels(files: readonly Resource[]) {
  const ready = useRpcReady();
  return useQueries({
    queries: files.map((file) => pageLabelsQueryOptions(file, ready)),
    combine: (results) => results.map(({ data }) => data),
  });
}

/** With their labels, which a file that can't be read has none of. */
export async function filesNow(projectId: string) {
  const { queryClient } = theApp();
  const files = await queryClient.fetchQuery({
    ...resourcesQueryOptions(projectId, true),
    staleTime: 0,
  });
  const labels = await Promise.all(
    files.map((file) =>
      queryClient.fetchQuery(pageLabelsQueryOptions(file, true)).catch(() => undefined),
    ),
  );
  return { files, labels };
}

export function usePageNames(projectId: string): PageNames | undefined {
  const { resources, isReady } = useResourcesData(projectId);
  const labels = useLabels(resources);
  return useMemo(
    () => (isReady ? pageNamesOf(resources, labels) : undefined),
    [isReady, resources, labels],
  );
}

export async function getPageNames(projectId: string): Promise<PageNames> {
  const { files, labels } = await filesNow(projectId);
  return pageNamesOf(files, labels);
}

export function useFiles(projectId: string): readonly ProjectFile[] {
  const { resources, query } = useResourcesData(projectId);
  const tabs = useProjectTabs(projectId);
  const labels = useLabels(resources);
  // Once one is closed, only the list says where in it they were.
  const open = resources.flatMap(({ id }) => (openPage(tabs, id) ? [id] : [])).join(' ');
  const { refetch } = query;
  useEffect(() => {
    void refetch();
  }, [open, refetch]);
  return useMemo(
    () => resources.map((file, i) => fileForPlugin(file, tabs, labels[i])),
    [resources, tabs, labels],
  );
}

export async function getFiles(projectId: string): Promise<readonly ProjectFile[]> {
  const { files, labels } = await filesNow(projectId);
  const tabs = getProjectTabs(projectId);
  return files.map((file, i) => fileForPlugin(file, tabs, labels[i]));
}

const NO_CONTENTS: readonly Chapter[] = [];

/** Apart from the files, which change with each page that is turned. */
export function useContents(projectId: string, fileId: string | undefined): readonly Chapter[] {
  const { resources } = useResourcesData(projectId);
  const labels = usePdfPageLabels(projectId, fileId ?? '');
  const file = resources.find(({ id }) => id === fileId);
  return useMemo(() => {
    if (!file || file.toc.length === 0) return NO_CONTENTS;
    return file.toc
      .map(({ title, pageNum, level }) => ({
        title,
        page: pageNum,
        pageName: nameIn(file, labels, pageNum),
        level,
      }))
      .toSorted((a, b) => a.page - b.page);
  }, [file, labels]);
}

export function useOpenedPages(fileId: string | undefined): ReadonlySet<number> | undefined {
  const ready = useRpcReady();
  const { data } = useQuery({
    queryKey: queryKeys.openedPages(fileId),
    queryFn: ready && fileId ? () => getReadyRpcClient().getOpenedPages(fileId) : skipToken,
    // A page that was just left is among them.
    staleTime: 0,
    meta: { suppressGlobalError: true },
  });
  return useMemo(() => data && new Set(data), [data]);
}

/** What the app says can have the path of the file on their computer, which is no plugin's to pass on. */
function withoutPath(err: unknown): never {
  throw err instanceof RpcError ? new Error(`The file can't be read: ${err.notice.code}.`) : err;
}

export async function getPageTexts(
  fileId: string,
  pages: readonly number[],
): Promise<readonly (PageText | null)[]> {
  if (pages.length > MAX_PAGE_TEXTS) {
    throw new Error(`getPageTexts gives up to ${MAX_PAGE_TEXTS} pages at once.`);
  }
  // One that is no page would have the server refuse all of them.
  const isPage = (page: number) => Number.isInteger(page) && page > 0;
  const texts = await getReadyRpcClient()
    .getPageTexts(fileId, pages.filter(isPage))
    .catch(withoutPath);
  return pages.map((page) => (isPage(page) ? texts.shift()! : null));
}

const NO_PLACE =
  'This names no place on a page: it takes words, a picture by its number, or an area with a width and a height, in numbers from 0 to 1.';

export async function checkPassages(
  fileId: string,
  passages: readonly { page: number; passage: PlaceOnPage }[],
): Promise<(string | null)[]> {
  // One that is none would have the server refuse all of them.
  const marks = passages.map(
    ({ page, passage }): TutorMarkInput | null =>
      TutorMarkInputSchema.safeParse({ ...shownAt(passage), pageNum: page }).data ?? null,
  );
  const problems = await getReadyRpcClient()
    .checkPassages(
      fileId,
      marks.filter((mark) => mark !== null),
    )
    .catch(withoutPath);
  return marks.map((mark) => (mark ? problems.shift()! : NO_PLACE));
}
