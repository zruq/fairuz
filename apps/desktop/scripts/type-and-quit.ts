/**
 * Types in a note in the real app and quits in the middle of it, over and over, then looks in the
 * database whether every key is there: `pnpm test:typing`, after `pnpm build`. Give it the folder of a
 * packaged app to try that one. `SEED=7` for the same keys again, `ROUNDS=40` for a longer try.
 *
 * It knows the app from outside only: the keys go in by the debugging port, the server is stopped and
 * ended by signals, and what goes over the wire tells when a save is under way. It has its own data, an
 * empty home, a session bus with nothing on it, and a screen nobody sees, which needs `mutter` or
 * `Xvfb`. So it is for Linux.
 */
import { type ChildProcess, spawn, type StdioOptions } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';

/** Longer than the shell gives a window to save, and then the server to stop. */
const MOST_TO_QUIT_MS = 30_000;
const desktopDir = resolve(import.meta.dirname, '..');

const seed = Number(process.env.SEED ?? Math.floor(Math.random() * 1_000_000));
const rounds = Number(process.env.ROUNDS ?? 10);
let state = seed;
/** Up to `below`, the same for the same seed. */
const random = (below: number): number => {
  state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
  return Math.floor((state / 2 ** 32) * below);
};

// --- A computer with nobody at it ---

// The server refuses to keep data in the system's temporary folder. The addresses of sockets have to
// be short, so those are there.
mkdirSync(join(desktopDir, 'release'), { recursive: true });
const dir = mkdtempSync(join(desktopDir, 'release/.typing-'));
const runtimeDir = mkdtempSync(join(tmpdir(), 'fairuz-typing-'));
const dataDir = join(dir, 'data');
const home = join(dir, 'home');
mkdirSync(home);

const env: Record<string, string> = {
  PATH: '/usr/bin:/bin',
  HOME: home,
  XDG_RUNTIME_DIR: runtimeDir,
  LANG: 'en_US.UTF-8',
};
const helpers: ChildProcess[] = [];

const find = (program: string) =>
  (process.env.PATH ?? '')
    .split(delimiter)
    .map((folder) => join(folder, program))
    .find((path) => existsSync(path));

async function until<T>(what: string, look: () => T | Promise<T>, ms = 20_000): Promise<T> {
  const end = performance.now() + ms;
  for (;;) {
    const found = await look();
    if (found) return found;
    if (performance.now() > end) throw new Error(`Waited in vain for ${what}`);
    await sleep(20);
  }
}

async function inTime<T>(what: string, work: Promise<T>, ms = 20_000): Promise<T> {
  // Without holding up the end of this script.
  const late = sleep(ms, null, { ref: false }).then(() => {
    throw new Error(`Waited in vain for ${what}`);
  });
  return Promise.race([work, late]);
}

