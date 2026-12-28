import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { lstat, readdir, rm, rmdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { type UiLocale, UiLocaleSchema } from '@fairuz/contracts';
import type { MessageBoxOptions } from 'electron';
import type { Packaging } from './install-update.ts';

/**
 * “Delete everything”, in the settings. The browser has files open in the data folder for as long as
 * Fairuz runs, and Windows deletes none of those. So Fairuz leaves a note, ends, and starts again only to
 * delete the folder (`start.ts`). While the note is there, any start goes on with that.
 */
const NOTE = 'delete-everything';
/** Not a note yet, and deletes nothing. */
const DRAFT = `${NOTE}.new`;

/** Given to the start that is only for this. By itself it deletes nothing. */
export const DELETING_SWITCH = 'finish-deleting';

/** The browser's own folder, and what says which Fairuz has the data. They are in use until the very end. */
export const OF_THE_BROWSER = 'browser';
const IN_USE = [
  OF_THE_BROWSER,
  'lockfile',
  'SingletonCookie',
  'SingletonLock',
  'SingletonSocket',
] as const;

/** Others have a file open for a moment, such as a virus scanner. Without `recursive` nothing is tried again. */
const TRY_AGAIN = { recursive: true, force: true, maxRetries: 8, retryDelay: 100 } as const;

/**
 * Finds out whether the deletion can be noted, before the AI tools go, by writing all of it but its name.
 * `language` is the one of the app, which nobody knows any more once its data is gone.
 */
export function prepareNote(dataDir: string, language: UiLocale): void {
  const draft = join(dataDir, DRAFT);
  try {
    writeFileSync(draft, language, { mode: 0o600 });
  } catch (err) {
    // On a full disk, a part of it can be there.
    rmSync(draft, { force: true });
    throw err;
  }
}

/** All or nothing, and it needs no room on the disk. */
export const noteDeletion = (dataDir: string): void =>
  renameSync(join(dataDir, DRAFT), join(dataDir, NOTE));

export const isDeletionNoted = (dataDir: string): boolean => existsSync(join(dataDir, NOTE));

/** Lets Fairuz start again with what could not be deleted. */
export const forgetDeletion = (dataDir: string): Promise<void> =>
  rm(join(dataDir, NOTE), TRY_AGAIN);

export function languageOfNote(dataDir: string): UiLocale | null {
  try {
    return UiLocaleSchema.safeParse(readFileSync(join(dataDir, NOTE), 'utf8')).data ?? null;
  } catch {
    return null;
  }
}

async function namesIn(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

/** Of a link to another folder, only the link goes. */
async function deleteAllBut(dataDir: string, kept: readonly string[]): Promise<void> {
  const going = (await namesIn(dataDir)).filter((name) => !kept.includes(name));
  const tried = await Promise.allSettled(going.map((name) => rm(join(dataDir, name), TRY_AGAIN)));
  for (const one of tried) {
    if (one.status === 'rejected') console.error('[fairuz] deleting everything:', one.reason);
  }
}

/** What can go while Fairuz still runs. */
export async function deleteMost(dataDir: string): Promise<void> {
  await deleteAllBut(dataDir, [NOTE, ...IN_USE]).catch((err: unknown) => {
    console.error('[fairuz] deleting everything:', err);
  });
}

/**
 * Deletes the data folder, and says whether nothing of it is left. The note goes last, so that a deletion
 * that was cut off is finished.
 */
export async function deleteData(dataDir: string): Promise<boolean> {
  try {
    await deleteAllBut(dataDir, [NOTE]);
    if ((await namesIn(dataDir)).some((name) => name !== NOTE)) return false;
    await forgetDeletion(dataDir);
  } catch (err) {
    console.error('[fairuz] deleting everything:', err);
    return false;
  }
  // Only when it is empty: from here on, a new Fairuz can have begun in it. It can also be open somewhere.
  await removeEmpty(dataDir).catch(() => undefined);
  return true;
}

/** A folder, or the link in its place. */
async function removeEmpty(dir: string): Promise<void> {
  if ((await lstat(dir)).isSymbolicLink()) await rm(dir);
  else await rmdir(dir);
}

/** Where `electron-updater` keeps the installers it downloaded (`name` in `electron-builder.yml`). */
export async function deleteInstallers(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const home = homedir();
  const cache =
    process.platform === 'win32'
      ? (env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'))
      : process.platform === 'darwin'
        ? join(home, 'Library', 'Caches')
        : env.XDG_CACHE_HOME || join(home, '.cache');
  await rm(join(cache, 'fairuz-updater'), TRY_AGAIN).catch(() => undefined);
}

interface Words {
  done: string;
  /** How to get rid of the app itself, which it can't do. */
  app: Record<Packaging['kind'], string>;
  failed: string;
  why: string;
  again: string;
  /** Fairuz opens again then, with what is left. */
  leave: string;
  close: string;
}

const WORDS: Record<UiLocale, Words> = {
  en: {
    done: 'Everything you had in Fairuz is deleted.',
    app: {
      nsis: 'To remove Fairuz too, open the settings of Windows and uninstall it under Apps.',
      mac: 'To remove Fairuz too, drag it from Applications to the Trash.',
      appimage: 'To remove Fairuz too, delete this file:',
      deb: 'To remove Fairuz too, type this into a terminal:',
    },
    failed: 'Not everything could be deleted.',
    why: 'A file may still be open. Close it, then try again. What is left is in this folder:',
    again: 'Try again',
    leave: 'Leave the rest',
    close: 'Close',
  },
  fr: {
    done: 'Tout ce que vous aviez dans Fairuz est supprimé.',
    app: {
      nsis: 'Pour supprimer aussi Fairuz, ouvrez les paramètres de Windows et désinstallez-la sous Applications.',
      mac: 'Pour supprimer aussi Fairuz, faites-la glisser d’Applications vers la corbeille.',
      appimage: 'Pour supprimer aussi Fairuz, supprimez ce fichier :',
      deb: 'Pour supprimer aussi Fairuz, tapez ceci dans un terminal :',
    },
    failed: 'Tout n’a pas pu être supprimé.',
    why: 'Un fichier est peut-être encore ouvert. Fermez-le, puis réessayez. Ce qui reste est dans ce dossier :',
    again: 'Réessayer',
    leave: 'Laisser le reste',
    close: 'Fermer',
  },
  ar: {
    done: 'حُذف كل ما كان لديك في فيروز.',
    app: {
      nsis: 'لإزالة فيروز نفسه، افتح إعدادات Windows وأزله من «التطبيقات».',
      mac: 'لإزالة فيروز نفسه، اسحبه من مجلد التطبيقات إلى سلة المهملات.',
      appimage: 'لإزالة فيروز نفسه، احذف هذا الملف:',
      deb: 'لإزالة فيروز نفسه، اكتب هذا في الطرفية:',
    },
    failed: 'تعذّر حذف كل شيء.',
    why: 'ربما ما زال أحد الملفات مفتوحًا. أغلقه ثم حاول من جديد. ما بقي موجود في هذا المجلد:',
    again: 'حاول من جديد',
    leave: 'اترك ما بقي',
    close: 'إغلاق',
  },
};

/** The first button tries again, and the second leaves the rest. */
export function notDeletedMessage(language: UiLocale, dataDir: string): MessageBoxOptions {
  const { failed, why, again, leave } = WORDS[language];
  const detail = `${why}\n${dataDir}`;
  const buttons = [again, leave];
  return { type: 'warning', message: failed, detail, buttons, defaultId: 0, cancelId: 1 };
}

/** What to say when it is over. `packaging` is null for a checkout, which nobody has to remove. */
export function deletedMessage(language: UiLocale, packaging: Packaging | null): MessageBoxOptions {
  const words = WORDS[language];
  const line =
    packaging?.kind === 'appimage'
      ? `\n${packaging.path}`
      : packaging?.kind === 'deb'
        ? '\nsudo apt remove fairuz'
        : '';
  const detail = packaging ? words.app[packaging.kind] + line : '';
  return { type: 'info', message: words.done, detail, buttons: [words.close] };
}
