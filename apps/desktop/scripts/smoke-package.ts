/**
 * Starts the server inside the app that `pnpm package` just built, the way the desktop shell does,
 * and uses the parts that packaging can break: the Skills folder, what interactive pages load, PDFium,
 * the Python sandbox and what reads the text off pictures of pages.
 * No window opens. Pass the app's folder to check another copy (an extracted AppImage, say).
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

/** For all of it. One run of Python in here may take a minute by itself. */
const TIMEOUT_MS = 180_000;
const desktopDir = resolve(import.meta.dirname, '..');
const releaseDir = join(desktopDir, 'release');
const { version } = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8')) as {
  version: string;
};

function findApp(): { binary: string; resources: string } {
  const given = process.argv[2];
  const folders = given
    ? [resolve(given)]
    : readdirSync(releaseDir).map((name) => join(releaseDir, name));
  const found = folders
    .flatMap((dir) => [
      { binary: join(dir, 'fairuz'), resources: join(dir, 'resources') },
      { binary: join(dir, 'Fairuz.exe'), resources: join(dir, 'resources') },
      {
        binary: join(dir, 'Fairuz.app/Contents/MacOS/Fairuz'),
        resources: join(dir, 'Fairuz.app/Contents/Resources'),
      },
    ])
    .filter(({ binary }) => existsSync(binary));
  const [app] = found;
  if (!app || found.length > 1) {
    throw new Error(`Expected one packaged app in ${folders.join(', ')}, found ${found.length}`);
  }
  return app;
}

/**
 * A one-page PDF. PDFium rebuilds the missing cross-reference table. `readAs` makes its letters read
 * as others, so that only the picture of the page says what is on it.
 */
function samplePdf(lines: string[], readAs: Record<string, string> = {}): Buffer {
  const content = `BT /F1 14 Tf 54 720 Td ${lines.map((line) => `(${line}) Tj 0 -24 Td`).join(' ')} ET`;
  const hex = (letter: string) => letter.charCodeAt(0).toString(16).padStart(2, '0');
  const letters = Object.entries(readAs).map(([from, to]) => `<${hex(from)}> <00${hex(to)}>`);
  const map = `begincmap 1 begincodespacerange <00> <ff> endcodespacerange ${letters.length} beginbfchar ${letters.join(' ')} endbfchar endcmap`;
  const pdf = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R',
    '/Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${content.length} >>\nstream\n${content}\nendstream endobj`,
    `5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica ${letters.length > 0 ? '/ToUnicode 6 0 R' : ''} >> endobj`,
    `6 0 obj << /Length ${map.length} >>\nstream\n${map}\nendstream endobj`,
    'trailer << /Root 1 0 R >>',
    '%%EOF',
  ].join('\n');
  return Buffer.from(pdf, 'latin1');
}

function check(ok: boolean, what: string, got?: unknown): void {
  if (!ok) throw new Error(`Failed: ${what}${got === undefined ? '' : `\n${JSON.stringify(got)}`}`);
  console.log(`ok  ${what}`);
}

const app = findApp();
console.log(`Checking ${app.binary}`);

// Beside the packages, because the server refuses to keep data in the system's temporary folder.
const dataDir = mkdtempSync(join(releaseDir, '.smoke-'));
const token = randomBytes(32).toString('hex');
const server = spawn(app.binary, [join(app.resources, 'server/dist/cli.mjs')], {
  stdio: ['ignore', 'pipe', 'inherit'],
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    FAIRUZ_DATA_DIR: dataDir,
    FAIRUZ_DB_PATH: join(dataDir, 'fairuz.sqlite'),
    FAIRUZ_SKILLS_DIR: join(app.resources, 'skills'),
    FAIRUZ_PLUGIN_KIT_DIR: join(app.resources, 'plugins'),
    FAIRUZ_PORT: '0',
    FAIRUZ_SESSION_TOKEN: token,
  },
});
const exited = new Promise<void>((done) => {
  server.once('close', () => done());
});

