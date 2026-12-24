import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  type AddedPlugin,
  type AllowPluginChangesInput,
  manifestOf,
  type OpenedPluginFile,
  type PluginFailedInput,
  type PluginJson,
  type PluginNameplate,
  type PluginsListResult,
  type PluginsToldInput,
  type PluginSwitches,
  type ServerMessage,
  type SkillDefinition,
  type StartPluginsInput,
  type StartPluginsResult,
  type TurnOnPluginInput,
  type WindowNews,
} from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import type { FairuzDatabase } from '../db.ts';
import { renameWithRetry } from '../managed-files.ts';
import { userError, UserFacingError } from '../user-error.ts';
import { type ApiNames, PluginCode, PluginProblem, problemOf } from './plugin-code.ts';
import { ErrorsFile } from './plugin-errors.ts';
import { fileInside, filesOf } from './plugin-files.ts';
import { JSON_FILE, type PluginFolder, readPluginFolder } from './plugin-folder.ts';
import { readApiNames, refreshApi } from './plugin-kit.ts';
import { packPlugin, unpackPlugin } from './plugin-package.ts';
import type { PluginRegistry } from './plugin-registry.ts';
import type { PluginRow } from './plugin-rows.ts';

/** Of one whose files may not change, and that they did not say yes to. */
const STRANGER = { isOwn: false, away: null, agreedFiles: null } as const;
/** A folder being unpacked. What begins with a dot is no plugin. */
const UNPACKING = '.new-';
/** Between two looks at the folders of plugins. One takes about a millisecond. */
const LOOK_MS = 1_000;
/** With many files it takes longer, and is then done less often: for this part of the time at most. */
const LOOKING_SHARE = 0.01;
const DAY_MS = 24 * 60 * 60 * 1000;

interface Found extends PluginFolder {
  code: PluginCode;
  path: string;
  /** Tells what was in it when it was looked at, before anything of it was read. */
  files: string;
  /** The files its code consists of, as far as that was looked at. */
  read: readonly string[];
}

export interface AddedPluginsOptions {
  db: FairuzDatabase;
  registry: PluginRegistry;
  /** `plugins/` in the data directory. Null for a database that is only in memory. */
  dir: string | null;
  appVersion: string;
  /** Has the API of plugins, `fairuz.d.ts`. */
  kitDir: string;
  /** Moves a folder to the trash of the system. False when that did not work. */
  trash: (path: string) => Promise<boolean>;
  /** Copies the database, before code runs that has not run before. */
  backUp: () => Promise<void>;
  /** Fairuz was started without them. */
  isPaused?: boolean;
  /** Only the server stopped and is back, and it runs no code of a plugin. */
  isServerAgain?: boolean;
  /** Something changed in the folders. */
  onChanged?: () => void;
  /** They are left out from now on, or not any more. */
  onPaused?: (isPaused: boolean) => void;
}

/**
 * The plugins from outside. Their folders belong to the server, which reads them and never
 * runs their code. What runs is decided when the window starts, and stays so until it starts again:
 * code can't be taken out of a page that ran it.
 */
export class AddedPlugins {
  readonly #options: AddedPluginsOptions;
  readonly #db: FairuzDatabase;
  /** By the name of the folder. */
  #found = new Map<string, Found>();
  /**
   * All that were known since Fairuz started, also those whose folder is gone. One that was removed
   * can still be in the window, and stays off until that starts again.
   */
  readonly #ids = new Set<string>();
  /** The ones whose code the window has. */
  #running = new Set<string>();
  /** The files that those that are on had then, also of one that was not loaded for what is wrong. */
  readonly #loaded = new Map<string, string>();
  /** The files that those of their own had when they were looked at last. */
  readonly #seen = new Map<string, string>();
  /** What `errors.txt` and Settings look for. */
  readonly #api: ApiNames;
  /** What the window said when the code of one did not load. */
  readonly #notLoaded = new Map<string, ServerMessage>();
  readonly #errors: ErrorsFile;
  readonly #opened = new Map<string, { path: string; json: PluginJson }>();
  #isPaused: boolean;
  #mustAsk: boolean;
  #looking: NodeJS.Timeout | undefined;

