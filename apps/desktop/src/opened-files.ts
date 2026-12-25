import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { OpenedFile } from '@fairuz/contracts';
import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { APP_ORIGIN } from './bootstrap.ts';
import type { GiveFile } from './give-files.ts';

/**
 * The files that the system asks Fairuz to open: with “Open with”, by a double click where Fairuz
 * is the app for them, or in a terminal. They wait here until the window has dealt with them, so that
 * none is lost while Fairuz starts, or closes, or its page is loaded again.
 *
 * The window gets a name and an id for each, and never where it is: it can have nothing read that the
 * system did not hand over.
 */

/** `file:///home/me/a%20book.pdf`, or an address of another kind, which is nothing on this computer. */
const ADDRESS = /^(?:file:|[a-z][a-z\d+.-]+:\/\/)/iu;

function pathOf(argument: string): string {
  try {
    // A name goes by the folder that this was started in, which `resolve` looks up.
    return ADDRESS.test(argument) ? fileURLToPath(argument) : resolve(argument);
  } catch {
    // Not on this computer, or its folder is gone. It is still named to the learner.
    return argument;
  }
}

/** Tells the files that Fairuz was started with from its switches, which a restart takes along. */
export function splitArguments(
  args: readonly string[],
  /** The first one that is no switch says where the app is: `electron .`, in a checkout. */
  { hasAppPath = false }: { hasAppPath?: boolean } = {},
): { files: string[]; others: string[] } {
  const files: string[] = [];
  const others: string[] = [];
  let isAppNext = hasAppPath;
  // After `--` nothing is a switch, whatever it begins with.
  let areSwitchesOver = false;
  for (const arg of args) {
    if (areSwitchesOver) files.push(pathOf(arg));
    else if (arg === '--') areSwitchesOver = true;
    else if (arg.startsWith('-')) others.push(arg);
    else if (isAppNext) {
      isAppNext = false;
      others.push(arg);
    } else if (arg !== '') files.push(pathOf(arg));
  }
  return { files, others };
}

/** Where the window gets what is in one. A key follows, for one use. */
const CONTENTS = `${APP_ORIGIN}/opened-files/`;

/** Where the beginning of a PDF has to be. */
const PDF_BEGINS_WITHIN = 1024;

async function typeOf(path: string): Promise<string> {
  try {
    await using file = await open(path);
    const { buffer } = await file.read({ buffer: Buffer.alloc(PDF_BEGINS_WITHIN), position: 0 });
    return buffer.includes('%PDF-') ? 'application/pdf' : '';
  } catch {
    // Reading all of it says that it cannot be read.
    return '';
  }
}

async function describe(id: string, path: string): Promise<OpenedFile> {
  const about = await stat(path).catch(() => null);
  // Reading a pipe or a device could go on forever.
  const problem = about?.isDirectory() ? 'folder' : about?.isFile() ? null : 'unreadable';
  const type = problem ? '' : await typeOf(path);
  return { id, name: basename(path), type, lastModified: about?.mtimeMs ?? 0, problem };
}

/** What came from another process, a file or the window can be anything. */
const strings = (given: unknown): string[] =>
  Array.isArray(given)
    ? given.filter((one): one is string => typeof one === 'string' && one !== '')
    : [];

export class OpenedFiles {
  /** By id, for as long as Fairuz runs: adding one can be tried again long after it was settled. */
  readonly #paths = new Map<string, string>();
  /** Of addresses that were not used yet. */
  readonly #keys = new Map<string, string>();
  readonly #described = new Map<string, Promise<OpenedFile>>();
  #waiting: string[] = [];
  readonly #keptPath: string;
  readonly #onMore: () => void;

  constructor({ keptPath, onMore }: { keptPath: string; onMore: () => void }) {
    this.#keptPath = keptPath;
    this.#onMore = onMore;
  }

