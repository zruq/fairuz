import { mkdtempSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeLeftover } from '../managed-files.ts';

/** With the six letters and digits that `mkdtemp` puts after a name. */
const PROMPT_FOLDER = /^fairuz-(?:claude|opencode)-[A-Za-z0-9]{6}$/;
/** Another Fairuz, such as a checkout beside the installed app, can be in the middle of a reply. */
const OLD_MS = 24 * 60 * 60 * 1000;

/** A new folder for the system prompt of a turn, which has in it what the learner wrote of themselves. */
export const makePromptFolder = (cli: 'claude' | 'opencode'): string =>
  mkdtempSync(join(tmpdir(), `fairuz-${cli}-`));

/** Removes those that stayed when Fairuz was killed in the middle of a reply. Never fails. */
export async function removeOldPromptFolders(): Promise<void> {
  const dir = tmpdir();
  for (const name of await readdir(dir).catch(() => [])) {
    if (!PROMPT_FOLDER.test(name)) continue;
    const path = join(dir, name);
    // Everybody on the computer can put something there, a link as well.
    const about = await lstat(path).catch(() => null);
    if (!about?.isDirectory() || (process.getuid && about.uid !== process.getuid())) continue;
    if (Date.now() - about.mtimeMs > OLD_MS) await removeLeftover(path);
  }
}