  constructor(options: AddedPluginsOptions) {
    this.#options = options;
    this.#db = options.db;
    this.#isPaused = options.isPaused ?? false;
    this.#api = readApiNames(options.kitDir);
    this.#errors = new ErrorsFile(options.appVersion);
    this.#tidy();
    this.#db.addedSwitches = () => this.#switches();
    // Left behind by a window that did not close as it should.
    const isLeft = !options.isServerAgain && this.#db.plugins.wereRunning();
    this.#mustAsk = !this.#isPaused && isLeft;
    this.#scan();
    if (!this.#mustAsk) this.#decide();
  }

  // --- For the rest of the server ---

  /** Whether each one runs. An added plugin is always named: one that is not is one of ours. */
  #switches(): PluginSwitches {
    return Object.fromEntries([...this.#ids].map((id) => [id, this.#running.has(id)]));
  }

  /** A file for the window, only of a plugin that runs. Null when there is none like it. */
  file(url: string): { script: string } | { path: string } | null {
    const { hostname, pathname, search } = new URL(url);
    const found = this.#running.has(hostname) ? this.#found.get(hostname) : undefined;
    if (!found) return null;
    const file = decodeURIComponent(pathname).slice(1);
    const path = fileInside(found.path, file);
    if (!path) return null;
    const script = search === '?module' ? found.code.scriptOf(file) : null;
    return script === null ? { path } : { script };
  }

  close(): void {
    clearTimeout(this.#looking);
  }

  #pause(isPaused: boolean): void {
    if (isPaused === this.#isPaused) return;
    this.#isPaused = isPaused;
    this.#options.onPaused?.(isPaused);
  }

  // --- For the desktop shell ---

  /** The window is gone, or about to go. This works without it, whatever a plugin did to it. */
  onWindow(news: WindowNews['news']): void {
    if (news === 'without') {
      this.#pause(true);
      this.#mustAsk = false;
    } else {
      // One that hung could not say that it closes. Fairuz can go on without a window (macOS).
      this.#mustAsk = !this.#isPaused && this.#db.plugins.wereRunning();
      if (this.#mustAsk) this.#stopAll();
    }
  }

  // --- For the window ---

  list(): PluginsListResult {
    this.#scan();
    const ours = OUR_PLUGINS.map(({ id }) => id);
    return {
      plugins: this.#all(),
      isPaused: this.#isPaused,
      oursWithItems: ours.filter((id) => this.#db.items.countOf(id) > 0),
    };
  }

  /**
   * Copies the data before the window loads one that is not as it was, once a day: an agent may have
   * written what runs next. Also where changes are not allowed any more, since what was written until
   * then did not run yet.
   */
  async backUpBeforeChanged({ withAdded = !this.#isPaused }: StartPluginsInput): Promise<void> {
    this.#scan();
    const next = this.#db.plugins.list().filter(({ id, isOn }) => isOn && this.#isAgreed(id));
    const isNew = next.some(
      ({ id, ran, backedUpAt }) =>
        ran !== this.#found.get(id)!.files &&
        (backedUpAt === null || Date.now() - Date.parse(backedUpAt) > DAY_MS),
    );
    if (!isNew || !withAdded) return;
    try {
      await this.#options.backUp();
      const backedUpAt = new Date().toISOString();
      for (const { id } of next) this.#db.plugins.set(id, { backedUpAt });
    } catch (err) {
      // They wrote it, and nobody could say what else to do.
      console.warn('[fairuz] the data could not be copied before a plugin runs:', err);
    }
  }

  /** The window is about to load them. */
  start({ withAdded }: StartPluginsInput): StartPluginsResult {
    if (withAdded !== undefined) {
      this.#pause(!withAdded);
      this.#mustAsk = false;
    }
    this.#errors.clear();
    this.#notLoaded.clear();
    this.#scan();
    if (!this.#mustAsk) {
      this.#decide();
      this.#db.plugins.setRunning(this.#running.size > 0);
      this.#watch();
      for (const id of this.#running) {
        const found = this.#found.get(id)!;
        // Not before the window starts: until then this tells what is new, to copy the data first.
        this.#db.plugins.set(id, { ran: found.files });
        this.#writeErrors(id, found);
      }
    }
    return {
      plugins: this.#all(),
      running: [...this.#running],
      mustAsk: this.#mustAsk,
      isPaused: this.#isPaused,
    };
  }

  /** The window is about to close, as it should. */
  closed(): void {
    // Not while it still asks: what was left behind is still true then.
    if (!this.#mustAsk) this.#db.plugins.setRunning(false);
  }

  /** What went wrong in the window. */
  failed({ id, text, isLoading }: PluginFailedInput): void {
    const found = this.#found.get(id);
    if (!found) return;
    this.#errors.add(id, text);
    this.#writeErrors(id, found);
    if (!isLoading) return;
    this.#running.delete(id);
    this.#notLoaded.set(id, new PluginProblem(text).notice);
  }

  /** From the next start of the window on. */
  async turnOn({ id, files }: TurnOnPluginInput): Promise<void> {
    this.#scan();
    const found = this.#requireFound(id);
    const { problem } = found;
    // Another one than they were asked about. One that they write is changed all the time.
    if (found.files !== files && !this.#db.plugins.get(id)?.isOwn)
      throw userError('plugin_changed', {}, 'It has other files now.');
    const wrong = problem ?? this.#problemOfCode(id);
    if (wrong !== null) throw new UserFacingError(wrong);
    if (!this.#isAgreed(id)) {
      await this.#backUp();
      this.#db.plugins.set(id, { backedUpAt: new Date().toISOString() });
    }
    this.#db.plugins.set(id, { isOn: true, agreedFiles: found.files });
  }

  /**
   * Whether its files can change without a question, for whoever writes it. Nobody is asked again
   * then, so they said yes to it before.
   */
  allowChanges({ id, isAllowed }: AllowPluginChangesInput): void {
    this.#scan();
    const found = this.#requireFound(id);
    if (!this.#isAgreed(id)) throw userError('plugin_changed', {}, 'It has other files now.');
    // Once that ends, it is as if they had said yes to it as it is now.
    this.#db.plugins.set(id, { isOwn: isAllowed, agreedFiles: found.files });
    if (isAllowed) this.#giveApi(found.path);
    this.#scan();
  }

  async #backUp(): Promise<void> {
    await this.#options.backUp().catch((err: unknown) => {
      throw userError('plugin_backup_failed', {}, String(err));
    });
  }

  turnOff(id: string): void {
    this.#db.plugins.set(id, { isOn: false });
    this.#running.delete(id);
    this.#loaded.delete(id);
  }

  /** They have read that these are off because of the files that they have now. */
  told({ plugins }: PluginsToldInput): void {
    for (const { id, files } of plugins) this.#db.plugins.set(id, { toldFiles: files });
  }

  /** Looks into a file without adding it. */
  open(zipPath: string): OpenedPluginFile {
    for (const token of this.#opened.keys()) this.#forgetOpened(token);
    const token = randomBytes(8).toString('hex');
    const path = join(this.#requireDir(), `${UNPACKING}${token}`);
    mkdirSync(path, { recursive: true });
    try {
      unpackPlugin(zipPath, path);
      const { json, problem } = readPluginFolder(path, this.#options.appVersion);
      if (problem !== null || !json) throw new UserFacingError(problem!);
      const wrong = this.#options.registry.problemWith(manifestOf(json));
      if (wrong !== null) throw new PluginProblem(wrong);
      new PluginCode(json.id, path).check();
      this.#opened.set(token, { path, json });
      const { id } = json;
      this.#scan();
      const known = this.#found.get(id)?.json ?? this.#db.plugins.get(id)?.json;
      const nameless = { name: { en: id }, version: null };
      // One that was removed counts while something it saved is there: that will be the new one's.
      const isThere = this.#found.has(id) || this.#db.items.countOf(id) > 0;
      return {
        token,
        id,
        plugin: nameplate(json),
        files: filesOf(path),
        replaces: isThere ? (known ? nameplate(known) : nameless) : null,
      };
    } catch (err) {
      this.#clear(path);
      throw err instanceof PluginProblem ? new UserFacingError(err.notice) : err;
    }
  }

  /** Adds what was opened, off until the learner turns it on. */
  async add(token: string): Promise<{ id: string }> {
    const opened = this.#opened.get(token);
    if (!opened) throw userError('plugin_changed', {}, 'It was opened too long ago.');
    const { id } = opened.json;
    const path = join(this.#requireDir(), id);
    // Not whether there is a plugin with that id: some systems take `Flashcards` for the same name.
    if (existsSync(path)) await this.#toTrash(path);
    renameWithRetry(opened.path, path);
    this.#opened.delete(token);
    this.#running.delete(id);
    this.#loaded.delete(id);
    this.#db.plugins.save(opened.json);
    this.#db.plugins.set(id, { ...STRANGER, isOn: false });
    this.#scan();
    return { id };
  }

  /** Puts it in a file for somebody else, as it is now. Returns where that is. */
  saveAsFile(id: string, folder: string): string {
    this.#scan();
    const { path, json, problem } = this.#requireFound(id);
    if (!json) throw new UserFacingError(problem!);
    const file = join(folder, `${id}-${json.version}.zip`);
    packPlugin(path, id, file);
    return file;
  }

  async remove(id: string, withItems: boolean): Promise<void> {
    const found = this.#found.get(id);
    if (found) await this.#toTrash(found.path);
    this.#running.delete(id);
    this.#loaded.delete(id);
    this.#db.plugins.set(id, { ...STRANGER, isOn: false });
    if (withItems && this.#isKnown(id)) this.#db.items.deleteAllOf(id);
    this.#scan();
  }

  // --- The folders ---

  #requireDir(): string {
    const { dir } = this.#options;
    if (dir === null) throw new Error('There is no folder for plugins.');
    return dir;
  }

  #requireFound(id: string): Found {
    const found = this.#found.get(id);
    if (!found) throw userError('plugin_changed', {}, `There is no folder ${id}.`);
    return found;
  }

  async #toTrash(path: string): Promise<void> {
    const isDone = await this.#options.trash(path).catch(() => false);
    if (!isDone) throw userError('plugin_not_trashed', {}, path);
  }

  #forgetOpened(token: string): void {
    const opened = this.#opened.get(token);
    this.#opened.delete(token);
    if (opened) this.#clear(opened.path);
  }

  /** What was being unpacked. It is not worth stopping for when that can't be deleted. */
  #clear(path: string): void {
    try {
      rmSync(path, { recursive: true, force: true });
    } catch (err) {
      console.warn(`[fairuz] ${path} could not be deleted:`, err);
    }
  }

  /** Whether it is, or was, a plugin from outside. A folder can have the name of one of ours. */
  #isKnown(id: string): boolean {
    return !this.#options.registry.isOurs(id) && this.#db.plugins.get(id) !== null;
  }

  /**
   * Whether it may run without a question. To one that somebody else made they said yes as it was:
   * with other files it is another one, whatever its id and version say. `#scan` looks after those of
   * their own.
   */
  #isAgreed(id: string): boolean {
    const found = this.#found.get(id);
    const row = this.#db.plugins.get(id);
    if (!found || !row) return false;
    return row.isOwn || row.agreedFiles === found.files;
  }

  /** Makes the folder for them, and takes out what was left half unpacked. */
  #tidy(): void {
    const { dir } = this.#options;
    if (dir === null) return;
    try {
      mkdirSync(dir, { recursive: true });
    } catch (err) {
      console.warn(`[fairuz] there is no place for plugins at ${dir}:`, err);
    }
    for (const name of this.#entries()) {
      if (name.startsWith(UNPACKING)) this.#clear(join(dir, name));
    }
  }

  /** The names of what is in there, whatever that is. */
  #entries(): string[] {
    try {
      return readdirSync(this.#requireDir()).sort();
    } catch {
      return [];
    }
  }

  /** Reads the folders again. What runs stays as it is. */
  #scan(): void {
    const { registry } = this.#options;
    const found = new Map<string, Found>();
    for (const name of this.#entries()) {
      const path = join(this.#requireDir(), name);
      if (name.startsWith('.') || !isFolder(path)) continue;
      // Whatever is wrong with one, Fairuz and the others go on.
      const code = this.#found.get(name)?.code ?? new PluginCode(name, path, this.#api);
      const there = { path, code, files: filesOf(path), read: [] };
      try {
        found.set(name, { ...this.#read(name, path), ...there });
      } catch (err) {
        const problem = problemOf(err);
        found.set(name, { json: null, manifest: null, icons: {}, aids: [], problem, ...there });
      }
    }
    this.#found = found;

    for (const row of this.#db.plugins.list()) {
      const { id, isOn, isOwn } = row;
      if (registry.isOurs(id)) continue;
      this.#ids.add(id);
      const folder = found.get(id);
      if (!folder) {
        // Its words are kept for as long as there is something they belong to. One of their own is
        // remembered, and so is one that they have on: its folder can be on its way to somewhere else
        // and back, or make room for a newer version, and then they are told why that is off. One that
        // never comes back leaves a row that nobody sees.
        if (isOwn) this.#rememberAway(row);
        else if (!isOn && this.#db.items.countOf(id) === 0) this.#db.plugins.remove(id);
        continue;
      }
      if (isOwn) this.#lookIfTheirs(row, folder.files);
      if (this.#notLoaded.has(id) && this.#hasOtherFiles(id)) {
        this.#notLoaded.delete(id);
        this.#errors.forget(id);
      }
      if (!this.#isAgreed(id)) {
        this.#running.delete(id);
        this.#loaded.delete(id);
      } else if (isOn) folder.problem ??= this.#problemOfCode(id);
      this.#writeErrors(id, folder);
    }
  }

  #rememberAway({ id, away, ran }: PluginRow): void {
    if (away === null) this.#db.plugins.set(id, { away: this.#seen.get(id) ?? ran ?? '' });
  }

  /**
   * Whoever writes a plugin changes its files all the time. But where the folder was away, another
   * one can stand there by now, and that is one that somebody else made, also while it is off. That
   * they had it on stays known, to say why it is off.
   */
  #lookIfTheirs({ id, away }: PluginRow, files: string): void {
    this.#seen.set(id, files);
    if (away !== null) this.#db.plugins.set(id, away === files ? { away: null } : STRANGER);
  }

  #read(name: string, path: string): PluginFolder {
    const { appVersion, registry } = this.#options;
    const folder = readPluginFolder(path, appVersion);
    const { json } = folder;
    if (!json) return folder;
    if (json.id !== name) {
      throw new PluginProblem(
        `Its id is “${json.id}”, so its folder has to be called that and not “${name}”.`,
      );
    }
    this.#db.plugins.save(json);
    const wrong = registry.problemWith(manifestOf(json));
    if (wrong !== null) folder.problem ??= new PluginProblem(wrong).notice;
    return folder;
  }

  #writeErrors(id: string, { path, files, problem, read }: Found): void {
    const isAsItWas = this.#hasOtherFiles(id);
    const runs = this.#running.has(id)
      ? isAsItWas
        ? 'as_it_was'
        : 'as_it_is'
      : isAsItWas
        ? 'not_yet'
        : 'not';
    this.#errors.write(id, { folder: path, problem, read: [JSON_FILE, ...read], files, runs });
  }

  /** Whether one that is on has other files by now than when the window started. */
  #hasOtherFiles(id: string): boolean {
    const loaded = this.#loaded.get(id);
    return loaded !== undefined && loaded !== this.#found.get(id)?.files;
  }

  #problemOfCode(id: string): ServerMessage | null {
    const found = this.#found.get(id);
    try {
      if (found) found.read = found.code.check();
      return null;
    } catch (err) {
      return problemOf(err);
    }
  }

  #stopAll(): void {
    this.#running = new Set();
    this.#loaded.clear();
    this.#options.registry.setAdded([]);
  }

