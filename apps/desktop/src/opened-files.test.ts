import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { OpenedFiles, serveOpenedFiles, splitArguments } from './opened-files.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fairuz-opened-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const NAMES = [
  'a book.pdf',
  'كتاب الجبر.pdf',
  'C# in depth, 100%.epub',
  '50%25 off.pdf',
  "it's “new” & more.pdf",
  'فيروز #1؟.epub',
];

describe('splitArguments', () => {
  it('knows a file by its path, its address and its name in the folder it was started in', () => {
    for (const name of NAMES) {
      const path = join(dir, name);
      expect(splitArguments([path]).files).toEqual([path]);
      expect(splitArguments([pathToFileURL(path).href]).files).toEqual([path]);
      expect(splitArguments([name]).files).toEqual([resolve(name)]);
      expect(splitArguments([`../${name}`]).files).toEqual([resolve('..', name)]);
    }
  });

  it('tells switches from files, which can begin like one after --', () => {
    const args = ['--no-plugins', 'one.pdf', '-v', '--lang=fr', '', '--', '-notes.pdf', '--x.epub'];
    expect(splitArguments(args)).toEqual({
      files: ['one.pdf', '-notes.pdf', '--x.epub'].map((name) => resolve(name)),
      others: ['--no-plugins', '-v', '--lang=fr'],
    });
    expect(splitArguments(['./-notes.pdf']).files).toEqual([resolve('-notes.pdf')]);
  });

  it('does not take the folder of the app in a checkout for a file', () => {
    const args = ['--ozone-platform=wayland', '.', 'one.pdf'];
    expect(splitArguments(args, { hasAppPath: true })).toEqual({
      files: [resolve('one.pdf')],
      others: ['--ozone-platform=wayland', '.'],
    });
  });

  it('keeps what is nowhere on this computer, so that the learner is told', () => {
    const args = ['https://example.com/a.pdf', 'file:///bad%ZZ.pdf', 'smb://server/share/b.pdf'];
    expect(splitArguments(args).files).toEqual(args);
  });
});

