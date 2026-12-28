import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import type { VendorCli } from './cli-env.ts';

/** Where the scripts look first: they run in the same environment. */
function folderFrom(variable: string, usual: string): string {
  const given = process.env[variable];
  return given && isAbsolute(given) ? given : usual;
}

/**
 * What a vendor's install script puts on the computer, the program first. The folder of the company, such
 * as `.codex`, also has chats, settings and the sign-in, which other apps may share, so never all of it. Each
 * is named in full: beside a program there can be those of others. The uninstaller for Windows removes the
 * same (`apps/desktop/resources/installer.nsh`).
 */
function filesOf(cli: VendorCli): string[] {
  const home = homedir();
  const bin = join(home, '.local', 'bin');
  const isWindows = process.platform === 'win32';
  const local = process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local');
  const exe = isWindows ? `${cli}.exe` : cli;
  switch (cli) {
    case 'claude':
      return [
        join(bin, exe),
        join(folderFrom('XDG_DATA_HOME', join(home, '.local', 'share')), 'claude'),
      ];
    case 'codex': {
      // On Windows the folder of the command is only a link, which would lead nowhere then.
      const linked = join(local, 'Programs', 'OpenAI', 'Codex', 'bin');
      const commands = isWindows
        ? [join(linked, exe), linked]
        : [join(bin, exe), join(bin, 'codex-code-mode-host')];
      const packages = join(folderFrom('CODEX_HOME', join(home, '.codex')), 'packages');
      return [...commands, join(packages, 'standalone')];
    }
    case 'opencode':
      return [join(home, '.opencode', 'bin', exe), join(home, '.opencode', 'bin', 'opencode2')];
    case 'agy':
      return [isWindows ? join(local, 'agy', 'bin', exe) : join(bin, exe)];
  }
}

/** Also when only a part of it is there, which an install that was stopped can leave. */
export const isCliInstalled = (cli: VendorCli): boolean =>
  filesOf(cli).some((path) => existsSync(path));

export async function uninstallCli(cli: VendorCli): Promise<void> {
  // One after the other: Windows refuses the program while it is open, and then all of it is still there.
  // One that Fairuz just stopped can take a moment to end. Without `recursive` nothing is tried again.
  for (const path of filesOf(cli)) {
    await rm(path, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
}