  /** Which ones run from now on. */
  #decide(): void {
    const { registry } = this.#options;
    this.#stopAll();
    if (this.#isPaused) return;
    const aids: SkillDefinition[] = [];
    for (const [id, folder] of this.#found) {
      if (!this.#db.plugins.get(id)?.isOn || !this.#isAgreed(id)) continue;
      this.#loaded.set(id, folder.files);
      const { manifest } = folder;
      if (!manifest || folder.problem !== null) continue;
      // Two of them can be fine alone and not together.
      const problem = registry.problemWith(manifest);
      if (problem === null) {
        this.#running.add(id);
        this.#haveFiles(id, folder);
        aids.push(...folder.aids);
        registry.setAdded([...registry.added, manifest], aids);
        continue;
      }
      folder.problem = new PluginProblem(problem).notice;
      this.#writeErrors(id, folder);
    }
  }

  #haveFiles(id: string, { path }: Found): void {
    const row = this.#db.plugins.get(id);
    // The next change is news, also one to files that they were told of before.
    if (row?.toldFiles) this.#db.plugins.set(id, { toldFiles: null });
    if (row?.isOwn) this.#giveApi(path);
  }

  /** For whoever writes the one in this folder. */
  #giveApi(path: string): void {
    try {
      refreshApi(this.#options.kitDir, path);
    } catch (err) {
      console.warn(`[fairuz] ${path} could not get the API of this version:`, err);
    }
  }

