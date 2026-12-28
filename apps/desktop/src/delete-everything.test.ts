import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  deleteData,
  deletedMessage,
  deleteMost,
  forgetDeletion,
  isDeletionNoted,
  languageOfNote,
  notDeletedMessage,
  noteDeletion,
  prepareNote,
} from './delete-everything.ts';

let dir: string;
let data: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fairuz-delete-'));
  data = join(dir, 'data');
  mkdirSync(join(data, 'library', 'originals'), { recursive: true });
  mkdirSync(join(data, 'browser'));
  writeFileSync(join(data, 'fairuz.sqlite'), '');
  writeFileSync(join(data, 'library', 'originals', 'book.pdf'), '');
});
const note = () => {
  prepareNote(data, 'en');
  noteDeletion(data);
};
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('deleting everything', () => {
  it('is noted with the language, which the data would have had', () => {
    expect(isDeletionNoted(data)).toBe(false);
    prepareNote(data, 'ar');
    // Until everything else is ready, it is none.
    expect(isDeletionNoted(data)).toBe(false);
    noteDeletion(data);
    expect([isDeletionNoted(data), languageOfNote(data)]).toEqual([true, 'ar']);
  });

  it('is not noted without having been prepared, or when that failed', () => {
    expect(() => noteDeletion(data)).toThrow();
    // A folder in its place stands for a disk that is full.
    mkdirSync(join(data, 'delete-everything.new'));
    expect(() => prepareNote(data, 'en')).toThrow();
    expect(isDeletionNoted(data)).toBe(false);
  });

  it('leaves alone what a new Fairuz has begun in the folder', async () => {
    note();
    const deleting = deleteData(data);
    // As soon as the note is gone, the folder is free again.
    while (isDeletionNoted(data)) await new Promise((resolve) => setImmediate(resolve));
    mkdirSync(data, { recursive: true });
    writeFileSync(join(data, 'fairuz.sqlite'), 'new');
    expect(await deleting).toBe(true);
    expect(readdirSync(data)).toEqual(['fairuz.sqlite']);
  });

  it('leaves nothing, and the note for as long as there is something left', async () => {
    note();
    await deleteMost(data);
    expect(readdirSync(data).toSorted()).toEqual(['browser', 'delete-everything']);
    expect(await deleteData(data)).toBe(true);
    expect(existsSync(data)).toBe(false);
    // Asked for once more, by a Fairuz that was started twice.
    expect(await deleteData(data)).toBe(true);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'keeps the note when something could not be deleted',
    async () => {
      vi.spyOn(console, 'error').mockReturnValue();
      note();
      chmodSync(join(data, 'library', 'originals'), 0o500);
      expect(await deleteData(data)).toBe(false);
      expect(readdirSync(data).toSorted()).toEqual(['delete-everything', 'library']);
      // They can leave it at that, and Fairuz opens again.
      await forgetDeletion(data);
      expect(isDeletionNoted(data)).toBe(false);
      chmodSync(join(data, 'library', 'originals'), 0o700);
      expect(await deleteData(data)).toBe(true);
    },
  );

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'does not take a folder that it cannot read for an empty one',
    async () => {
      vi.spyOn(console, 'error').mockReturnValue();
      chmodSync(data, 0o300);
      expect(await deleteData(data)).toBe(false);
      chmodSync(data, 0o700);
      expect(existsSync(join(data, 'fairuz.sqlite'))).toBe(true);
    },
  );

  it.skipIf(process.platform === 'win32')('does not go through links to folders', async () => {
    const theirs = join(dir, 'theirs');
    mkdirSync(theirs);
    writeFileSync(join(theirs, 'thesis.pdf'), '');
    symlinkSync(theirs, join(data, 'library', 'moved'));
    // The data folder itself is ours, wherever it was moved to.
    const link = join(dir, 'link');
    symlinkSync(data, link);
    expect(await deleteData(link)).toBe(true);
    expect(readdirSync(theirs)).toEqual(['thesis.pdf']);
    expect(existsSync(link)).toBe(false);
    expect(existsSync(data) ? readdirSync(data) : []).toEqual([]);
  });

  it('says how to remove Fairuz itself, each in its way', () => {
    const says = (packaging: Parameters<typeof deletedMessage>[1]) =>
      deletedMessage('en', packaging).detail;
    expect(says({ kind: 'appimage', path: '/home/sam/Fairuz.AppImage' })).toContain(
      '\n/home/sam/Fairuz.AppImage',
    );
    expect(says({ kind: 'deb' })).toContain('sudo apt remove fairuz');
    expect(says({ kind: 'nsis' })).toContain('under Apps');
    expect(says(null)).toBe('');
    const failed = notDeletedMessage('fr', '/home/sam/.config/Fairuz');
    expect(failed.buttons).toEqual(['Réessayer', 'Laisser le reste']);
    expect(failed.detail).toContain('\n/home/sam/.config/Fairuz');
  });
});
