import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, statfs } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import type { OfficeState } from '@fairuz/contracts';
import { removeLeftover, removeWithRetry, retryWhileHeld } from '../managed-files.ts';
import { buildLoginPathEnv, resolveCliBinary } from '../providers/cli-env.ts';
import { userError } from '../user-error.ts';
import { download } from './download.ts';
import {
  OLDEST_SAFE,
  RELEASE,
  releaseAddresses,
  releaseFile,
  type ReleaseFile,
} from './release.ts';
import { runProgram } from './run-program.ts';
import { programIn, unpack } from './unpack.ts';

const VERSION_MS = 60_000;
/** The download, what it unpacks to (1.1 GB at most, as of 2026-12-22), and some room to spare. */
const NEEDED_GB = 2;
/** Of the download; the window needs no more to move a bar. */
const REPORT_EVERY = 0.005;

/** Where people have LibreOffice when they installed it themselves. */
function installedPrograms(): string[] {
  switch (process.platform) {
    case 'darwin':
      return ['/Applications', join(homedir(), 'Applications')].map((dir) => programIn(dir));
    case 'win32':
      return ['ProgramFiles', 'ProgramFiles(x86)'].flatMap((name) => {
        const dir = process.env[name];
        return dir ? [programIn(join(dir, 'LibreOffice'))] : [];
      });
    default:
      return [resolveCliBinary('soffice'), resolveCliBinary('libreoffice')];
  }
}

const isSafe = (version: string): boolean => {
  const parts = version.split('.').map(Number);
  const at = OLDEST_SAFE.findIndex((part, i) => part !== (parts[i] ?? 0));
  return at === -1 || (parts[at] ?? 0) > OLDEST_SAFE[at]!;
};

export interface OfficeAppOptions {
  /** Where Fairuz keeps the copy it sets up. */
  dir: string;
  emit?: (state: OfficeState) => void;
  /** Tests set up something smaller, from nowhere. */
  file?: ReleaseFile | null;
  fetchImpl?: typeof fetch;
  unpackImpl?: typeof unpack;
  installed?: () => string[];
  retryDelayMs?: number;
}

/**
 * LibreOffice, for slides, Word files and older tables: the learner's own when it is recent enough,
 * or a copy that Fairuz sets up for itself when asked. Nothing is downloaded or started before that.
 */
export class OfficeApp {
  private readonly options: OfficeAppOptions;
  private readonly file: ReleaseFile | null;
  private readonly ownFolder: string;
  private found: Promise<{ program: string; isOwn: boolean } | null> | null = null;
  private setup: { work: Promise<void>; controller: AbortController } | null = null;
  private progress: Pick<OfficeState, 'phase' | 'fraction'> | null = null;

  constructor(options: OfficeAppOptions) {
    this.options = options;
    this.file = options.file === undefined ? releaseFile() : options.file;
    this.ownFolder = join(options.dir, `libreoffice-${RELEASE.version}`);
  }

  async state(): Promise<OfficeState> {
    const found = this.progress ? null : await this.find();
    return {
      phase: found ? 'ready' : 'missing',
      fraction: 0,
      ...this.progress,
      downloadMb: this.file && Math.round(this.file.bytes / 1_000_000),
      isOwn: found?.isOwn ?? false,
    };
  }

  /** The program to run. Throws when there is none. */
  async program(): Promise<string> {
    const found = await this.find();
    if (!found) throw userError('office_missing', {}, 'LibreOffice is not installed');
    return found.program;
  }

  /** Resolves when it is there to be used. Asking again joins what is under way. */
  async setUp(): Promise<OfficeState> {
    this.setup ??= this.startSetup();
    await this.setup.work;
    return this.state();
  }

  /** What was downloaded is kept, to go on from there. */
  async stopSetup(): Promise<OfficeState> {
    const { setup } = this;
    setup?.controller.abort();
    await setup?.work.catch(() => {});
    return this.state();
  }

  /** Takes away the copy that Fairuz set up, never the learner's own. */
  async remove(): Promise<OfficeState> {
    await this.stopSetup();
    await removeWithRetry(this.options.dir);
    this.found = null;
    return this.report();
  }