  /** `given` is a list of paths, from this Fairuz or from one that was started while it runs. */
  add(given: unknown): void {
    const known = new Set(this.#waiting.map((id) => this.#paths.get(id)));
    const fresh = [...new Set(strings(given))].filter((path) => !known.has(path));
    if (fresh.length === 0) return;
    for (const path of fresh) {
      const id = randomUUID();
      this.#paths.set(id, path);
      this.#described.set(id, describe(id, path));
      this.#waiting.push(id);
    }
    this.#onMore();
  }

  /** Each is looked at once: Windows starts Fairuz again for every file, and the window asks each time. */
  list(): Promise<OpenedFile[]> {
    return Promise.all(this.#waiting.map((id) => this.#described.get(id)!));
  }

  /**
   * An address to get what is in one from. Not the bytes themselves: a book can have hundreds of
   * megabytes, and in a message they would be in memory several times over.
   */
  async addressOf(id: string): Promise<string | null> {
    const about = await this.#described.get(id);
    if (!about || about.problem) return null;
    const key = randomUUID();
    this.#keys.set(key, this.#paths.get(id)!);
    return CONTENTS + key;
  }

  /** Answers at such an address, and null at any other. */
  async respond(
    url: string,
    fetchFile: (url: string) => Promise<Response>,
  ): Promise<Response | null> {
    if (!url.startsWith(CONTENTS)) return null;
    const key = url.slice(CONTENTS.length);
    const path = this.#keys.get(key);
    this.#keys.delete(key);
    // In a checkout the page has another origin.
    const headers = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
    try {
      if (path !== undefined) {
        const { body } = await fetchFile(pathToFileURL(path).href);
        return new Response(body, { headers });
      }
    } catch (err) {
      console.error('[fairuz] could not read a file that was opened:', err);
    }
    return new Response('Not Found', { status: 404, headers });
  }

  pathOf(id: string): string | null {
    return this.#paths.get(id) ?? null;
  }

  settle(ids: readonly string[]): void {
    this.#waiting = this.#waiting.filter((id) => !ids.includes(id));
  }

  /** The learner closes the window, or opening them ended the page. */
  forget(): void {
    this.#waiting = [];
  }

  /**
   * At the end of this run, for the next one: what came in while Fairuz was closing. The last run can
   * have left some that this one did not get to, when it only starts the version that took its place.
   */
  keep(): void {
    if (this.#waiting.length === 0) return;
    const waiting = this.#waiting.map((id) => this.#paths.get(id)!);
    const paths = [...new Set([...this.#readKept(), ...waiting])];
    try {
      writeFileSync(this.#keptPath, JSON.stringify(paths), { mode: 0o600 });
    } catch (err) {
      console.error('[fairuz] could not keep the files to open:', err);
    }
  }

  /** What the last run kept. */
  takeKept(): void {
    const kept = this.#readKept();
    try {
      rmSync(this.#keptPath, { force: true });
    } catch (err) {
      console.error('[fairuz] could not remove the list of files to open:', err);
    }
    this.add(kept);
  }

  #readKept(): string[] {
    try {
      return strings(JSON.parse(readFileSync(this.#keptPath, 'utf8')));
    } catch {
      // There are none, as nearly always.
      return [];
    }
  }
}

/** Answers the window. */
export function serveOpenedFiles(
  ipc: Pick<IpcMain, 'handle'>,
  files: OpenedFiles,
  {
    check,
    giveFile,
  }: {
    /** Throws for anything but the page itself. */
    check: (event: IpcMainInvokeEvent) => void;
    /** To the server that is running now. */
    giveFile: (...args: Parameters<GiveFile>) => ReturnType<GiveFile>;
  },
): void {
  ipc.handle('fairuz:opened-files', (event) => {
    check(event);
    return files.list();
  });
  ipc.handle('fairuz:address-of-opened-file', (event, id: unknown) => {
    check(event);
    return typeof id === 'string' ? files.addressOf(id) : null;
  });
  ipc.handle('fairuz:give-opened-file', (event, id: unknown) => {
    check(event);
    const path = typeof id === 'string' ? files.pathOf(id) : null;
    return path === null ? null : giveFile(path);
  });
  ipc.handle('fairuz:settle-opened-files', (event, ids: unknown) => {
    check(event);
    files.settle(strings(ids));
  });
}
