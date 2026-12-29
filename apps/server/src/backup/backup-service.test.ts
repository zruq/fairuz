import { once } from 'node:events';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BackupState, FoundBackup } from '@fairuz/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import type { RunningFairuzServer } from '../server.ts';
import { callRpc, createTestDir, removeTestDir } from '../test-support.ts';
import { Archive, type Pouring } from './archive.ts';
import { startAfterRestore } from './start-after-restore.ts';
import { stagedDir } from './swap-data.ts';
import { filledFairuz } from './testing.ts';

let dir: string;
let running: RunningFairuzServer[];
/** How often a server asked for another one in its place. */
let restarts: number;
beforeEach(() => {
  dir = createTestDir('backup-service-');
  running = [];
  restarts = 0;
});
afterEach(async () => {
  for (const server of running) await server.close();
  vi.restoreAllMocks();
  removeTestDir(dir);
});

/** The next one goes on until it is stopped, however soon it would be over. */
function lastsUntilStopped(kind: 'save' | 'restore') {
  const goOn = async ({ signal }: Pouring = {}) => {
    if (!signal!.aborted) await once(signal!, 'abort');
    signal!.throwIfAborted();
  };
  if (kind === 'save') {
    vi.spyOn(Archive.prototype, 'check').mockImplementationOnce((_name, job) => goOn(job));
  } else {
    vi.spyOn(Archive.prototype, 'extract').mockImplementationOnce((_name, _to, job) => goOn(job));
  }
}

async function start(name: string): Promise<RunningFairuzServer> {
  const dataDir = join(dir, name);
  const server = await startAfterRestore({
    dataDir,
    dbPath: join(dataDir, 'fairuz.sqlite'),
    watchSkills: false,
    restart: () => restarts++,
  });
  running.push(server);
  return server;
}
async function startAgain(server: RunningFairuzServer, name: string) {
  await server.close();
  running = running.filter((other) => other !== server);
  return start(name);
}
/** Fills a data folder as somebody would, and starts a server on it. */
async function filled(name: string) {
  const { db, library } = await filledFairuz(join(dir, name), name);
  await library.close();
  db.close();
  return start(name);
}
const place = (server: RunningFairuzServer, path: string) => ({
  fileId: server.library.givenFiles.give(path, 'save'),
});
const call = async (server: RunningFairuzServer, method: string, params = {}) =>
  ((await callRpc(server, `backup.${method}`, params)) as { state: BackupState }).state;
const isOver = (server: RunningFairuzServer) =>
  expect.poll(async () => (await call(server, 'state')).job, { timeout: 10_000 }).toBeNull();
const names = (server: RunningFairuzServer) => server.db.listProjects().map(({ name }) => name);

/** Saves everything of `server` through the window's calls, and gives the file. */
async function saved(server: RunningFairuzServer): Promise<string> {
  const target = join(dir, 'Fairuz.zip');
  const state = await call(server, 'save', place(server, target));
  expect(state.job).toMatchObject({ kind: 'save' });
  await isOver(server);
  return target;
}

it('takes everything to another computer, and back again', { timeout: 30_000 }, async () => {
  const there = await filled('there');
  const path = await saved(there);
  expect(await call(there, 'state')).toMatchObject({ problem: null, missing: 0, setAside: [] });
  expect(Date.parse((await call(there, 'state')).lastSavedAt!)).toBeGreaterThan(Date.now() - 6e4);

  let here = await filled('here');
  const { found } = (await callRpc(here, 'backup.look', {
    fileId: here.library.givenFiles.give(path),
  })) as { found: FoundBackup };
  expect(found.about.projects).toBe(1);
  await call(here, 'restore', { fileId: found.fileId });
  await expect.poll(() => restarts, { timeout: 10_000 }).toBe(1);
  // Nothing else may begin before the other server is there.
  await expect(call(here, 'state')).resolves.toMatchObject({ job: { kind: 'restore' } });
  await expect(saved(here)).rejects.toThrow();
  expect(names(here)).toEqual(['About the here']);

  here = await startAgain(here, 'here');
  expect(names(here)).toEqual(['About the there']);
  expect(here.profile.getProfile().content).toContain('I like the there');
  const [aside] = (await call(here, 'state')).setAside;
  expect(aside).toMatchObject({ projects: 1 });

  // What was done since goes along when they go back, and can be got again.
  here.db.createProject({ name: 'Made since' });
  await call(here, 'goBack', { id: aside!.id });
  await expect.poll(() => restarts).toBe(2);
  here = await startAgain(here, 'here');
  expect(names(here)).toEqual(['About the here']);
  const [other, ...none] = (await call(here, 'state')).setAside;
  expect(other).toMatchObject({ projects: 2 });
  expect(none).toEqual([]);
  expect((await call(here, 'deleteSetAside', { id: other!.id })).setAside).toEqual([]);
  expect(readdirSync(join(dir, 'here'))).not.toContain('restore');
});