/** Nothing on it starts anything, such as a keyring. */
async function startBus(): Promise<void> {
  const config = join(runtimeDir, 'bus.conf');
  writeFileSync(
    config,
    `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:path=${runtimeDir}/bus</listen><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/>
<allow own="*"/></policy></busconfig>`,
  );
  const args = ['--nofork', '--nopidfile', `--config-file=${config}`];
  helpers.push(spawn('dbus-daemon', args, { env, stdio: 'ignore' }));
  await until('the session bus', () => existsSync(join(runtimeDir, 'bus')));
  env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${runtimeDir}/bus`;
}

/** Returns what the app needs to know of it. */
async function startScreen(): Promise<string[]> {
  const xvfb = find('Xvfb');
  if (xvfb) {
    const args = ['-displayfd', '1', '-screen', '0', '1400x900x24', '-nolisten', 'tcp'];
    const screen = spawn(xvfb, args, { env, stdio: ['ignore', 'pipe', 'ignore'] });
    helpers.push(screen);
    const number = await new Promise<string>((done, fail) => {
      screen.once('exit', () => fail(new Error('Xvfb did not start')));
      createInterface({ input: screen.stdout! }).once('line', done);
    });
    env.DISPLAY = `:${number}`;
    return ['--ozone-platform=x11'];
  }
  const mutter = find('mutter');
  if (!mutter) throw new Error('This needs a screen nobody sees: install Xvfb or mutter.');
  const args = ['--headless', '--wayland', '--no-x11', '--virtual-monitor', '1400x900'];
  args.push('--wayland-display', 'typing');
  helpers.push(spawn(mutter, args, { env, stdio: 'ignore' }));
  await until('the hidden screen', () => existsSync(join(runtimeDir, 'typing')));
  env.WAYLAND_DISPLAY = 'typing';
  return ['--ozone-platform=wayland'];
}

// --- The app ---

let running: App | null = null;

function findApp(): { binary: string; args: string[] } {
  const folder = process.argv[2];
  if (folder) return { binary: join(resolve(folder), 'fairuz'), args: [] };
  if (!existsSync(join(desktopDir, 'dist/start.mjs'))) throw new Error('Run `pnpm build` first.');
  // Outside Electron, the `electron` package exports the path of its binary.
  return { binary: createRequire(import.meta.url)('electron') as string, args: [desktopDir] };
}

class App {
  readonly process: ChildProcess;
  readonly ended: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  isOver = false;
  output = '';
  #socket!: WebSocket;
  #lastId = 0;
  readonly #waiting = new Map<number, (answer: { result?: unknown; error?: unknown }) => void>();
  /** Told of each request the window sends to the server, by its method. */
  onRequest: (method: string) => void = () => undefined;

  private constructor(process: ChildProcess) {
    this.process = process;
    this.ended = new Promise((done) => {
      process.once('exit', (code, signal) => {
        this.isOver = true;
        done({ code, signal });
      });
    });
    const read = (chunk: Buffer) => {
      this.output += chunk.toString('utf8');
    };
    process.stdout!.on('data', read);
    process.stderr!.on('data', read);
  }

  static async start(screenArgs: string[]): Promise<App> {
    const { binary, args } = findApp();
    const all = [
      ...args,
      `--user-data-dir=${dataDir}`,
      '--remote-debugging-port=0',
      '--password-store=basic',
      '--lang=en',
      ...screenArgs,
    ];
    // A process group of its own, so that all of it can be ended at once.
    const stdio: StdioOptions = ['ignore', 'pipe', 'pipe'];
    const app = new App(spawn(binary, all, { env, stdio, detached: true }));
    running = app;
    // Its own words, so this can be no other app.
    const port = await until('the debugging port', () => {
      if (app.isOver) throw new Error(`The app ended at once:\n${app.output}`);
      return /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(app.output)?.[1];
    });
    const page = await until('the window', async () => {
      const targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as {
        type: string;
        url: string;
        webSocketDebuggerUrl: string;
      }[];
      return targets.find(({ type, url }) => type === 'page' && url.startsWith('fairuz://'));
    });
    app.#socket = new WebSocket(page!.webSocketDebuggerUrl);
    await new Promise((done, fail) => {
      app.#socket.addEventListener('open', done, { once: true });
      app.#socket.addEventListener('error', fail, { once: true });
    });
    app.#socket.addEventListener('message', ({ data }) => app.#hear(String(data)));
    app.#socket.addEventListener('close', () => {
      for (const answer of app.#waiting.values()) answer({ error: 'The window is gone' });
      app.#waiting.clear();
    });
    await app.send('Network.enable');
    return app;
  }

  #hear(text: string): void {
    const message = JSON.parse(text) as {
      id?: number;
      method?: string;
      params?: { response?: { payloadData?: string } };
    };
    if (message.id !== undefined) {
      this.#waiting.get(message.id)?.(message as { result?: unknown });
      this.#waiting.delete(message.id);
    } else if (message.method === 'Network.webSocketFrameSent') {
      const method = /"method":"([\w.]+)"/.exec(message.params?.response?.payloadData ?? '')?.[1];
      if (method) this.onRequest(method);
    }
  }

  /** Null when the window is gone, or goes before it has answered. */
  async send(method: string, params: object = {}): Promise<unknown> {
    if (this.#socket.readyState !== WebSocket.OPEN) return null;
    const id = ++this.#lastId;
    const answer = await new Promise<{ result?: unknown }>((done) => {
      this.#waiting.set(id, done);
      this.#socket.send(JSON.stringify({ id, method, params }));
    });
    return answer.result ?? null;
  }

  async run<T>(expression: string): Promise<T | null> {
    const params = { expression, awaitPromise: true, returnByValue: true };
    const done = (await this.send('Runtime.evaluate', params)) as {
      result?: { value?: T };
      exceptionDetails?: object;
    } | null;
    if (done?.exceptionDetails) throw new Error(JSON.stringify(done.exceptionDetails));
    return done?.result?.value ?? null;
  }

  /** Asks the server something, as the page could. */
  call<T>(method: string, params: object): Promise<T | null> {
    return this.run<T>(`(async () => {
      const { wsUrl, sessionToken } = await window.fairuz.getBootstrap();
      const socket = new WebSocket(wsUrl + '?token=' + sessionToken);
      await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
      const answer = await new Promise((done) => {
        socket.onmessage = ({ data }) => {
          const message = JSON.parse(data);
          if (message.id === 'typing') done(message);
        };
        socket.send(JSON.stringify(${JSON.stringify({ id: 'typing', method, params })}));
      });
      socket.close();
      if (!answer.ok) throw new Error(JSON.stringify(answer.error));
      return answer.result;
    })()`);
  }

  /** A key, as the browser gets it from the keyboard. Whether the page was still there to have it. */
  async press(key: string): Promise<boolean> {
    const special = { Enter: [13, '\r'], Backspace: [8, ''], End: [35, ''] }[key];
    const code = special ? key : key === ' ' ? 'Space' : `Key${key.toUpperCase()}`;
    const [windowsVirtualKeyCode, text] = special ?? [key.toUpperCase().charCodeAt(0), key];
    const modifiers = key === 'End' ? 2 : 0;
    const event = { key, code, windowsVirtualKeyCode, modifiers };
    const isThere = await this.send('Input.dispatchKeyEvent', {
      type: text ? 'keyDown' : 'rawKeyDown',
      ...event,
      ...(text ? { text } : {}),
    });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    return isThere !== null;
  }

  /** What is in the note on screen. Null when there is none, or when it is covered. */
  text(): Promise<string | null> {
    return this.run<string>(`(() => {
      const note = document.querySelector('.fairuz-note-editor');
      if (!note || document.querySelector('dialog[open]')) return null;
      return [...note.children].map((block) => block.textContent).join('\\n').replaceAll('\\u00a0', ' ');
    })()`);
  }

  /** The process of its server. Null while there is none. */
  serverOrNull(): number | null {
    const { pid } = this.process;
    const read = (path: string) => {
      try {
        return readFileSync(path, 'utf8');
      } catch {
        // It ended meanwhile.
        return '';
      }
    };
    const children = read(`/proc/${pid}/task/${pid}/children`).trim().split(' ');
    const found = children.find((child) => read(`/proc/${child}/cmdline`).includes('cli.mjs'));
    return found ? Number(found) : null;
  }

  server(): number {
    const pid = this.serverOrNull();
    if (pid === null) throw new Error('The app has no server');
    return pid;
  }
}

// --- The note ---

let ids: { projectId: string; notePageId: string } | null = null;

function savedText(): string {
  const db = new DatabaseSync(join(dataDir, 'fairuz.sqlite'), { readOnly: true });
  try {
    const row = db.prepare('SELECT content_json FROM note_pages').get() as {
      content_json: string | null;
    };
    if (row.content_json === null) return '';
    type Node = { text?: string; content?: Node[] };
    const textOf = ({ text = '', content = [] }: Node): string =>
      text + content.map(textOf).join('');
    return ((JSON.parse(row.content_json) as Node).content ?? []).map(textOf).join('\n');
  } finally {
    db.close();
  }
}

const IS_DRAWN = 'document.body !== null && document.body.innerText.length > 30';

async function openNote(app: App): Promise<void> {
  await until('the app', () => app.run<boolean>(IS_DRAWN));
  if (!ids) {
    await app.call('settings.update', { onboarding: 'done' });
    const { project } = (await app.call<{ project: { id: string } }>('projects.create', {
      name: 'Typing',
    }))!;
    const { notePage } = (await app.call<{ notePage: { id: string } }>('notePages.create', {
      projectId: project.id,
    }))!;
    ids = { projectId: project.id, notePageId: notePage.id };
    await app.run('location.reload()');
    await until('the app', () => app.run<boolean>(IS_DRAWN));
  }
  const address = `#/note?${new URLSearchParams(ids).toString()}`;
  await app.run(`location.hash = ${JSON.stringify(address)}`);
  await goToEnd(app);
}

