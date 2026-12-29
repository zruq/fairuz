import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { isAlive, readPids, waitUntil } from '../test-support.ts';
import { readLoginShellPath } from './login-path.ts';

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'fairuz-login-path-'));
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(home, { recursive: true, force: true });
});

/** A stand-in login shell: runs `profile`, then the command it was given, like a real one. */
function fakeShell(profile: string): string {
  const path = join(home, 'fake-shell');
  writeFileSync(path, `#!/bin/sh\nfor last; do :; done\n${profile}\nexec /bin/sh -c "$last"\n`);
  chmodSync(path, 0o755);
  return path;
}

const env = () => ({ HOME: home, PATH: '/usr/bin:/bin' });

describe.skipIf(process.platform === 'win32')('readLoginShellPath', () => {
  it('reads the PATH a real shell profile builds, as nvm’s does', async () => {
    const nvmBin = join(home, '.nvm/versions/node/v24.0.0/bin');
    mkdirSync(nvmBin, { recursive: true });
    writeFileSync(join(home, '.bash_profile'), '. ~/.bashrc\n');
    // Like Debian's default .bashrc: nothing past this line counts for a non-interactive shell.
    writeFileSync(
      join(home, '.bashrc'),
      `case $- in *i*) ;; *) return ;; esac\nexport PATH="${nvmBin}:$PATH"\n`,
    );
    const bash = ['/bin/bash', '/usr/bin/bash', '/usr/local/bin/bash'].find(existsSync);
    if (!bash) return;
    const dirs = await readLoginShellPath({ shell: bash, env: env() });
    expect(dirs?.[0]).toBe(nvmBin);
    expect(dirs).toContain('/usr/bin');
  });

  it('ignores a noisy profile, and entries that are not absolute folders', async () => {
    const job = join(home, 'job');
    const shell = fakeShell(`
echo "Welcome back! PATH=/not/this"
printf 'no newline \\033[1m'
echo "a warning" >&2
sleep 60 &
echo $! > '${job}'
PATH="/opt/tools/bin:.::relative/bin:$PATH"; export PATH`);
    expect(await readLoginShellPath({ shell, env: env() })).toEqual([
      '/opt/tools/bin',
      '/usr/bin',
      '/bin',
    ]);
    // The background job still holds the output open; it must not hold up the answer.
    const [pid] = readPids(job);
    expect(isAlive(pid!)).toBe(true);
    process.kill(pid!);
  });

  it('gives up on a slow profile, and stops it', async () => {
    const pids = join(home, 'pids');
    const shell = fakeShell(`trap '' TERM; echo $$ > '${pids}'; sleep 60`);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const reading = readLoginShellPath({ shell, env: env(), timeoutMs: 300 });
    while (readPids(pids).length === 0) await after(10);
    vi.advanceTimersByTime(300);
    expect(await reading).toBeNull();
    vi.useRealTimers();
    const [pid] = readPids(pids);
    await waitUntil(() => !isAlive(pid!));
  });

  it('answers null when the shell fails or is missing', async () => {
    expect(await readLoginShellPath({ shell: fakeShell('exit 1'), env: env() })).toBeNull();
    expect(await readLoginShellPath({ shell: join(home, 'nope'), env: env() })).toBeNull();
    expect(await readLoginShellPath({ shell: 'bash', env: env() })).toBeNull();
  });

  it('answers null when Node refuses to start the shell at all', async () => {
    // These two spawn errors (ENOTDIR) are thrown instead of emitted.
    expect(await readLoginShellPath({ shell: '/bin/sh/', env: env() })).toBeNull();
    const file = join(home, 'a-file');
    writeFileSync(file, '');
    const { HOME } = process.env;
    process.env.HOME = file;
    try {
      expect(await readLoginShellPath({ shell: '/bin/sh', env: env() })).toBeNull();
    } finally {
      process.env.HOME = HOME;
    }
  });

  it('runs the profile without Fairuz’s own variables', async () => {
    const seen = join(home, 'seen');
    const shell = fakeShell(`env > '${seen}'`);
    await readLoginShellPath({
      shell,
      env: { ...env(), FAIRUZ_SESSION_TOKEN: 'secret', ELECTRON_RUN_AS_NODE: '1' },
    });
    expect(readFileSync(seen, 'utf8')).not.toMatch(/FAIRUZ_|ELECTRON_RUN_AS_NODE/);
  });
});