describe('OpenedFiles', () => {
  const make = () => {
    const onMore = vi.fn();
    const files = new OpenedFiles({ keptPath: join(dir, 'kept'), onMore });
    return { files, onMore };
  };
  const names = async (files: OpenedFiles) => (await files.list()).map(({ name }) => name);

  it('gives the window names and ids, and says what cannot be read', async () => {
    const { files, onMore } = make();
    writeFileSync(join(dir, 'one.pdf'), '%PDF');
    writeFileSync(join(dir, 'a scan'), '\n%PDF-1.7\n');
    mkdirSync(join(dir, 'folder.pdf'));
    files.add(['one.pdf', 'a scan', 'folder.pdf', 'gone.pdf'].map((name) => join(dir, name)));
    expect(onMore).toHaveBeenCalledTimes(1);
    const listed = await files.list();
    expect(listed.map(({ name, type, problem }) => [name, type, problem])).toEqual([
      ['one.pdf', '', null],
      ['a scan', 'application/pdf', null],
      ['folder.pdf', '', 'folder'],
      ['gone.pdf', '', 'unreadable'],
    ]);
    expect(JSON.stringify(listed)).not.toContain(dir);
    // A folder and what is not there are not read at all.
    expect(await Promise.all(listed.map(({ id }) => files.addressOf(id)))).toEqual([
      expect.stringMatching(/^fairuz:/u),
      expect.stringMatching(/^fairuz:/u),
      null,
      null,
    ]);
  });

  it('gives what is in one at an address that works once', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { files } = make();
    const path = join(dir, 'كتاب #1, 100%.pdf');
    writeFileSync(path, '%PDF');
    files.add([path]);
    const [file] = await files.list();
    const fetched: string[] = [];
    const get = (address: string) =>
      files.respond(address, async (url) => {
        fetched.push(url);
        return new Response(readFileSync(new URL(url)));
      });
    const address = (await files.addressOf(file!.id))!;
    expect(address).not.toContain(file!.id);
    expect(await (await get(address))!.text()).toBe('%PDF');
    expect((await get(address))!.status).toBe(404);
    for (const other of [file!.id, path, `../${path}`, encodeURIComponent(path), '']) {
      expect((await get(`fairuz://app/opened-files/${other}`))!.status).toBe(404);
    }
    expect(await get('fairuz://app/index.html')).toBeNull();
    expect(fetched).toEqual([pathToFileURL(path).href]);
    // It can be gone by then.
    const later = (await files.addressOf(file!.id))!;
    rmSync(path);
    expect((await get(later))!.status).toBe(404);
    error.mockRestore();
  });

  it('does not wait twice for one file, and takes only lists of paths', async () => {
    const { files, onMore } = make();
    const path = join(dir, 'one.pdf');
    files.add([path, path]);
    files.add([path]);
    for (const odd of [undefined, null, 'one.pdf', { files: [path] }, [7, null, '']])
      files.add(odd);
    expect(onMore).toHaveBeenCalledTimes(1);
    expect(await names(files)).toEqual(['one.pdf']);
  });

  it('forgets those that were dealt with, but can still give one that is tried again', async () => {
    const { files } = make();
    files.add([join(dir, 'one.pdf'), join(dir, 'two.pdf')]);
    const [one] = await files.list();
    files.settle([one!.id]);
    expect(await names(files)).toEqual(['two.pdf']);
    expect(files.pathOf(one!.id)).toBe(join(dir, 'one.pdf'));
    // Opened again later, it is asked about again.
    files.add([join(dir, 'one.pdf')]);
    expect(await names(files)).toEqual(['two.pdf', 'one.pdf']);
  });

  it('adds to what the last run left when this one did not get to it', async () => {
    make().files.takeKept();
    const { files: first } = make();
    first.add(['/books/a.pdf', '/books/b.pdf']);
    first.keep();
    // It was the version before an update: it starts the new one and ends, without looking at them.
    const { files: second } = make();
    second.add(['/books/b.pdf', '/books/c.pdf']);
    second.keep();
    const { files: third } = make();
    third.takeKept();
    expect(await names(third)).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
  });

  it('leaves what still waits to the next start, once', async () => {
    const { files } = make();
    files.keep();
    expect(existsSync(join(dir, 'kept'))).toBe(false);
    files.add(NAMES.map((name) => join(dir, name)));
    files.keep();
    const { files: next } = make();
    next.takeKept();
    expect(await names(next)).toEqual(NAMES);
    const { files: after } = make();
    after.takeKept();
    expect(await names(after)).toEqual([]);
    writeFileSync(join(dir, 'kept'), '{');
    after.takeKept();
    expect(await names(after)).toEqual([]);
  });
});

it('reads and gives only what the system handed over, and only for the page', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
  const files = new OpenedFiles({ keptPath: join(dir, 'kept'), onMore: () => undefined });
  const giveFile = vi.fn(async () => 'file_1');
  const page = {} as IpcMainInvokeEvent;
  serveOpenedFiles(
    { handle: (channel, handler) => handlers.set(channel, handler) } as Pick<IpcMain, 'handle'>,
    files,
    {
      check: (event) => {
        if (event !== page) throw new Error('Unauthorized IPC request');
      },
      giveFile,
    },
  );
  const secret = join(dir, 'secret.txt');
  writeFileSync(secret, 'mine');
  writeFileSync(join(dir, 'one.pdf'), '%PDF');
  files.add([join(dir, 'one.pdf')]);
  const [one] = await files.list();
  const ask = async (channel: string, given: unknown, event = page) =>
    handlers.get(`fairuz:${channel}`)!(event, given);
  for (const channel of ['address-of-opened-file', 'give-opened-file']) {
    for (const named of [secret, pathToFileURL(secret).href, [secret], undefined]) {
      expect(await ask(channel, named)).toBeNull();
    }
  }
  expect(giveFile).not.toHaveBeenCalled();
  expect(await ask('give-opened-file', one!.id)).toBe('file_1');
  expect(giveFile).toHaveBeenCalledWith(join(dir, 'one.pdf'));
  for (const channel of handlers.keys()) {
    await expect(
      ask(channel.replace('fairuz:', ''), one!.id, {} as IpcMainInvokeEvent),
    ).rejects.toThrow('Unauthorized');
  }
  error.mockRestore();
});
