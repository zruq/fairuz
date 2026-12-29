import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolveUiLocale } from '@fairuz/contracts';
import { app, dialog, type MessageBoxOptions } from 'electron';
import { isFromStore, resolveUserDataDir } from './bootstrap.ts';
import {
  DELETING_SWITCH,
  deleteData,
  deletedMessage,
  deleteInstallers,
  forgetDeletion,
  isDeletionNoted,
  languageOfNote,
  notDeletedMessage,
} from './delete-everything.ts';
import { detectPackaging } from './install-update.ts';

/** How often, and how long apart, to look whether the Fairuz before this one has ended. */
const LOOKS = 10;
const BETWEEN_LOOKS_MS = 300;

// Chromium already follows an explicit `--user-data-dir`. That folder can have other things in it.
const isFolderGiven = app.commandLine.hasSwitch('user-data-dir');
const isForThis = app.commandLine.hasSwitch(DELETING_SWITCH);
// Before anything reads it: the single-instance lock is kept in this folder.
if (!isFolderGiven) {
  const userDataDir = resolveUserDataDir({
    packaged: app.isPackaged,
    platform: process.platform,
    appDataDir: app.getPath('appData'),
    localAppDataDir: process.env.LOCALAPPDATA,
    isFromStore,
    homeDir: app.getPath('home'),
  });
  mkdirSync(userDataDir, { recursive: true, mode: 0o700 });
  app.setPath('userData', userDataDir);
}

const dataDir = app.getPath('userData');
// Nothing of Fairuz itself may be loaded then: it would open files in the folder that has to go.
if (!isFolderGiven && isDeletionNoted(dataDir)) await finishDeletion();
// Another start was faster. An empty Fairuz is not what they asked for.
else if (isForThis) app.exit(0);
else await import('./main.ts');

/**
 * See `delete-everything.ts`. Not to be waited for beyond the first part: Electron is only ready once this
 * file has run.
 */
async function finishDeletion(): Promise<void> {
  if (!(await isAlone())) {
    app.exit(0);
    return;
  }
  // Windows keeps a file of the lock open in the folder.
  app.releaseSingleInstanceLock();
  // The browser gets a folder that is not theirs for this run.
  const elsewhere = mkdtempSync(join(tmpdir(), 'fairuz-'));
  for (const path of ['userData', 'sessionData', 'crashDumps'] as const) {
    app.setPath(path, elsewhere);
  }
  process.on('exit', () => {
    try {
      rmSync(elsewhere, { recursive: true, force: true });
    } catch {
      // Windows still has it open. There is nothing of theirs in it.
    }
  });
  void app
    .whenReady()
    .then(deleteAndTell)
    .catch((err: unknown) => console.error('[fairuz] deleting everything:', err))
    .finally(() => app.exit(0));
}

/**
 * Somebody can open Fairuz again while the one that was asked to delete everything is still stopping. That
 * is for the start after it, which waits for its end. A checkout has no lock (`main.ts`).
 */
async function isAlone(): Promise<boolean> {
  for (let look = 0; app.isPackaged && !app.requestSingleInstanceLock(); look++) {
    if (!isForThis || look === LOOKS) return false;
    await sleep(BETWEEN_LOOKS_MS);
  }
  return true;
}

async function deleteAndTell(): Promise<void> {
  const language =
    languageOfNote(dataDir) ?? resolveUiLocale('system', app.getPreferredSystemLanguages());
  const say = async (message: MessageBoxOptions) =>
    (await dialog.showMessageBox({ title: 'Fairuz', ...message })).response;
  while (!(await deleteData(dataDir))) {
    if ((await say(notDeletedMessage(language, dataDir))) !== 0) {
      await forgetDeletion(dataDir);
      return;
    }
    // This question can stand there for days. Meanwhile another start can have asked the same and been told
    // to leave the rest, and what is there now is theirs again.
    if (!isDeletionNoted(dataDir)) return;
  }
  if (app.isPackaged) await deleteInstallers();
  const packaging = detectPackaging({
    packaged: app.isPackaged,
    isFromStore,
    hasSwitch: (name) => app.commandLine.hasSwitch(name),
    platform: process.platform,
    env: process.env,
    execPath: process.execPath,
    resourcesDir: process.resourcesPath,
  });
  // Windows removes one from the Store in the same place as the others.
  await say(deletedMessage(language, isFromStore ? { kind: 'nsis' } : packaging));
}