async function goToEnd(app: App): Promise<void> {
  await until('the note', async () => (await app.text()) !== null);
  await app.run(`document.querySelector('.fairuz-note-editor').focus()`);
  await app.press('End');
}

/** What has to be in it, as far as they saw. */
let written = '';

/** Types words at the end, and now and then takes letters back or begins a line. */
async function type(app: App, words: number): Promise<void> {
  for (let i = 0; i < words; i++) {
    const letters = Array.from({ length: 1 + random(7) }, () => 'abcdefghijklmnop'[random(16)]!);
    const keys = random(9) === 0 ? ['Enter', ...letters] : [' ', ...letters];
    if (random(6) === 0) keys.push('Backspace');
    for (const key of keys) {
      await press(app, key);
      await sleep(5 + random(60));
    }
  }
}

async function press(app: App, key: string): Promise<void> {
  await app.press(key);
  if (key === 'Backspace') written = written.slice(0, -1);
  else written += key === 'Enter' ? '\n' : key;
}

function expectSame(what: string, found: string | null, wanted = written): void {
  if (found === wanted) return;
  let at = 0;
  while (found && at < found.length && found[at] === wanted[at]) at++;
  const from = Math.max(0, at - 30);
  throw new Error(
    `${what} differs at ${at}:\n  written ${JSON.stringify(wanted.slice(from))}\n  found   ${JSON.stringify(found?.slice(from) ?? null)}`,
  );
}

