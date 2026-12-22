import { type ChildProcess, fork } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { constants, setPriority } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS, type ReadRequest, type ReadReply, ReadReplySchema } from './protocol.ts';
import { type SeenPage, seenPage } from './seen-page.ts';

export interface PdfFile {
  path: string;
  /** Of the version that was added. */
  sha256: string;
}

/** What the library reads pictures of pages with. Tests put another in its place. */
export interface PictureReader {
  read(file: PdfFile, page: Omit<ReadRequest, 'id'>): Promise<SeenPage>;
  close(): Promise<void>;
}

/** The file is gone, is another version, or cannot be opened: none of its pages can be read now. */
export class FileNotReadableError extends Error {}
/** The process ended with a page: that page did it, or something outside, such as too little memory. */
export class ReaderEndedError extends Error {}
/** Nothing can be read, whatever the file: a part of Fairuz is missing, or no process can be started. */
export class ReaderBrokenError extends Error {}

/** A page takes one to five seconds, many times that on a busy or slow computer. */
const READ_TIMEOUT_MS = 90_000;
/** It holds some 200 MB and the file, so it goes when there is nothing left to read. */
const IDLE_MS = 20_000;

const { resolve: find } = createRequire(import.meta.url);

function workerPath(): string {
  const built = ['./page-reader/worker.mjs', './worker.mjs']
    .map((path) => fileURLToPath(new URL(path, import.meta.url)))
    .find((path) => existsSync(path));
  return built ?? fileURLToPath(new URL('./worker.ts', import.meta.url));
}

const folderOf = (name: string) => realpathSync(dirname(find(`${name}/package.json`)));

/** What the process needs besides the file. */
interface Parts {
  wasm: string;
  tesseract: string;
  models: string[];
}
export const findParts = (): Parts => ({
  wasm: realpathSync(find('@embedpdf/pdfium/pdfium.wasm')),
  tesseract: folderOf('tesseract.js-core'),
  models: MODELS.map((model) =>
    join(folderOf(`@tesseract.js-data/${model}`), '4.0.0_best_int', `${model}.traineddata.gz`),
  ),
});

interface Running {
  child: ChildProcess;
  file: PdfFile;
  /** It got as far as the pages. */
  isOpen: boolean;
}

/** Runs `worker.ts` for the file that is being read, one page at a time. */
export class PageReader implements PictureReader {
  private running: Running | null = null;
  private last: Promise<unknown> = Promise.resolve();
  private idle: NodeJS.Timeout | undefined;
  private nextId = 1;
  private closed = false;
  private readonly timeoutMs: number;
  private readonly findParts: () => Parts;

  /** Both for tests. */
  constructor(options: { timeoutMs?: number; findParts?: () => Parts } = {}) {
    this.timeoutMs = options.timeoutMs ?? READ_TIMEOUT_MS;
    this.findParts = options.findParts ?? findParts;
  }

  read(file: PdfFile, page: Omit<ReadRequest, 'id'>): Promise<SeenPage> {
    const reading = this.last.then(() => this.ask(file, page));
    this.last = reading.catch(() => {});
    return reading;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.stop();
    await this.last;
  }

  private stop(): void {
    clearTimeout(this.idle);
    this.running?.child.kill('SIGKILL');
    this.running = null;
  }

  private start(file: PdfFile): Running {
    const worker = workerPath();
    // Built, it shares parts with the server's other files. From source it looks for a package too.
    const code = realpathSync(join(dirname(worker), '..'));
    const packages = worker.endsWith('.ts') ? [join(code, '../node_modules/@embedpdf')] : [];
    let path: string;
    try {
      path = realpathSync(file.path);
    } catch (err) {
      throw new FileNotReadableError(String(err));
    }
    let parts: Parts;
    try {
      parts = this.findParts();
    } catch (err) {
      throw new ReaderBrokenError(String(err));
    }
    const { wasm, tesseract, models } = parts;
    const readable = [path, code, ...packages, dirname(dirname(wasm)), tesseract, ...models];
    const longestMs = `${Math.round(this.timeoutMs * 1.25)}`;
    let child: ChildProcess;
    try {
      child = fork(worker, [longestMs, path, wasm, tesseract, ...models], {
        execArgv: ['--permission', ...readable.map((one) => `--allow-fs-read=${one}`)],
        env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
    } catch (err) {
      throw new ReaderBrokenError(String(err));
    }
    // Without a process it says why a little later, and cannot be sent anything.
    if (child.pid === undefined) {
      child.on('error', () => {});
      throw new ReaderBrokenError('The process that reads pages could not be started');
    }
    try {
      // Reading a book takes minutes: it only gets what nothing else needs.
      setPriority(child.pid, constants.priority.PRIORITY_LOW);
    } catch {
      // It then runs like anything else.
    }
    const running: Running = { child, file, isOpen: false };
    // It can end while nobody waits for it. The next page then gets a new one.
    child.once('exit', () => {
      if (this.running === running) this.running = null;
    });
    child.on('error', () => {
      if (this.running === running) this.running = null;
    });
    return running;
  }

  private ask(file: PdfFile, page: Omit<ReadRequest, 'id'>): Promise<SeenPage> {
    if (this.closed) return Promise.reject(new Error('The page reader is closed'));
    clearTimeout(this.idle);
    const isSame =
      this.running?.file.path === file.path && this.running.file.sha256 === file.sha256;
    if (!isSame) this.stop();
    return new Promise<SeenPage>((done, fail) => {
      const running = (this.running ??= this.start(file));
      const { child } = running;
      const id = this.nextId++;
      const end = () => {
        clearTimeout(timer);
        child.off('message', hear);
        child.off('exit', onGone);
        child.off('error', onGone);
      };
      const giveUp = (err: Error) => {
        end();
        // Whatever it still does would answer the next question.
        if (this.running === running) this.stop();
        else child.kill('SIGKILL');
        fail(err);
      };
      const onGone = () =>
        giveUp(
          running.isOpen
            ? new ReaderEndedError('The process that reads pages ended')
            : new FileNotReadableError(
                'The process that reads pages ended before it had opened it',
              ),
        );
      const hear = (message: unknown) => {
        const parsed = ReadReplySchema.safeParse(message);
        if (!parsed.success) return giveUp(new Error('Not an answer to a page'));
        const reply: ReadReply = parsed.data;
        switch (reply.type) {
          case 'opened':
            if (reply.sha256 !== file.sha256) {
              giveUp(new FileNotReadableError(`${basename(file.path)} is another version now`));
            }
            running.isOpen = true;
            return;
          case 'cannot_open':
            return giveUp(new FileNotReadableError(reply.message));
          case 'failed_to_start':
            return giveUp(new ReaderBrokenError(reply.message));
          case 'failed':
            return reply.id === id ? giveUp(new Error(reply.message)) : undefined;
          case 'read':
            if (reply.id !== id) return;
            end();
            this.idle = setTimeout(() => this.stop(), IDLE_MS);
            this.idle.unref();
            done(seenPage(reply.table, reply));
        }
      };
      const timer = setTimeout(
        () => giveUp(new Error(`Page ${page.pageNum} took too long`)),
        this.timeoutMs,
      );
      child.on('message', hear);
      child.on('exit', onGone);
      child.on('error', onGone);
      child.send({ id, ...page } satisfies ReadRequest, (err) => {
        if (err) giveUp(err);
      });
    });
  }
}
