import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  type BackupAbout,
  type BackupState,
  BackupStateSchema,
  serverMessage,
  type SetAside,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import type { FairuzStoragePaths } from '../paths.ts';
import type { LibraryService } from '../resources/library-service.ts';
import { UserFacingError, userError } from '../user-error.ts';
import {
  APP_CLOSED,
  type BackupJob,
  clearCutOff,
  DATABASE_FILE,
  makeBackup,
} from './make-backup.ts';
import { LAST_BACKUP, lookAtBackup, stageBackup } from './stage-backup.ts';
import { deleteSetAside, type Leaving, listSetAside, useSetAside, useStaged } from './swap-data.ts';

type Kind = 'save' | 'restore';

interface BackupServiceOptions {
  db: FairuzDatabase;
  library: LibraryService;
  paths: FairuzStoragePaths;
  emit: (state: BackupState) => void;
  /** Has the shell start another server, which finds what was made ready. */
  restart?: () => void;
}

/** Backing up, putting one back, and what that set aside. One at a time. */
export class BackupService {
  readonly #options: BackupServiceOptions;
  #job: { kind: Kind; fraction: number; stop: AbortController; done: Promise<void> } | null = null;
  #problem: BackupState['problem'];
  #missing = 0;
  #setAside: SetAside[];

  constructor(
    options: BackupServiceOptions,
    /** Why the last start could not put a backup in place. */
    restoreError?: unknown,
  ) {
    this.#options = options;
    const { dataDir, dbPath } = options.paths;
    const isOnDisk = dbPath !== ':memory:';
    this.#setAside = isOnDisk ? listSetAside(dataDir) : [];
    const isCutOff = isOnDisk && clearCutOff(dataDir);
    this.#problem = restoreError
      ? problemOf('restore', restoreError)
      : isCutOff
        ? problemOf('save', userError('backup_cut_off', {}, 'The app closed during a backup'))
        : null;
  }

  get state(): BackupState {
    const job = this.#job && { kind: this.#job.kind, fraction: this.#job.fraction };
    return BackupStateSchema.parse({
      job,
      problem: this.#problem,
      lastSavedAt: this.#options.db.getOwnRow(LAST_BACKUP),
      missing: this.#missing,
      setAside: this.#setAside,
    });
  }

  get isBusy(): boolean {
    return this.#job !== null;
  }

  /** Starts to save everything to `target`. How that goes is in the state. */
  save(target: string): BackupState {
    return this.#start('save', async (job) => {
      const { db, library, paths } = this.#options;
      const about = await makeBackup({ db, library, paths, target }, job);
      this.#missing = about.missing.length;
      db.setOwnRow(LAST_BACKUP, about.madeAt);
    });
  }

  /** What the last start set aside is only there once that start is over. */
  lookAgain(): void {
    this.#setAside = listSetAside(this.#options.paths.dataDir);
  }

  look(path: string): Promise<BackupAbout | null> {
    return lookAtBackup(path);
  }

  /** Has everything replaced by what is in the backup, once that was found to be whole. */
  restore(path: string): BackupState {
    this.#requireShell();
    return this.#start('restore', async (job) => {
      const { paths } = this.#options;
      const { projects } = await stageBackup({ path, dataDir: paths.dataDir }, job);
      useStaged(paths.dataDir, projects, this.#leaving());
      this.#handOver();
    });
  }

  /** Has what is there now change places with what was set aside. */
  goBack(id: string): BackupState {
    this.#requireShell();
    return this.#start('restore', async () => {
      useSetAside(this.#options.paths.dataDir, id, this.#leaving());
      this.#handOver();
    });
  }

  deleteSetAside(id: string): BackupState {
    if (this.#job) throw busy();
    const { dataDir } = this.#options.paths;
    deleteSetAside(dataDir, id);
    this.#setAside = listSetAside(dataDir);
    return this.#tell();
  }

  /** Nothing is left of what is stopped. */
  async stop(): Promise<BackupState> {
    this.#job?.stop.abort();
    await this.#job?.done;
    return this.state;
  }

  async close(): Promise<void> {
    this.#job?.stop.abort(APP_CLOSED);
    await this.#job?.done;
  }

  /** All is ready. The window hears of it first, and leaves: what it holds is of the old data. */
  #handOver(): void {
    if (this.#job) this.#job.fraction = 1;
    this.#tell();
    this.#options.restart?.();
  }

  /** What there is now, for whoever goes back to it. */
  #leaving(): Leaving {
    const { db, paths } = this.#options;
    const projects = db.listProjectNames().length;
    const { items } = db.db.prepare('SELECT count(*) AS items FROM plugin_items').get() as {
      items: number;
    };
    const { pluginsDir, profilePath } = paths;
    const hasPlugins = existsSync(pluginsDir) && readdirSync(pluginsDir).length > 0;
    const isUnused = projects + items === 0 && !hasPlugins && !existsSync(profilePath);
    return { projects, isUnused };
  }

  /** Where nobody starts another server, or it would not look here, people would go on with the old. */
  #requireShell(): void {
    const { restart, paths } = this.#options;
    if (restart && paths.dbPath === join(paths.dataDir, DATABASE_FILE)) return;
    throw new Error('Only the desktop app can put a backup in place');
  }

  #start(kind: Kind, work: (job: BackupJob) => Promise<void>): BackupState {
    if (this.#job) throw busy();
    const stop = new AbortController();
    const onProgress = (fraction: number) => {
      // The rest is the handing over, or that the file gets its name.
      fraction = Math.min(fraction, 0.99);
      const job = this.#job;
      if (!job || Math.floor(fraction * 100) === Math.floor(job.fraction * 100)) return;
      job.fraction = fraction;
      this.#tell();
    };
    this.#problem = null;
    this.#missing = 0;
    // In a moment, so that the job is there when the work speaks of it.
    const done = Promise.resolve()
      .then(() => work({ signal: stop.signal, onProgress }))
      .then(
        // After a restore nothing else may begin: another server is on its way.
        () => kind === 'save',
        (err: unknown) => {
          if (!stop.signal.aborted) this.#problem = problemOf(kind, err);
          return true;
        },
      )
      .then((isOver) => {
        if (!isOver) return;
        this.#job = null;
        this.#tell();
      });
    this.#job = { kind, fraction: 0, stop, done };
    return this.#tell();
  }

  #tell(): BackupState {
    const { state } = this;
    this.#options.emit(state);
    return state;
  }
}

const busy = () => userError('backup_busy', {}, 'A backup is being made or put back');

function problemOf(kind: Kind, err: unknown): NonNullable<BackupState['problem']> {
  const at = new Date().toISOString();
  if (err instanceof UserFacingError) return { kind, at, error: err.notice };
  console.error(`[fairuz] backup (${kind}) failed:`, err);
  const why = err instanceof Error ? err.message : String(err);
  return { kind, at, error: serverMessage('backup_failed', {}, 'The backup failed.', why) };
}