  private startSetup(): { work: Promise<void>; controller: AbortController } {
    const controller = new AbortController();
    const work = this.find()
      .then((found) => (found ? undefined : this.download(controller.signal)))
      .catch((err: unknown) => {
        if (controller.signal.aborted) {
          throw userError('setup_install_stopped', {}, 'Setting up LibreOffice was stopped');
        }
        throw err;
      })
      .finally(async () => {
        this.setup = null;
        this.progress = null;
        this.found = null;
        await this.report();
      });
    // Asked for by a window that may have closed meanwhile.
    work.catch(() => {});
    return { work, controller };
  }

  private async download(signal: AbortSignal): Promise<void> {
    const { file, options } = this;
    signal.throwIfAborted();
    if (!file) throw userError('office_setup_failed', {}, 'No LibreOffice for this system');
    const { dir } = options;
    await mkdir(dir, { recursive: true });
    const disk = await statfs(dir);
    if (disk.bavail * disk.bsize < NEEDED_GB * 1e9) {
      throw userError('office_no_space', { neededGb: NEEDED_GB }, 'Not enough room on the disk');
    }

    const path = join(dir, basename(file.path).replace('{v}', RELEASE.version));
    let reported = 0;
    await this.report({ phase: 'downloading', fraction: 0 });
    await download(releaseAddresses(file), path, file, {
      signal,
      fetchImpl: options.fetchImpl,
      retryDelayMs: options.retryDelayMs,
      onProgress: (bytes) => {
        const fraction = Math.min(1, bytes / file.bytes);
        if (Math.abs(fraction - reported) < REPORT_EVERY) return;
        reported = fraction;
        void this.report({ phase: 'downloading', fraction });
      },
    }).catch((err: unknown) => {
      throw userError('office_download_failed', {}, `LibreOffice: ${String(err)}`);
    });

    await this.report({ phase: 'unpacking', fraction: 1 });
    // Under another name until it is whole: a folder of that name is one that works.
    const partial = `${this.ownFolder}.partial`;
    try {
      await removeWithRetry(partial);
      await mkdir(partial);
      await (options.unpackImpl ?? unpack)(path, partial, signal);
      await this.versionOf(programIn(partial), signal);
      await removeWithRetry(this.ownFolder);
      await retryWhileHeld(() => rename(partial, this.ownFolder));
    } catch (err) {
      await removeLeftover(partial);
      throw userError('office_setup_failed', {}, `LibreOffice: ${String(err)}`);
    }
    // The download, and copies that an earlier Fairuz set up.
    for (const name of await readdir(dir)) {
      if (name !== basename(this.ownFolder)) await removeLeftover(join(dir, name));
    }
  }

  private async report(progress?: Pick<OfficeState, 'phase' | 'fraction'>): Promise<OfficeState> {
    if (progress) this.progress = progress;
    const state = await this.state();
    this.options.emit?.(state);
    return state;
  }

  private find(): Promise<{ program: string; isOwn: boolean } | null> {
    this.found ??= this.look().then((found) => {
      // One installed later is found without starting Fairuz again.
      if (!found) this.found = null;
      return found;
    });
    return this.found;
  }

  private async look(): Promise<{ program: string; isOwn: boolean } | null> {
    const own = programIn(this.ownFolder);
    if (existsSync(own)) return { program: own, isOwn: true };
    for (const program of (this.options.installed ?? installedPrograms)()) {
      if (!existsSync(program)) continue;
      const version = await this.versionOf(program).catch(() => null);
      if (version && isSafe(version)) return { program, isOwn: false };
    }
    return null;
  }

  private async versionOf(program: string, signal?: AbortSignal): Promise<string> {
    const output = await runProgram(program, ['--version'], {
      timeoutMs: VERSION_MS,
      signal,
      env: buildLoginPathEnv(),
    });
    const version = /LibreOffice\s+(\d+(?:\.\d+)+)/.exec(output)?.[1];
    if (!version) throw new Error(`${program} did not say its version: ${output}`);
    return version;
  }
}
