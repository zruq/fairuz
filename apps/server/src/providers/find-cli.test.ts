import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ProviderDescriptor, ProviderId, SetupProviderId } from '@fairuz/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import { createFairuzServer, type RunningFairuzServer } from '../server.ts';
import {
  callRpc,
  createTestDir,
  removeTestDir,
  waitUntil,
  writeShellScript,
} from '../test-support.ts';
import { resolveCliBinary } from './cli-env.ts';
import { loginShellPathReady, refreshLoginShellPath, startLoginShellPath } from './login-path.ts';

/**
 * How Fairuz finds the learner's CLIs, with a home folder and a login shell of the test's own. The
 * shell's PATH and the copy of a CLI in use are remembered for the whole process, so each test uses
 * folders of its own and writes every copy it needs. What is in the vendor's folder goes after each.
 */

const FIXED_FOLDERS = ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', '/bin'];
/** Never run a real CLI: these folders are searched whatever the home folder is. */
const hasRealCli = FIXED_FOLDERS.some((dir) =>
  ['agy', 'claude', 'codex'].some((cli) => existsSync(join(dir, cli))),
);

const saved = { HOME: process.env.HOME, SHELL: process.env.SHELL, PATH: process.env.PATH };
let home: string;
let server: RunningFairuzServer | null = null;
let dataDirs = 0;
let installer = 'exit 1';

const vendorFolder = () => join(home, '.local/bin');

/** What the fake login shell answers from now on: `folder`, then the usual ones. */
function setProfile(folder: string, delaySeconds = 0): void {
  writeFileSync(join(home, 'profile'), `${folder}:/usr/bin:/bin`);
  writeFileSync(join(home, 'delay'), String(delaySeconds));
}

/** A CLI that answers, and notes each run in its folder, or a broken one. */
function writeCli(folder: string, cli: string, version: string | null): void {
  writeShellScript(
    join(folder, cli),
    version
      ? `echo "$1" >> '${join(folder, 'runs')}'; [ "$1" = auth ] && echo '{"loggedIn":true}' || echo ${version}`
      : 'echo "broken" >&2; exit 1',
  );
}

async function startServer(): Promise<RunningFairuzServer> {
  server = await createFairuzServer({
    dataDir: join(home, `data-${dataDirs++}`),
    dbPath: join(home, `data-${dataDirs}`, 'fairuz.sqlite'),
    coalesceMs: 0,
    setupOptions: { scriptCommand: () => ({ command: '/bin/sh', args: ['-c', installer] }) },
  });
  return server;
}

async function health(target: RunningFairuzServer, id: ProviderId, recheck = false) {
  const { providers } = await callRpc<{ providers: ProviderDescriptor[] }>(
    target,
    'providers.list',
    { recheck },
  );
  return providers.find((provider) => provider.id === id)?.health;
}

async function install(target: RunningFairuzServer, id: SetupProviderId) {
  await target.setup.install(id);
  await waitUntil(() => target.setup.get(id).phase !== 'running');
  return target.setup.get(id);
}

