import { msg, ph } from '@lingui/core/macro';
import { IMAGE_PAGES_MAX, type Resource, serverMessage } from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { i18n } from '../i18n/i18n.ts';
import type { FileItem, IntakeItem, PicturesItem } from '../lib/file-intake.ts';
import { photosTitle } from '../lib/photos-title.ts';
import { PICTURES_AT_ONCE } from '../lib/picture-worker.ts';
import { limitsFor, picturePages } from '../lib/pictures.ts';
import { giveFile, wholeFile } from './give-file.ts';
import type { RpcClientLike } from './workbench-store.ts';
import { RpcError } from '../lib/server-messages.ts';
import { queryKeys } from './query-keys.ts';
import { getReadyRpcClient } from './use-workbench-data.ts';

export interface AddItemOptions {
  signal?: AbortSignal;
  /** A photo of the document is on its way. */
  onPicture?: () => void;
}

/**
 * Where a file was that is not on the disk itself, for the tutor: folders say what a file with
 * a poor name is for. The server finds out itself for one that is.
 */
const cameFrom = ({ folders }: FileItem | PicturesItem, file: File): string =>
  [...folders, file.name].join('/');

/** None when it is empty: the server finds one. */
function titleOf({ title, titleIsOwn }: IntakeItem) {
  const written = title.trim();
  return written ? { title: written, ...(titleIsOwn ? { titleIsOwn } : {}) } : {};
}

/** Makes a document of it, at the top of the project's files. */
export async function addItem(
  queryClient: QueryClient,
  projectId: string,
  item: IntakeItem,
  options: AddItemOptions = {},
): Promise<Resource> {
  const resource = await send(projectId, item, options);
  queryClient.setQueryData<Resource[]>(queryKeys.resources(projectId), (prev) => [
    resource,
    ...(prev ?? []).filter((other) => other.id !== resource.id),
  ]);
  readLostAgain(queryClient, resource.sha256);
  return resource;
}

/** The server keeps one copy of what is in a file, so a lost one is back once it was added again. */
function readLostAgain(queryClient: QueryClient, sha256: string): void {
  void queryClient.invalidateQueries({
    predicate: ({ queryKey: [what, , content], state }) =>
      (what === 'readingText' || what === 'pdfFile') && content === sha256 && !state.data,
  });
}

/** Why it was not added, for the learner. */
export function whyNotAdded(err: unknown): string {
  return err instanceof Error ? err.message : notAdded();
}

const notAdded = () => i18n._(msg`This could not be added. Try again.`);

function send(projectId: string, item: IntakeItem, options: AddItemOptions): Promise<Resource> {
  if (item.kind === 'images') return sendPictures(projectId, item, options);
  if (item.kind !== 'web') return sendFile(projectId, item, options);
  return getReadyRpcClient().importWebPage({
    projectId,
    address: item.address,
    ...titleOf(item),
  });
}

async function sendFile(
  projectId: string,
  item: FileItem,
  options: AddItemOptions,
): Promise<Resource> {
  const fileId = await giveFile(item.file);
  return getReadyRpcClient().importResource({
    projectId,
    ...titleOf(item),
    ...(fileId ? { fileId } : await uploadOf(item, options)),
  });
}

/** What is in a file whose place the server cannot be told. */
async function uploadOf(item: FileItem, { signal }: AddItemOptions) {
  const file = await wholeFile(item.file);
  if (!file) throw new Error(notAdded());
  const uploadId = await getReadyRpcClient().uploadFile(file, signal);
  return { uploadId, fileName: file.name, cameFrom: cameFrom(item, file) };
}

async function sendPictures(
  projectId: string,
  item: PicturesItem,
  options: AddItemOptions,
): Promise<Resource> {
  const client = getReadyRpcClient();
  const uploaded: string[] = [];
  let hasFailed = false;
  /** They can be hundreds of megabytes. If this fails too, the server removes them in a day. */
  const discard = (ids: string[]) => void client.discardUploads(ids).catch(() => {});
  try {
    const pages = await uploadPictures(client, item, options, (id) => {
      // Others are still on their way when one fails.
      if (hasFailed) discard([id]);
      else uploaded.push(id);
    });
    options.signal?.throwIfAborted();
    return await importPictures(client, projectId, item, pages);
  } catch (err) {
    hasFailed = true;
    if (uploaded.length > 0) discard(uploaded);
    throw err;
  }
}

/** The pages each picture makes: a tall screenshot is several. */
type PicturePages = Array<Array<{ uploadId: string; turns: number }>>;

const unreadable = (picture: number, reason: unknown) =>
  new RpcError(serverMessage('image_unreadable', { page: picture + 1 }, String(reason)));

async function uploadPictures(
  client: RpcClientLike,
  { pictures }: PicturesItem,
  { signal, onPicture }: AddItemOptions,
  onUpload: (uploadId: string) => void,
): Promise<PicturePages> {
  /** How many pages there will be at least, with one for each picture not yet looked at. */
  let pageCount = pictures.length;
  const checkPageCount = () => {
    if (pageCount <= IMAGE_PAGES_MAX) return;
    throw new Error(
      i18n._(
        msg`This makes more than ${ph({ max: IMAGE_PAGES_MAX })} pages. Split the photos in two.`,
      ),
    );
  };
  checkPageCount();
  const limits = limitsFor(pictures.map((picture) => picture.file));
  const pages: PicturePages = [];
  await forEachOf(pictures, PICTURES_AT_ONCE, async ({ file, turns }, index) => {
    signal?.throwIfAborted();
    const prepared = await picturePages(file, turns, limits).catch((err: unknown) => {
      throw unreadable(index, err);
    });
    pageCount += prepared.length - 1;
    checkPageCount();
    const sent: PicturePages[number] = [];
    for (const page of prepared) {
      const uploadId = await client.uploadFile(page.image, signal);
      onUpload(uploadId);
      sent.push({ uploadId, turns: page.turns });
    }
    pages[index] = sent;
    onPicture?.();
  });
  return pages;
}

async function importPictures(
  client: RpcClientLike,
  projectId: string,
  item: PicturesItem,
  pages: PicturePages,
): Promise<Resource> {
  const [first] = item.pictures;
  const fileId = first && (await giveFile(first.file));
  try {
    return await client.importImages({
      projectId,
      title: photosTitle(first?.file.lastModified ?? Date.now()),
      ...titleOf(item),
      ...(fileId ? { fileId } : { cameFrom: first && cameFrom(item, first.file) }),
      pages: pages.flat(),
    });
  } catch (err) {
    // The server counts pages, and a tall screenshot is several.
    const page = err instanceof RpcError ? err.notice.params['page'] : undefined;
    if (typeof page !== 'number') throw err;
    const owners = pages.flatMap((own, index) => own.map(() => index));
    throw unreadable(owners[page - 1] ?? 0, err);
  }
}

/** Runs `task` for each item, a few at a time, and stops at the first that fails. */
async function forEachOf<T>(
  items: readonly T[],
  atOnce: number,
  task: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  let failed = false;
  const work = async () => {
    while (next < items.length && !failed) {
      const index = next++;
      try {
        await task(items[index]!, index);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: atOnce }, work));
}