// --- Ways to end it ---

let askedAt = 0;

/** The same as from its menu, which closes the window first, as its button does. */
function quit(app: App): void {
  askedAt = performance.now();
  app.process.kill('SIGTERM');
}

/** Typed after that: as much of it is there as was in time. The window soon takes no more keys. */
let typedOn = '';

/** Each types something, and quits. */
const ENDS: Record<string, (app: App) => Promise<void>> = {
  'when all is quiet': async (app) => {
    await sleep(2_500);
    quit(app);
  },
  'right after a key': async (app) => {
    await press(app, 'z');
    quit(app);
  },
  'in the middle of a save': async (app) => {
    const saving = new Promise<void>((done) => {
      app.onRequest = (method) => {
        if (method === 'notePages.update') done();
      };
    });
    await press(app, 'z');
    await inTime('a save', saving);
    quit(app);
  },
  'about when it saves': async (app) => {
    await press(app, 'z');
    await sleep(770 + random(60));
    quit(app);
  },
  'while the server hangs': async (app) => {
    const server = app.server();
    process.kill(server, 'SIGSTOP');
    await type(app, 1);
    await sleep(random(1_500));
    quit(app);
    await sleep(300 + random(3_000));
    process.kill(server, 'SIGCONT');
  },
  'and types on meanwhile': async (app) => {
    await press(app, 'z');
    quit(app);
    while (await app.press('y')) typedOn += 'y';
  },
  'after the server was ended': async (app) => {
    await endServer(app);
    await type(app, 2);
    quit(app);
  },
  'right after the server was ended': async (app) => {
    await press(app, 'z');
    process.kill(app.server(), 'SIGKILL');
    quit(app);
  },
};
/** By force, while they type. The app starts another one and loads the page again. */
async function endServer(app: App): Promise<void> {
  const server = app.server();
  setTimeout(() => process.kill(server, 'SIGKILL'), random(400));
  const isThere = () => existsSync(`/proc/${server}`);
  // Until the window is covered. What they see of a key counts.
  while (isThere() || (await app.text()) !== null) {
    const before = await app.text();
    if (before === null) break;
    const key = 'abcdefgh'[random(8)]!;
    await app.press(key);
    const after = await app.text();
    if (after === before + key) written += key;
    else if (after !== null) expectSame('What is on screen', after);
    else break;
    await sleep(random(30));
  }
  await until('the next server', () => ![null, server].includes(app.serverOrNull()));
  await goToEnd(app);
  await sleep(300);
  await goToEnd(app);
  const shown = await app.text();
  // The last key before the cover may have been in or not.
  if (shown?.startsWith(written) && shown.length === written.length + 1) written = shown;
  expectSame('What is on screen after the server ended', shown);
}

