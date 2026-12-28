import { IMAGE_PAGES_MAX } from '@fairuz/contracts';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { FileItem, PicturesItem } from '../lib/file-intake.ts';
import { addItem } from './add-item.ts';
import { queryKeys } from './query-keys.ts';

/** Stands in for the server: what it was sent, and what it still has. */
const server = vi.hoisted(() => ({
  sent: 0,
  kept: new Set<string>(),
  uploadFile: async (_file: Blob, signal?: AbortSignal) => {
    await Promise.resolve();
    signal?.throwIfAborted();
    const id = `up_${server.sent++}`;
    server.kept.add(id);
    return id;
  },
  discardUploads: async (ids: string[]) => ids.forEach((id) => server.kept.delete(id)),
  importImages: vi.fn(),
  importResource: vi.fn(),
}));
vi.mock('./use-workbench-data.ts', () => ({ getReadyRpcClient: () => server }));
vi.mock('../lib/picture-worker.ts', () => ({ PICTURES_AT_ONCE: 4 }));
vi.mock('../lib/pictures.ts', () => ({
  limitsFor: () => ({}),
  /** As many pages as the file says; none when it cannot be read. */
  picturePages: async (file: File) => {
    const count = Number(await file.text());
    if (!count) throw new Error('unreadable');
    return Array.from({ length: count }, () => ({ image: file, turns: 0 }));
  },
}));

const photos = (...pages: number[]): PicturesItem => ({
  kind: 'images',
  id: 'photos',
  title: 'Sheet',
  error: null,
  folders: [],
  separate: false,
  pictures: pages.map((count, i) => ({
    id: String(i),
    file: new File([String(count)], `${i}.png`),
    turns: 0,
  })),
});
const add = (item: PicturesItem | FileItem, options = {}) =>
  addItem(new QueryClient(), 'p', item, options);
const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('adding photos', () => {
  beforeEach(() => {
    server.sent = 0;
    server.kept.clear();
    server.importImages.mockReset().mockResolvedValue({ id: 'made' });
  });

  it('sends each page once, in order', async () => {
    await expect(add(photos(1, 2, 1))).resolves.toEqual({ id: 'made' });
    expect(server.sent).toBe(4);
    expect(server.importImages.mock.calls[0]?.[0].pages).toHaveLength(4);
  });

  it('refuses too many before it sends any, or as soon as tall ones make them too many', async () => {
    await expect(add(photos(...Array<number>(IMAGE_PAGES_MAX + 1).fill(1)))).rejects.toThrow(
      'more than 300 pages',
    );
    expect(server.sent).toBe(0);

    const tall = [2, 2, ...Array<number>(IMAGE_PAGES_MAX - 1).fill(1)];
    await expect(add(photos(...tall))).rejects.toThrow('more than 300 pages');
    await settled();
    expect(server.sent).toBeLessThan(10);
    expect(server.kept.size).toBe(0);
    expect(server.importImages).not.toHaveBeenCalled();
  });

  it('leaves nothing on the server when one cannot be read, or when it is stopped', async () => {
    await expect(add(photos(1, 3, 1, 1, 0, 1))).rejects.toMatchObject({
      notice: { code: 'image_unreadable', params: { page: 5 } },
    });
    await settled();
    expect(server.sent).toBeGreaterThan(0);
    expect(server.kept.size).toBe(0);

    const stop = new AbortController();
    const onPicture = () => stop.abort();
    await expect(
      add(photos(1, 1, 1, 1, 1, 1), { signal: stop.signal, onPicture }),
    ).rejects.toThrow();
    await settled();
    expect(server.kept.size).toBe(0);
    expect(server.importImages).not.toHaveBeenCalled();
  });
});

describe('adding a file', () => {
  const book = (name: string): FileItem => ({
    kind: 'pdf',
    id: name,
    title: 'Book',
    error: null,
    folders: ['Exams'],
    file: new File(['%PDF'], name),
  });
  const sent = () => server.importResource.mock.calls[0]?.[0] as Record<string, unknown>;

  beforeEach(() => {
    server.sent = 0;
    server.importResource.mockReset().mockResolvedValue({ id: 'made' });
    server.importImages.mockReset().mockResolvedValue({ id: 'made' });
    const onDisk = (file: File) => file.name !== 'from-a-zip.pdf';
    vi.stubGlobal('window', {
      fairuz: {
        giveFile: async (file: File) => (onDisk(file) ? 'file_1' : null),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('has a lost one with the same content read again, and leaves the others alone', async () => {
    const queryClient = new QueryClient();
    const lost = queryKeys.readingText('old', 'same');
    const others = [queryKeys.readingText('open', 'same'), queryKeys.readingText('x', 'other')];
    queryClient.setQueryData(lost, null);
    queryClient.setQueryData(others[0]!, { root: '/' });
    queryClient.setQueryData(others[1]!, null);
    server.importResource.mockResolvedValue({ id: 'made', sha256: 'same' });
    await addItem(queryClient, 'p', book('sets.pdf'));
    expect(queryClient.getQueryState(lost)?.isInvalidated).toBe(true);
    for (const key of others) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
  });

  it('names one on the disk by the id the shell gave for it', async () => {
    await add(book('book.pdf'));
    expect(sent()).toEqual({ projectId: 'p', title: 'Book', fileId: 'file_1' });
    expect(server.sent).toBe(0);
  });

  it('says that the learner wrote the title, when they did', async () => {
    await add({ ...book('book.pdf'), title: 'My book', titleIsOwn: true });
    expect(sent()).toEqual({
      projectId: 'p',
      title: 'My book',
      titleIsOwn: true,
      fileId: 'file_1',
    });
  });

  it('sends one that is not, with where it was', async () => {
    await add(book('from-a-zip.pdf'));
    expect(sent()).toMatchObject({
      uploadId: 'up_0',
      fileName: 'from-a-zip.pdf',
      cameFrom: 'Exams/from-a-zip.pdf',
    });
  });

  it('says where photos were by the first of them', async () => {
    await add(photos(1, 1));
    expect(server.importImages.mock.calls[0]?.[0]).toMatchObject({ fileId: 'file_1' });
    expect(server.importImages.mock.calls[0]?.[0]).not.toHaveProperty('cameFrom');
  });
});
