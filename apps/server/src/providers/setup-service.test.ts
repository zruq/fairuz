import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProviderSetupState, SetupProviderId } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { isAlive, readPids } from '../test-support.ts';
import {
  extractSignInUrl,
  ProviderSetupService,
  type ProviderSetupServiceOptions,
  vendorInstallCommand,
  vendorInstallScript,
} from './setup-service.ts';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fairuz-setup-test-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * A fake vendor CLI. `--version` succeeds only once `installed` exists (the fake install script
 * creates it); `login` prints a sign-in link and then waits for a code or exits on its own.
 */
function writeFakeCli(
  loginBehaviour: 'wait_for_code' | 'ask_again' | 'leave_browser_open' | 'succeed' | 'fail',
): string {
  const path = join(dir, 'fake-cli.mjs');
  const marker = join(dir, 'installed');
  writeFileSync(
    path,
    `
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
const [cmd] = process.argv.slice(2);
if (cmd === '--version') {
  if (existsSync(${JSON.stringify(marker)})) { console.log('fake 1.2.3'); process.exit(0); }
  process.exit(127);
}
console.log('\\u001b[1mOpening browser to sign in…\\u001b[0m');
console.log('If the browser didn\\'t open, visit: https://claude.ai/oauth/authorize?code=true&state=abc.');
const behaviour = ${JSON.stringify(loginBehaviour)};
if (behaviour === 'succeed') { console.log('Login successful'); process.exit(0); }
if (behaviour === 'leave_browser_open') {
  // Holds on to this command's output, as a browser it opened would.
  const browser = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: 'inherit' });
  browser.unref();
  writeFileSync(${JSON.stringify(join(dir, 'browser'))}, String(browser.pid));
  console.log('Login successful');
  process.exit(0);
}
if (behaviour === 'fail') { console.error('Login failed: access denied'); process.exit(1); }
process.stdout.write('Paste code here if prompted > ');
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  if (chunk.trim() === 'good-code') { console.log('Login successful'); process.exit(0); }
  if (behaviour === 'ask_again') {
    console.log('Checking…');
    setTimeout(() => process.stdout.write('That code did not work. Paste code here > '), 150);
    return;
  }
  console.error('Invalid code'); process.exit(2);
});
setInterval(() => {}, 1000);
`,
  );
  return path;
}