async function round(number: number, how: string, screenArgs: string[]): Promise<void> {
  const app = await App.start(screenArgs);
  await openNote(app);
  expectSame('What is on screen after the start', await app.text());
  await type(app, 3 + random(8));
  expectSame('What is on screen', await app.text());
  typedOn = '';
  await ENDS[how]!(app);
  const ended = await inTime('Fairuz to quit', app.ended, MOST_TO_QUIT_MS);
  const tookMs = Math.round(performance.now() - askedAt);
  if (ended.code !== 0) throw new Error(`Fairuz ended with ${ended.signal ?? ended.code}`);
  const saved = savedText();
  const more = saved.slice(written.length);
  if (typedOn.startsWith(more)) written += more;
  expectSame('What is saved', saved);
  const typed = typedOn ? `, ${more.length} of ${typedOn.length} late keys` : '';
  console.log(`ok  ${number}  quits ${how}: ${written.length} characters${typed}, ${tookMs} ms`);
}

const lastWords = () => running?.output.split('\n').slice(-15).join('\n') ?? '';

/** Also what a failed round left running. */
async function cleanUp(): Promise<void> {
  const processes = [...helpers];
  if (running && !running.isOver) {
    processes.push(running.process);
    // The server first: nobody could find it without the app.
    for (const pid of [running.serverOrNull(), running.process.pid]) {
      if (pid) process.kill(-pid, 'SIGKILL');
    }
  }
  for (const helper of helpers) helper.kill('SIGKILL');
  const hasEnded = (one: ChildProcess) => one.exitCode !== null || one.signalCode !== null;
  await until('everything to end', () => processes.every(hasEnded));
  for (const folder of [dir, runtimeDir]) {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void cleanUp().finally(() => process.exit(1)));
}

const start = performance.now();
console.log(`Typing at random, seed ${seed}, ${rounds} rounds`);
try {
  await startBus();
  const screenArgs = await startScreen();
  const ways = Object.keys(ENDS);
  for (let i = 0; i < rounds; i++) {
    const how = ways[i % ways.length]!;
    try {
      await round(i + 1, how, screenArgs);
    } catch (err) {
      const said = lastWords();
      throw new Error(`Round ${i + 1}, quits ${how}, seed ${seed}. The app said:\n${said}`, {
        cause: err,
      });
    }
  }
  console.log(`All there, after ${Math.round((performance.now() - start) / 1_000)} s`);
} finally {
  await cleanUp();
}