it('starts with what was there when the backup does not work after all', async () => {
  const path = await saved(await filled('there'));
  let here = await filled('here');
  await call(here, 'restore', { fileId: here.library.givenFiles.give(path) });
  await expect.poll(() => restarts, { timeout: 10_000 }).toBe(1);
  writeFileSync(join(stagedDir(join(dir, 'here')), 'fairuz.sqlite'), 'not a database any more');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  here = await startAgain(here, 'here');
  expect(names(here)).toEqual(['About the here']);
  expect(await call(here, 'state')).toMatchObject({
    job: null,
    problem: { kind: 'restore', error: { code: 'backup_failed' } },
    setAside: [],
  });
});

it('has the old data whole after a start that failed with the new', async () => {
  const there = await filled('there');
  // Nothing checks this before the start, which cannot read it.
  there.db.db.exec("INSERT INTO plugins (id, json) VALUES ('timer', 'not json');");
  const { id } = there.db.listThreads({ projectId: there.db.listProjects()[0]!.id })[0]!;
  const [message] = there.db.listMessages(id);
  for (let i = 0; i < 100; i++) {
    // Empty side chats, which a start sweeps away: it writes before it fails.
    const side = there.db.createThread({
      ...there.db.getThread(id)!,
      title: `Side ${i}`,
      ai: undefined,
    });
    there.db.db
      .prepare("UPDATE threads SET parent_message_id = ?, updated_at = '2026-01-01' WHERE id = ?")
      .run(message!.id, side.id);
  }
  const path = await saved(there);
  let here = await filled('here');
  for (let i = 0; i < 200; i++) here.db.createProject({ name: `Mine ${i} ${'x'.repeat(500)}` });
  const before = names(here).toSorted();
  await call(here, 'restore', { fileId: here.library.givenFiles.give(path) });
  await expect.poll(() => restarts, { timeout: 10_000 }).toBe(1);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  for (let i = 0; i < 2; i++) {
    here = await startAgain(here, 'here');
    expect(names(here).toSorted()).toEqual(before);
    expect(here.db.db.prepare('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }]);
  }
});

it('can be stopped and begun again, and tells a file to read from a place to save', async () => {
  const path = await saved(await filled('there'));
  const here = await filled('here');
  const fileId = here.library.givenFiles.give(path);
  lastsUntilStopped('restore');
  await call(here, 'restore', { fileId });
  await call(here, 'stop');
  expect(restarts).toBe(0);
  await expect(call(here, 'save', { fileId })).rejects.toThrow();
  await call(here, 'restore', { fileId });
  await expect.poll(() => restarts, { timeout: 10_000 }).toBe(1);
});

it('says why one did not work, and forgets that with the next', async () => {
  const here = await filled('here');
  const wrong = join(dir, 'diary.zip');
  writeFileSync(wrong, 'Dear diary');
  const give = (path: string) => ({ fileId: here.library.givenFiles.give(path) });
  expect(await callRpc(here, 'backup.look', give(wrong))).toEqual({ found: null });
  await call(here, 'restore', give(wrong));
  await isOver(here);
  expect(await call(here, 'state')).toMatchObject({
    problem: { kind: 'restore', error: { code: 'backup_damaged' } },
  });
  expect(restarts).toBe(0);

  vi.spyOn(console, 'error').mockImplementation(() => {});
  await call(here, 'save', place(here, join(dir, 'away', 'Fairuz.zip')));
  await isOver(here);
  expect(await call(here, 'state')).toMatchObject({
    problem: { kind: 'save', error: { code: 'backup_failed' } },
    lastSavedAt: null,
  });
  await saved(here);
  expect(await call(here, 'state')).toMatchObject({ problem: null });
});

it('can be stopped, and stops when the app does', async () => {
  const here = await filled('here');
  const target = join(dir, 'Fairuz.zip');
  const begin = () => {
    lastsUntilStopped('save');
    return call(here, 'save', place(here, target));
  };
  await begin();
  expect(await call(here, 'stop')).toMatchObject({ job: null, problem: null, lastSavedAt: null });
  await begin();
  expect(here.activity().backup).toBe(true);
  const next = await startAgain(here, 'here');
  expect(existsSync(target)).toBe(false);
  expect(readdirSync(dir)).toEqual(['here']);
  // They may believe that there is one.
  expect(await call(next, 'state')).toMatchObject({
    problem: { kind: 'save', error: { code: 'backup_cut_off' } },
  });
});