async function run(): Promise<void> {
  const ready = await new Promise<{
    httpUrl: string;
    wsUrl: string;
    serverVersion: string;
  }>((done, fail) => {
    server.once('error', fail);
    server.once('exit', (code) => fail(new Error(`The server exited early (code ${code})`)));
    createInterface({ input: server.stdout }).on('line', (line) => {
      const prefix = 'FAIRUZ_READY:';
      if (line.startsWith(prefix)) done(JSON.parse(line.slice(prefix.length)));
    });
  });
  check(ready.serverVersion === version, `server is ready, version ${version}`, ready);

  const socket = new WebSocket(`${ready.wsUrl}?token=${token}`);
  await new Promise((done, fail) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', () => fail(new Error('Could not connect')), { once: true });
  });

  let lastId = 0;
  const call = <T>(method: string, params: object): Promise<T> =>
    new Promise((done, fail) => {
      const id = `smoke_${++lastId}`;
      const onMessage = (event: MessageEvent): void => {
        const reply = JSON.parse(String(event.data)) as {
          id?: string;
          ok?: boolean;
          result?: unknown;
        };
        if (reply.id !== id) return;
        socket.removeEventListener('message', onMessage);
        if (reply.ok) done(reply.result as T);
        else fail(new Error(`${method}: ${JSON.stringify(reply)}`));
      };
      socket.addEventListener('message', onMessage);
      socket.send(JSON.stringify({ id, method, params }));
    });

  const { skills, warnings } = await call<{ skills: unknown[]; warnings: string[] }>(
    'skills.list',
    {},
  );
  check(skills.length > 0 && warnings.length === 0, `${skills.length} Skills load`, warnings);

  // What interactive pages load is read from packages of its own.
  const shown = { title: 'Smoke', page: '<p>Smoke</p>', saved: null };
  const { address } = await call<{ address: string }>('interactive.show', shown);
  for (const name of ['kit.css', 'kit.js', 'd3.js', 'katex.js']) {
    const file = await fetch(address.replace(/page$/, `shelf/${name}`));
    check(
      file.ok && (await file.arrayBuffer()).byteLength > 1000,
      `interactive pages can load ${name}`,
    );
  }
  // The example, as somebody would put it there.
  const id = 'new-plugin';
  cpSync(resolve(desktopDir, '../../plugins', id), join(dataDir, 'plugins', id), {
    recursive: true,
  });
  const added = async () => {
    const { plugins } = await call<{
      plugins: { id: string; files: string; problem: unknown }[];
    }>('plugins.list', {});
    return plugins.find((plugin) => plugin.id === id);
  };
  await call('plugins.turnOn', { id, files: (await added())?.files });
  await call('plugins.allowChanges', { id, isAllowed: true });
  const it = await added();
  check(it?.problem === null, 'a plugin can be turned on', it);
  // What it can import is read from the file in the package.
  writeFileSync(
    join(dataDir, 'plugins', id, 'plugin.tsx'),
    "import { Nothing } from 'fairuz';\nexport default Nothing;\n",
  );
  const missing = JSON.stringify((await added())?.problem);
  check(missing.includes('has no “Nothing”'), 'what it imports is checked', missing);

  const { project } = await call<{ project: { id: string } }>('projects.create', { name: 'Smoke' });
  const addPdf = async (fileName: string, pdf: Buffer) => {
    const upload = await fetch(`${ready.httpUrl}/uploads?token=${token}`, {
      method: 'POST',
      body: new Uint8Array(pdf),
    });
    const { uploadId } = (await upload.json()) as { uploadId: string };
    await call('resources.import', { projectId: project.id, fileName, uploadId });
  };
  const search = (query: string) =>
    call<Record<string, unknown[]>>('search.project', { projectId: project.id, query });
  await addPdf('sample.pdf', samplePdf(['Packaged photosynthesis']));
  const found = await search('photosynthesis');
  check(JSON.stringify(found).includes('photosynthesis'), 'an imported PDF is searchable', found);

  await addPdf(
    'scrambled.pdf',
    samplePdf(
      [
        'Every group has exactly one identity element and',
        'every element of such a group has one inverse there',
        'which follows from the definition given before this',
        'theorem about sets with an associative operation that',
        'nobody has to prove again because the book does',
      ],
      { e: 'q', a: 'z', o: 'x', i: 'j', t: 'k', n: 'v', r: 'w', s: 'y' },
    ),
  );
  let read: Record<string, unknown[]> = {};
  for (let i = 0; i < 60 && !read.pages?.length; i++) {
    await new Promise((next) => setTimeout(next, 500));
    read = await search('associative');
  }
  check(JSON.stringify(read).includes('associative'), 'a page is read from its picture', read);

  const { result } = await call<{ result: { passed: boolean; stdout: string } }>(
    'sandbox.runPython',
    { claim: '6 x 7 = 42', code: 'assert 6 * 7 == 42\nprint("checked")' },
  );
  check(result.passed && result.stdout.includes('checked'), 'a Python check passes', result);
  const packages = await call<{ result: { passed: boolean; stderr: string } }>(
    'sandbox.runPython',
    {
      claim: 'Its packages are there',
      code: 'import numpy, sympy, pandas\nfrom scipy import optimize\nimport matplotlib.pyplot as plt\nplt.plot([1, optimize.brentq(lambda x: x - 2, 0, 3)])',
      timeoutMs: 60_000,
    },
  );
  check(packages.result.passed, 'the Python packages can be used', packages.result);
  socket.close();
}

let timer: NodeJS.Timeout | undefined;
try {
  await Promise.race([
    run(),
    new Promise((_, fail) => {
      timer = setTimeout(() => fail(new Error(`No result after ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
    }),
  ]);
} finally {
  clearTimeout(timer);
  server.kill();
  await exited;
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
