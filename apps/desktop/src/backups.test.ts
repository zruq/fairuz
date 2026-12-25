import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { backupName, chooseBackupPlace, followRestarts } from './backups.ts';

const showSaveDialog = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ dialog: { showSaveDialog } }));

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'fairuz-backups-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('restarts only when the server asks for that', () => {
  const server = new EventEmitter();
  const restart = vi.fn();
  followRestarts(server as never, restart);
  server.emit('message', { kind: 'plugins.paused', isPaused: true });
  expect(restart).not.toHaveBeenCalled();
  server.emit('message', { kind: 'restart.request' });
  expect(restart).toHaveBeenCalledOnce();
});

it('names a backup by the day', () => {
  expect(backupName(new Date(2027, 0, 5, 23, 59))).toBe('Fairuz 2027-01-05.zip');
});

it('saves as a zip, but never over a file nobody was asked about', async () => {
  const choose = (filePath: string) => {
    showSaveDialog.mockResolvedValueOnce({ filePath });
    return chooseBackupPlace({} as never, dir);
  };
  expect(await choose('')).toBeNull();
  expect(await choose(join(dir, 'Mine.ZIP'))).toBe(join(dir, 'Mine.ZIP'));
  expect(await choose(join(dir, 'Mine'))).toBe(join(dir, 'Mine.zip'));
  writeFileSync(join(dir, 'Mine.zip'), '');
  expect(await choose(join(dir, 'Mine'))).toBe(join(dir, 'Mine'));
});