function makeService(
  cliPath: string,
  overrides: Partial<ProviderSetupServiceOptions> = {},
): { service: ProviderSetupService; events: ProviderSetupState[] } {
  const events: ProviderSetupState[] = [];
  const marker = join(dir, 'installed');
  const service = new ProviderSetupService({
    emit: (state) => events.push(state),
    installedToolsDir: join(dir, 'installed-tools'),
    platform: 'linux',
    resolveCli: () => process.execPath,
    cliArgsPrefix: [cliPath],
    env: () => ({ ...process.env }),
    scriptCommand: () => ({
      command: process.execPath,
      args: ['-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ok')`],
    }),
    ...overrides,
  });
  return { service, events };
}

function waitFor(
  events: ProviderSetupState[],
  providerId: SetupProviderId,
  predicate: (state: ProviderSetupState) => boolean,
  timeoutMs = 10_000,
): Promise<ProviderSetupState> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      const match = events.find((event) => event.providerId === providerId && predicate(event));
      if (match) {
        resolve(match);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error(`Timed out; saw ${JSON.stringify(events.map((e) => e.phase))}`));
        return;
      }
      setTimeout(tick, 20);
    };
    tick();
  });
}

describe('vendor install commands', () => {
  it('uses each vendor’s official script, with PowerShell on Windows', () => {
    expect(vendorInstallCommand('claude_code', 'linux')).toBe(
      'curl -fsSL https://claude.ai/install.sh | bash',
    );
    expect(vendorInstallCommand('codex_cli', 'darwin')).toContain(
      'https://chatgpt.com/codex/install.sh',
    );
    expect(vendorInstallCommand('antigravity_cli', 'win32')).toBe(
      'irm https://antigravity.google/cli/install.ps1 | iex',
    );
  });
});

describe('vendor install scripts', () => {
  it('downloads the script before running it, so a failed download is not a finished install', () => {
    const posix = vendorInstallScript('claude_code', 'linux');
    expect(posix).toContain("curl -fsSL 'https://claude.ai/install.sh') || exit 97");
    expect(posix).toMatch(/\| bash$/);
    const windows = vendorInstallScript('codex_cli', 'win32');
    // Scoped to the download: the vendor's script must run as its one-liner would.
    expect(windows).not.toContain('$ErrorActionPreference');
    expect(windows).toContain('-ErrorAction Stop }');
    expect(windows).toContain('exit 97');
    expect(windows).toContain('Invoke-Expression $script');
  });
});

describe('extractSignInUrl', () => {
  const claudeHosts = /(?:^|\.)(?:claude\.ai|claude\.com|anthropic\.com)$/u;

  it('finds the vendor link through ANSI escapes and trailing punctuation', () => {
    expect(
      extractSignInUrl(
        '\u001b[2mvisit: https://claude.ai/oauth/authorize?x=1).\u001b[0m',
        claudeHosts,
      ),
    ).toBe('https://claude.ai/oauth/authorize?x=1');
  });

  it('ignores links to other hosts and lookalikes', () => {
    expect(extractSignInUrl('go to https://evil.example/claude.ai', claudeHosts)).toBeNull();
    expect(extractSignInUrl('go to https://claude.ai.evil.example/', claudeHosts)).toBeNull();
    expect(extractSignInUrl('go to http://claude.ai/', claudeHosts)).toBeNull();
  });
});

describe('ProviderSetupService', () => {
  it('installs with the vendor script, then verifies the CLI starts', async () => {
    const { service, events } = makeService(writeFakeCli('succeed'));
    const started = await service.install('claude_code');
    expect(started).toMatchObject({ operation: 'install', phase: 'running' });
    // The card times the install from here: the scripts report no progress of their own.
    expect(Number.isNaN(Date.parse(started.startedAt ?? ''))).toBe(false);
    expect(started.message?.message).toContain('keep using Fairuz');
    const done = await waitFor(events, 'claude_code', (s) => s.phase === 'succeeded');
    expect(done.message?.message).toContain('v1.2.3');
    expect(done.startedAt).toBe(started.startedAt);
    expect(service.get('claude_code').phase).toBe('succeeded');
  });

  it('names the tool it installs, not just the account the card is named for', async () => {
    const { service, events } = makeService(writeFakeCli('succeed'));
    const started = await service.install('codex_cli');
    expect(started.message?.message).toContain(
      'Installing Codex, the app Fairuz uses for ChatGPT.',
    );
    const done = await waitFor(events, 'codex_cli', (s) => s.phase === 'succeeded');
    expect(done.message?.message).toBe('Codex installed (v1.2.3). Next, sign in to ChatGPT.');
    expect(done.message).toMatchObject({
      code: 'setup_installed',
      params: { tool: 'Codex', version: '1.2.3', account: 'ChatGPT' },
    });
  });

  it('frees the install slot when the installer cannot be started', async () => {
    let attempts = 0;
    const { service } = makeService(writeFakeCli('succeed'), {
      scriptCommand: () => {
        attempts += 1;
        throw new Error('spawn EINVAL');
      },
    });
    const failed = await service.install('claude_code');
    expect(failed.phase).toBe('failed');
    expect(failed.message?.message).toContain('couldn’t start the Claude Code installer');
    expect(failed.message?.detail).toContain('spawn EINVAL');
    // Not stuck on "Checking…": a second click tries again.
    expect((await service.install('claude_code')).phase).toBe('failed');
    expect(attempts).toBe(2);
  });

  it('says before it starts that it can take a while', async () => {
    const { service, events } = makeService(writeFakeCli('succeed'));
    const started = await service.install('codex_cli');
    expect(started.message?.message).toContain('This can take a few minutes');
    await waitFor(events, 'codex_cli', (s) => s.phase === 'succeeded');
  });

  it('never reinstalls a CLI that already works', async () => {
    writeFileSync(join(dir, 'installed'), 'ok');
    let scriptRan = false;
    const { service } = makeService(writeFakeCli('succeed'), {
      scriptCommand: () => {
        scriptRan = true;
        return { command: process.execPath, args: ['-e', ''] };
      },
    });
    const state = await service.install('codex_cli');
    expect(state).toMatchObject({ phase: 'succeeded' });
    expect(state.message?.message).toContain('already installed');
    expect(scriptRan).toBe(false);
  });

  it('reports a failing installer with the end of its output', async () => {
    const { service, events } = makeService(writeFakeCli('succeed'), {
      scriptCommand: () => ({
        command: process.execPath,
        args: ['-e', "console.error('curl: (6) Could not resolve host'); process.exit(6)"],
      }),
    });
    await service.install('antigravity_cli');
    const failed = await waitFor(events, 'antigravity_cli', (s) => s.phase === 'failed');
    expect(failed.message?.message).toContain('exit code 6');
    expect(failed.message?.params).toEqual({ tool: 'Antigravity', exitCode: 6 });
    expect(failed.message?.detail).toContain('Could not resolve host');
  });

  it('says the download failed when the installer could not be fetched', async () => {
    const { service, events } = makeService(writeFakeCli('succeed'), {
      scriptCommand: () => ({
        command: process.execPath,
        args: ['-e', "console.error('curl: (6) Could not resolve host'); process.exit(97)"],
      }),
    });
    await service.install('claude_code');
    const failed = await waitFor(events, 'claude_code', (s) => s.phase === 'failed');
    expect(failed.message?.message).toContain('Couldn’t download the Claude Code installer');
    expect(failed.message?.detail).toContain('Could not resolve host');
  });

  it('runs one installer when Install is pressed twice', async () => {
    let scriptRuns = 0;
    const marker = join(dir, 'installed');
    const { service, events } = makeService(writeFakeCli('succeed'), {
      scriptCommand: () => {
        scriptRuns += 1;
        return {
          command: process.execPath,
          args: ['-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ok')`],
        };
      },
    });
    const [first, second] = await Promise.all([
      service.install('codex_cli'),
      service.install('codex_cli'),
    ]);
    expect(first.phase).toBe('running');
    expect(second.phase).toBe('running');
    await waitFor(events, 'codex_cli', (s) => s.phase === 'succeeded');
    expect(scriptRuns).toBe(1);
  });

  it('runs the installer without the variables Fairuz’s launchers set', async () => {
    const seen = join(dir, 'env.json');
    const cli = writeFakeCli('succeed');
    const { service, events } = makeService(cli, {
      env: undefined,
      scriptCommand: () => ({
        command: process.execPath,
        args: [
          '-e',
          `require('node:fs').writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.env))`,
        ],
      }),
    });
    process.env.APPIMAGE = '/opt/Fairuz.AppImage';
    process.env.FAIRUZ_TEST_ONLY = 'x';
    try {
      await service.install('claude_code');
      await waitFor(events, 'claude_code', (state) => state.phase === 'failed');
    } finally {
      delete process.env.APPIMAGE;
      delete process.env.FAIRUZ_TEST_ONLY;
    }
    const env = JSON.parse(readFileSync(seen, 'utf8')) as NodeJS.ProcessEnv;
    expect(env.PATH).toBeTruthy();
    expect(Object.keys(env)).not.toContain('APPIMAGE');
    expect(Object.keys(env)).not.toContain('FAIRUZ_TEST_ONLY');
  });

  it('stops a running install on cancel', async () => {
    const { service, events } = makeService(writeFakeCli('succeed'), {
      scriptCommand: () => ({
        command: process.execPath,
        args: ['-e', 'setInterval(() => {}, 1000)'],
      }),
    });
    await service.install('claude_code');
    // A second start while running returns the same operation instead of spawning another.
    expect((await service.install('claude_code')).phase).toBe('running');
    service.cancel('claude_code');
    const cancelled = await waitFor(events, 'claude_code', (s) => s.phase === 'cancelled');
    expect(cancelled.operation).toBe('install');
  });

  it('surfaces the sign-in link and passes a pasted code to the CLI', async () => {
    const { service, events } = makeService(writeFakeCli('wait_for_code'));
    await service.signIn('claude_code');
    const waiting = await waitFor(
      events,
      'claude_code',
      (s) => s.signInUrl !== null && s.acceptsCode,
    );
    expect(waiting.signInUrl).toBe('https://claude.ai/oauth/authorize?code=true&state=abc');
    service.submitSignInCode('claude_code', '  good-code ');
    const done = await waitFor(events, 'claude_code', (s) => s.phase === 'succeeded');
    expect(done).toMatchObject({ operation: 'sign_in', signInUrl: null, acceptsCode: false });
  });

  it('asks for a code again only when the CLI does', async () => {
    const { service, events } = makeService(writeFakeCli('ask_again'));
    await service.signIn('claude_code');
    await waitFor(events, 'claude_code', (s) => s.acceptsCode);
    events.length = 0;
    service.submitSignInCode('claude_code', 'bad-code');
    await waitFor(events, 'claude_code', (s) => s.acceptsCode);
    // Nothing in between: "Checking…" was not taken for another prompt.
    expect(events.map((event) => event.message?.code)).toEqual([
      'sign_in_checking_code',
      'sign_in_in_browser',
    ]);
    service.submitSignInCode('claude_code', 'good-code');
    await waitFor(events, 'claude_code', (s) => s.phase === 'succeeded');
  });

  it('finishes a sign-in while the browser it opened stays open', async () => {
    const { service, events } = makeService(writeFakeCli('leave_browser_open'));
    await service.signIn('claude_code');
    try {
      await waitFor(events, 'claude_code', (s) => s.phase === 'succeeded');
    } finally {
      const [browser] = readPids(join(dir, 'browser'));
      expect(isAlive(browser!)).toBe(true);
      process.kill(browser!);
    }
  });

  it('shows the whole link when it was printed in two pieces', async () => {
    const path = join(dir, 'slow-cli.mjs');
    writeFileSync(
      path,
      `process.stdout.write('Visit https://claude.ai/oauth/authorize?code=true&sta');
setTimeout(() => process.stdout.write('te=abc\\n'), 150);
setInterval(() => {}, 1000);`,
    );
    const { service, events } = makeService(path);
    await service.signIn('claude_code');
    const full = await waitFor(
      events,
      'claude_code',
      (s) => s.signInUrl?.endsWith('state=abc') ?? false,
    );
    expect(full.signInUrl).toBe('https://claude.ai/oauth/authorize?code=true&state=abc');
    service.cancel('claude_code');
    await waitFor(events, 'claude_code', (s) => s.phase === 'cancelled');
  });

  it('reports a sign-in the CLI rejected', async () => {
    const { service, events } = makeService(writeFakeCli('fail'));
    await service.signIn('claude_code');
    const failed = await waitFor(events, 'claude_code', (s) => s.phase === 'failed');
    expect(failed.message?.detail).toContain('access denied');
  });

  it('asks for an install first when the CLI is missing', async () => {
    const { service, events } = makeService(writeFakeCli('succeed'), {
      resolveCli: () => join(dir, 'no-such-cli'),
      cliArgsPrefix: [],
    });
    await service.signIn('codex_cli');
    const failed = await waitFor(events, 'codex_cli', (s) => s.phase === 'failed');
    expect(failed.message?.message).toContain('not installed yet');
  });

  it('refuses a code when no sign-in is waiting', () => {
    const { service } = makeService(writeFakeCli('succeed'));
    expect(() => service.submitSignInCode('claude_code', 'abc')).toThrow(/No sign-in is waiting/);
  });

  it('signs out with the CLI’s own command, and then offers to sign in again', async () => {
    let changes = 0;
    const said = join(dir, 'said');
    writeFileSync(
      join(dir, 'out.mjs'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(said)}, process.argv.slice(2).join(' '));`,
    );
    const { service, events } = makeService(join(dir, 'out.mjs'), {
      onProvidersChanged: () => changes++,
    });
    expect(await service.signOut('claude_code')).toMatchObject({
      operation: 'sign_out',
      phase: 'running',
      message: { code: 'sign_out_running', params: { account: 'Claude' } },
    });
    const done = await waitFor(events, 'claude_code', ({ phase }) => phase === 'succeeded');
    expect(done.message).toBeNull();
    expect(readFileSync(said, 'utf8')).toBe('auth logout');
    await expect.poll(() => changes).toBe(1);
  });

  it('says so when signing out failed', async () => {
    writeFileSync(join(dir, 'out.mjs'), "console.error('keychain is locked'); process.exit(1);");
    const { service, events } = makeService(join(dir, 'out.mjs'));
    await service.signOut('codex_cli');
    const failed = await waitFor(events, 'codex_cli', ({ phase }) => phase === 'failed');
    expect(failed.message).toMatchObject({
      code: 'sign_out_failed',
      params: { account: 'ChatGPT' },
      detail: 'keychain is locked',
    });
  });

  it('cancels a waiting sign-in', async () => {
    const { service, events } = makeService(writeFakeCli('wait_for_code'));
    await service.signIn('antigravity_cli');
    await waitFor(events, 'antigravity_cli', (s) => s.acceptsCode);
    service.cancel('antigravity_cli');
    const cancelled = await waitFor(events, 'antigravity_cli', (s) => s.phase === 'cancelled');
    expect(cancelled.operation).toBe('sign_in');
  });
});
