import { existsSync, mkdirSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

/**
 * Run before every test file: whatever a test forgets to replace, it finds no home with the chats,
 * accounts and projects of whoever runs the tests, and none of the AI apps on their PATH. Not in `/tmp`, which Fairuz
 * refuses to keep data in.
 */
const CLIS = ['agy', 'claude', 'codex', 'opencode'];

const home = resolve(import.meta.dirname, '../../../../.vitest-tmp/home');
mkdirSync(home, { recursive: true });
process.env.HOME = home;
process.env.USERPROFILE = home;
for (const name of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME']) {
  delete process.env[name];
}
const hasCli = (dir: string) =>
  CLIS.some((cli) => ['', '.exe', '.cmd'].some((end) => existsSync(join(dir, cli + end))));
process.env.PATH = (process.env.PATH ?? '')
  .split(delimiter)
  .filter((dir) => !hasCli(dir))
  .join(delimiter);