  #all(): AddedPlugin[] {
    const { registry } = this.#options;
    const known = this.#db.plugins.list().filter(({ id }) => !registry.isOurs(id));
    const rows = new Map(known.map((row) => [row.id, row]));
    const ids = [...new Set([...this.#found.keys(), ...rows.keys()])].sort();
    return ids.flatMap((id) => {
      const found = this.#found.get(id);
      const row = rows.get(id);
      const saved = row ? this.#db.items.countsOf(id) : [];
      // There is nothing to say of one that is away, until it is back.
      if (!found && saved.length === 0) return [];
      const offByChange =
        !found || !row?.isOn || this.#isAgreed(id)
          ? null
          : row.toldFiles === found.files
            ? 'told'
            : 'new';
      return {
        id,
        json: row?.json ?? found?.json ?? null,
        icons: found?.icons ?? {},
        files: found?.files ?? null,
        isThere: found !== undefined,
        isOn: row !== undefined && row.isOn && this.#isAgreed(id),
        isAgreed: this.#isAgreed(id),
        // Not where they are told of a change: that one they know.
        isNew: offByChange === null && !row?.isOwn && (row?.agreedFiles ?? null) === null,
        offByChange,
        isOwn: row?.isOwn ?? false,
        isChanged: found !== undefined && this.#hasOtherFiles(id),
        problem: found?.problem ?? this.#notLoaded.get(id) ?? null,
        saved,
      };
    });
  }

  /**
   * So that whoever writes a plugin reads what is wrong as soon as they save. It looks now and then,
   * as `watch` of Node stops for all of them at one folder that can't be read, and says nothing of
   * one that is a link.
   */
  #watch(): void {
    if (this.#looking || this.#options.dir === null) return;
    let looked = this.#state();
    let last = looked;
    const look = () => {
      const start = performance.now();
      const now = this.#state();
      // Whoever saves several files is not done yet.
      const isSettled = now === last;
      last = now;
      later((performance.now() - start) / LOOKING_SHARE);
      if (!isSettled || now === looked) return;
      looked = now;
      this.#scan();
      this.#options.onChanged?.();
    };
    const later = (ms: number) => {
      this.#looking = setTimeout(look, Math.max(LOOK_MS, ms));
      this.#looking.unref();
    };
    later(LOOK_MS);
  }

  /**
   * What folders there are, and what is in those that somebody may be writing: whose files may
   * change, and that nobody said yes to yet, as Settings may show what is wrong with them. The others
   * are read when Settings lists them and when the window starts.
   */
  #state(): string {
    const { dir } = this.#options;
    const own = new Set(this.#db.plugins.list().flatMap(({ id, isOwn }) => (isOwn ? [id] : [])));
    const written = [...this.#found.keys()].filter((id) => own.has(id) || !this.#isAgreed(id));
    return JSON.stringify([
      this.#entries(),
      written.map((id) => {
        const files = isFolder(join(dir!, id)) && filesOf(join(dir!, id));
        if (files && own.has(id)) this.#seen.set(id, files);
        return files;
      }),
    ]);
  }
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    // Such as a link that leads nowhere, or to itself.
    return false;
  }
}

const nameplate = ({ name, version, author }: PluginJson): PluginNameplate => ({
  name,
  version,
  author,
});