describe.skipIf(process.platform === 'win32' || hasRealCli)('finding the learner’s CLIs', () => {
  beforeAll(() => {
    home = createTestDir('find-cli-');
    const shell = join(home, 'fake-shell');
    // Reads its PATH before the delay, as a profile that is slow further down does.
    writeShellScript(
      shell,
      `for last; do :; done
PATH="$(cat '${home}/profile')"; export PATH
sleep "$(cat '${home}/delay')"
exec /bin/sh -c "$last"`,
    );
    Object.assign(process.env, { HOME: home, SHELL: shell, PATH: '/usr/bin:/bin' });
    if (homedir() !== home) throw new Error('These tests need a home folder of their own');
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    await loginShellPathReady();
    rmSync(vendorFolder(), { recursive: true, force: true });
  });

  afterAll(() => {
    Object.assign(process.env, saved);
    removeTestDir(home);
  });

  it('waits for the login shell before a turn or a study aid, which already counts as busy', async () => {
    const tools = join(home, 'slow-shell');
    writeCli(tools, 'claude', '1.0.0');
    setProfile(tools, 0.5);
    const running = await startServer();
    startLoginShellPath();

    const project = running.db.createProject({ name: 'Slow shell' });
    const generating = running.providers
      .runTextGeneration({
        projectId: project.id,
        providerId: 'claude_code',
        systemPrompt: '',
        prompt: 'Write a summary',
      })
      .catch(() => null);
    expect(running.activity().turn).toBe(true);
    const thread = running.db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    await running.providers.sendMessage({
      threadId: thread.id,
      content: 'Hello',
      captureIds: [],
      providerId: 'claude_code',
    });
    const runs = () =>
      existsSync(join(tools, 'runs')) ? readFileSync(join(tools, 'runs'), 'utf8').split('\n') : [];
    await generating;
    await waitUntil(() => runs().filter(Boolean).length === 2);
    await waitUntil(() => !running.activity().turn);
  }, 20_000);

  it('looks at the login shell again when the learner rechecks', async () => {
    const tools = join(home, 'added-later');
    setProfile('/usr/bin');
    startLoginShellPath();
    const running = await startServer();
    expect(await health(running, 'antigravity_cli')).toMatchObject({
      authStatus: 'missing_binary',
    });

    writeCli(tools, 'agy', '1.2.3');
    setProfile(tools);
    expect((await health(running, 'antigravity_cli'))?.available).toBe(false);
    expect(await health(running, 'antigravity_cli', true)).toMatchObject({
      available: true,
      version: '1.2.3',
    });
  }, 20_000);

  it('finds what an installer added to the profile, even when a read had already begun', async () => {
    const tools = join(home, 'installed');
    setProfile('/usr/bin', 0.6);
    startLoginShellPath();
    await loginShellPathReady();
    const running = await startServer();
    const started = join(home, 'installer-started');
    writeCli(join(home, 'download'), 'codex', '2.0.0');
    installer = `touch '${started}'; sleep 0.3
mkdir -p '${tools}'; cp '${home}/download/codex' '${tools}/codex'
printf %s '${tools}:/usr/bin:/bin' > '${home}/profile'`;
    const installing = install(running, 'codex_cli');
    await waitUntil(() => existsSync(started));
    void refreshLoginShellPath();
    expect(await installing).toMatchObject({
      phase: 'succeeded',
      message: { params: { version: '2.0.0' } },
    });
  }, 20_000);

  it('uses the copy an installer left when the learner’s own CLI is broken', async () => {
    const tools = join(home, 'broken-codex');
    writeCli(tools, 'codex', null);
    setProfile(tools);
    startLoginShellPath();
    await loginShellPathReady();
    const running = await startServer();
    writeCli(join(home, 'download'), 'codex', '3.0.0');
    installer = `mkdir -p '${vendorFolder()}'; cp '${home}/download/codex' '${vendorFolder()}/codex'`;

    expect(await install(running, 'codex_cli')).toMatchObject({
      phase: 'succeeded',
      message: { params: { version: '3.0.0' } },
    });
    expect(resolveCliBinary('codex')).toBe(join(vendorFolder(), 'codex'));
  }, 20_000);

  it('notes what it installed, and not what the learner had there before', async () => {
    const tools = join(home, 'nothing-here');
    setProfile(tools);
    startLoginShellPath();
    await loginShellPathReady();
    const noted = (target: RunningFairuzServer, cli: string) =>
      existsSync(join(target.paths.dataDir, 'installed-tools', cli));
    rmSync(join(vendorFolder(), 'claude'), { force: true });
    writeCli(vendorFolder(), 'agy', null);
    const running = await startServer();
    writeCli(join(home, 'download'), 'claude', '4.0.0');
    writeCli(join(home, 'download'), 'agy', '4.0.0');
    installer = `cp '${home}/download/claude' '${home}/download/agy' '${vendorFolder()}'`;

    // The installer of one writes both here, so that each is there afterwards.
    expect(await install(running, 'antigravity_cli')).toMatchObject({ phase: 'succeeded' });
    expect(noted(running, 'agy')).toBe(false);

    rmSync(join(vendorFolder(), 'claude'));
    expect(await install(running, 'claude_code')).toMatchObject({ phase: 'succeeded' });
    expect(noted(running, 'claude')).toBe(true);
  }, 20_000);

  it('uninstalls only what it installed, and leaves chats and the sign-in', async () => {
    setProfile(join(home, 'nothing-here'));
    startLoginShellPath();
    await loginShellPathReady();
    const [codex, claude] = ['codex', 'claude'].map((cli) => join(vendorFolder(), cli));
    const program = join(home, '.codex/packages/standalone/releases/1/codex');
    const own = [join(home, '.codex/auth.json'), join(home, '.codex/sessions/chat.jsonl')];
    rmSync(codex!, { force: true });
    writeCli(vendorFolder(), 'claude', '5.0.0');
    for (const file of own) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, 'theirs');
    }
    writeCli(join(home, 'download'), 'codex', '5.0.0');
    installer = `mkdir -p '${dirname(program)}'; cp '${home}/download/codex' '${program}'; ln -s '${program}' '${codex}'`;
    const running = await startServer();
    const canUninstall = (id: SetupProviderId) => running.setup.support(id).canUninstall;
    const uninstall = async (id: SetupProviderId) => {
      running.setup.uninstall(id);
      await waitUntil(() => running.setup.get(id).phase !== 'running');
      return running.setup.get(id);
    };
    await install(running, 'codex_cli');
    expect([canUninstall('codex_cli'), canUninstall('claude_code')]).toEqual([true, false]);

    // As when Windows keeps a program that is open.
    chmodSync(vendorFolder(), 0o500);
    try {
      expect(await uninstall('codex_cli')).toMatchObject({
        phase: 'failed',
        message: { code: 'uninstall_failed', params: { tool: 'Codex' } },
      });
    } finally {
      chmodSync(vendorFolder(), 0o700);
    }
    expect([existsSync(program), canUninstall('codex_cli')]).toEqual([true, true]);

    expect(await uninstall('codex_cli')).toMatchObject({
      operation: 'uninstall',
      phase: 'succeeded',
    });
    expect([existsSync(codex!), existsSync(program), canUninstall('codex_cli')]).toEqual([
      false,
      false,
      false,
    ]);
    expect(own.every((file) => existsSync(file))).toBe(true);

    running.setup.uninstall('claude_code');
    expect(running.setup.get('claude_code').phase).toBe('idle');

    // Before everything is deleted, all of them at once.
    await install(running, 'codex_cli');
    chmodSync(vendorFolder(), 0o500);
    try {
      await expect(callRpc(running, 'providers.uninstallAll', {})).rejects.toThrow();
    } finally {
      chmodSync(vendorFolder(), 0o700);
    }
    expect(canUninstall('codex_cli')).toBe(true);
    await callRpc(running, 'providers.uninstallAll', {});
    expect([existsSync(codex!), canUninstall('codex_cli')]).toEqual([false, false]);
    expect(existsSync(claude!)).toBe(true);

    // Gone for a moment, as when it updates itself, it is still the one from Fairuz.
    await install(running, 'codex_cli');
    rmSync(codex!);
    rmSync(join(home, '.codex/packages/standalone'), { recursive: true });
    expect(canUninstall('codex_cli')).toBe(false);
    writeCli(vendorFolder(), 'codex', '6.0.0');
    expect(canUninstall('codex_cli')).toBe(true);
    // Removed by hand, it is forgotten, and the next one is theirs.
    rmSync(codex!);
    running.setup.uninstall('codex_cli');
    writeCli(vendorFolder(), 'codex', '6.0.0');
    expect(canUninstall('codex_cli')).toBe(false);
    rmSync(codex!);

    // An install that failed halfway leaves no command, and hundreds of megabytes.
    installer = `mkdir -p '${dirname(program)}'; cp '${home}/download/codex' '${program}'; exit 1`;
    expect(await install(running, 'codex_cli')).toMatchObject({ phase: 'failed' });
    expect(canUninstall('codex_cli')).toBe(true);
    await callRpc(running, 'providers.uninstallAll', {});
    expect(existsSync(program)).toBe(false);
  }, 20_000);

  it('prefers the learner’s own CLI until it breaks, also after a restart', async () => {
    const tools = join(home, 'own-claude');
    writeCli(tools, 'claude', '4.0.0');
    mkdirSync(vendorFolder(), { recursive: true });
    writeCli(vendorFolder(), 'claude', '5.0.0');
    setProfile(tools);
    startLoginShellPath();
    await loginShellPathReady();
    const running = await startServer();
    expect(await health(running, 'claude_code')).toMatchObject({ version: '4.0.0' });

    writeCli(tools, 'claude', null);
    expect(await health(running, 'claude_code')).toMatchObject({
      available: true,
      version: '5.0.0',
    });
  }, 20_000);

  it('uses the vendor’s copy when the learner’s own has lost its interpreter', async () => {
    const tools = join(home, 'own-agy');
    // As an npm install does when its Node version is removed: the file is there, and running it
    // fails as if it was not.
    writeCli(tools, 'agy', '6.0.0');
    writeFileSync(join(tools, 'agy'), '#!/gone/node\n');
    writeCli(vendorFolder(), 'agy', '7.0.0');
    setProfile(tools);
    startLoginShellPath();
    await loginShellPathReady();
    const running = await startServer();
    expect(await health(running, 'antigravity_cli')).toMatchObject({
      available: true,
      version: '7.0.0',
    });
  }, 20_000);

  it('goes back to the learner’s own CLI when the vendor’s copy breaks later', async () => {
    const tools = join(home, 'own-claude-again');
    writeCli(tools, 'claude', null);
    writeCli(vendorFolder(), 'claude', '8.0.0');
    setProfile(tools);
    startLoginShellPath();
    await loginShellPathReady();
    const running = await startServer();
    expect(await health(running, 'claude_code')).toMatchObject({ version: '8.0.0' });

    writeCli(vendorFolder(), 'claude', null);
    writeCli(tools, 'claude', '9.0.0');
    expect(await health(running, 'claude_code', true)).toMatchObject({
      available: true,
      version: '9.0.0',
    });
  }, 20_000);
});
