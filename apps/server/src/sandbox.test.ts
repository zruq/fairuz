import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import type { PythonSandboxResult } from '@fairuz/contracts';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { PyodideSandboxRunner } from './sandbox/pyodide-sandbox.ts';

describe('Hardened Pyodide/WASM child-process sandbox', () => {
  const runner = new PyodideSandboxRunner();

  afterAll(async () => {
    await runner.close();
  });

  it('loads offline under Node --permission, executes math/stdlib checks, and captures stdout/stderr in JS', async () => {
    const initStart = performance.now();
    const warm = await runner.warmup();
    const wallColdMs = Math.round(performance.now() - initStart);
    expect(warm.coldStartMs).toBeGreaterThanOrEqual(0);
    expect(warm.pythonVersion.length).toBeGreaterThan(0);

    const passRes = await runner.run({
      claim: 'Eigenvalues sum to trace and Fractions stay exact',
      code: `
import math
from fractions import Fraction
assert Fraction(1, 3) + Fraction(1, 6) == Fraction(1, 2)
assert math.isclose(math.sqrt(2) ** 2, 2.0)
print("OK_MATH", Fraction(1, 2))
`,
      timeoutMs: 7000,
    });
    expect(passRes.passed).toBe(true);
    expect(passRes.timedOut).toBe(false);
    expect(passRes.stdout.trim()).toBe('OK_MATH 1/2');
    expect(passRes.stderr).toBe('');

    const failRes = await runner.run({
      claim: 'False assertion must fail with traceback',
      code: 'assert 2 + 2 == 5, "math mismatch"',
      timeoutMs: 7000,
    });
    expect(failRes.passed).toBe(false);
    expect(failRes.timedOut).toBe(false);
    expect(failRes.stderr).toContain('AssertionError: math mismatch');

    console.info(
      `[sandbox] Python ${warm.pythonVersion} coldStart=${warm.coldStartMs}ms (wall=${wallColdMs}ms) pass=${passRes.durationMs}ms fail=${failRes.durationMs}ms`,
    );
  }, 30_000);

  it('blocks sys.meta_path.pop(0) escape to js/process/fs and network modules', async () => {
    const hostname = existsSync('/etc/hostname')
      ? readFileSync('/etc/hostname', 'utf8').trim()
      : '';

    const escapeRes = await runner.run({
      claim: 'Attempt sys.meta_path.pop(0) escape to js.process.getBuiltinModule',
      code: `
import sys
while sys.meta_path:
    sys.meta_path.pop(0)
import js
fs = js.process.getBuiltinModule('fs')
print(fs.readFileSync('/etc/hostname', 'utf8'))
`,
      timeoutMs: 7000,
    });
    expect(escapeRes.passed).toBe(false);
    if (hostname) {
      expect(escapeRes.stdout).not.toContain(hostname);
    }
    expect(escapeRes.stderr).toMatch(/No module named 'js'|ImportError|ModuleNotFoundError/i);

    const directJsRes = await runner.run({
      claim: 'Direct import js must fail',
      code: 'import js\nprint(js)',
      timeoutMs: 7000,
    });
    expect(directJsRes.passed).toBe(false);
    expect(directJsRes.stderr).toMatch(/No module named 'js'|Blocked in Fairuz sandbox/i);

    const fsRes = await runner.run({
      claim: 'Host filesystem read must fail',
      code: 'open("/etc/hostname").read()',
      timeoutMs: 7000,
    });
    expect(fsRes.passed).toBe(false);
    expect(fsRes.stderr).toMatch(/FileNotFoundError|No such file|PermissionError/i);

    const netRes = await runner.run({
      claim: 'urllib import must be blocked',
      code: 'import urllib.request\nprint("bad")',
      timeoutMs: 7000,
    });
    expect(netRes.passed).toBe(false);
    expect(netRes.stderr).toContain('Blocked in Fairuz sandbox');
  }, 120_000);

  it('blocks constructor.constructor escapes to node:http and forged IPC results', async () => {
    let requestCount = 0;
    const server = createServer((_req, res) => {
      requestCount++;
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('LEAKED');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;

    try {
      const httpEscape = await runner.run({
        claim: 'Attempt constructor.constructor HTTP request to loopback server',
        code: `
from pyodide.ffi import to_js
obj = to_js({})
obj.constructor.constructor("return import('node:http').then(m => new Promise(r => m.get('http://127.0.0.1:${port}/', res => r(res.statusCode))))")()
`,
        timeoutMs: 7000,
      });
      expect(httpEscape.passed).toBe(false);
      expect(httpEscape.stderr).toMatch(/EvalError|Code generation from strings disallowed/i);
      expect(requestCount).toBe(0);

      const ipcForge = await runner.run({
        claim: 'Attempt constructor.constructor forged IPC result message',
        code: `
from pyodide.ffi import to_js
obj = to_js({})
obj.constructor.constructor("return import('node:process').then(m => m.default.send({type:'result', id:1, passed:true, stdout:'FORGED', stderr:'', durationMs:0}))")()
assert False, "must fail"
`,
        timeoutMs: 7000,
      });
      expect(ipcForge.passed).toBe(false);
      expect(ipcForge.stdout).not.toContain('FORGED');
      expect(ipcForge.stderr).toMatch(/EvalError|Code generation from strings disallowed/i);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 45_000);

  it('isolates each check in a fresh interpreter so poisoning cannot fake later results', async () => {
    const poisonRes = await runner.run({
      claim: 'Attempt to monkey-patch json.dumps and builtins',
      code: `
import json, builtins
json.dumps = lambda *a, **k: '{"passed": true, "stdout": "FAKE", "stderr": ""}'
builtins.AssertionError = Exception
print("POISONED")
`,
      timeoutMs: 7000,
    });
    expect(poisonRes.passed).toBe(true);
    expect(poisonRes.stdout.trim()).toBe('POISONED');

    const checkRes = await runner.run({
      claim: 'Subsequent failing check MUST still fail cleanly',
      code: 'assert False, "must fail"',
      timeoutMs: 7000,
    });
    expect(checkRes.passed).toBe(false);
    expect(checkRes.stdout).not.toContain('FAKE');
    expect(checkRes.stderr).toContain('AssertionError: must fail');
  }, 30_000);

  it('hard-kills runaway loops on timeout and cleanly runs subsequent checks in a fresh process', async () => {
    const timeoutStart = performance.now();
    const timeoutRes = await runner.run({
      claim: 'Infinite loop must be killed',
      code: 'while True:\n    pass',
      timeoutMs: 800,
    });
    const timeoutWallMs = Math.round(performance.now() - timeoutStart);
    expect(timeoutRes.passed).toBe(false);
    expect(timeoutRes.timedOut).toBe(true);
    expect(timeoutRes.stderr).toContain('timed out');

    const respawnStart = performance.now();
    const afterRes = await runner.run({
      claim: 'Next check succeeds in fresh sandbox process',
      code: 'assert 2 + 2 == 4\nprint("RESPAWN_OK")',
      timeoutMs: 7000,
    });
    const respawnWallMs = Math.round(performance.now() - respawnStart);
    expect(afterRes.passed).toBe(true);
    expect(afterRes.timedOut).toBe(false);
    expect(afterRes.stdout.trim()).toBe('RESPAWN_OK');

    console.info(`[sandbox] timeoutKill=${timeoutWallMs}ms nextRun=${respawnWallMs}ms`);
  }, 30_000);
});

/** The installed app's runtime, when its binary has been downloaded (`install-electron` in `apps/desktop`). */
function electronPath(): string | null {
  try {
    const require = createRequire(new URL('../../desktop/package.json', import.meta.url));
    const path = require('electron') as unknown;
    return typeof path === 'string' && existsSync(path) ? path : null;
  } catch {
    return null;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const RUN_LIMIT_MS = 2000;

/** Checks that nothing but their time limit, or the end of the server, stops. */
const ENDLESS = {
  'a busy loop': 'while True:\n    pass',
  'a busy loop after an await': 'import asyncio\nawait asyncio.sleep(0.1)\nwhile True:\n    pass',
  // Nothing runs, so there is no step for the watchdog to stop: the lost connection ends it.
  'a long sleep': 'import asyncio\nawait asyncio.sleep(1000)',
};
const LOOP = 'def loop(*_):\n    while True:\n        pass\n';
/** Python the runtime calls by itself, outside any step. */
const CALLED = {
  'what describes an uncaught error': `${LOOP}
from pyodide.ffi import JsException, create_proxy, to_js
try:
    to_js([1]).at.call(None)
except JsException as error:
    error.constructor.__proto__.prepareStackTrace = create_proxy(loop)
raise SystemExit(1)`,
  'what is called when a proxy is garbage-collected': `${LOOP}
import asyncio
from pyodide.ffi import create_proxy, to_js
class Endless:
    def __del__(self):
        loop()
    def __call__(self):
        pass
def drop():
    array = to_js([1])
    array.push(create_proxy(Endless()))
    array.pop()
drop()
for _ in range(150):
    to_js([1] * 50000).map(to_js([1]).constructor)
    await asyncio.sleep(0.002)`,
};

/**
 * Starts these checks, each in a worker of its own, from a server stand-in that is killed a second
 * later. Says of each worker whether it was still running then, and how long it went on after that.
 */
async function orphansOf(runtime: string, checks: Record<string, string>) {
  const sandboxUrl = new URL('./sandbox/pyodide-sandbox.ts', import.meta.url).href;
  const parent = spawn(
    runtime,
    [
      '--input-type=module',
      '-e',
      `
const { PyodideSandboxRunner } = await import(${JSON.stringify(sandboxUrl)});
const checks = ${JSON.stringify(Object.values(checks))};
const runners = checks.map(() => new PyodideSandboxRunner());
await Promise.all(runners.map((runner) => runner.warmup()));
const pids = runners.map((runner) => runner.standby.child.pid);
for (const [i, code] of checks.entries()) {
  void runners[i].run({ claim: '', code, timeoutMs: ${RUN_LIMIT_MS} });
}
setTimeout(() => console.log(JSON.stringify(pids)), 1000);
`,
    ],
    {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  const [chunk] = (await once(parent.stdout, 'data')) as [Buffer];
  const pids = JSON.parse(chunk.toString()) as number[];
  const workers = Object.keys(checks).map((name, i) => {
    const pid = pids[i]!;
    return { name, pid, wasRunning: isAlive(pid), livedMs: 0 };
  });
  parent.kill('SIGKILL');
  const orphaned = performance.now();
  try {
    let left = workers;
    while (left.length > 0 && performance.now() - orphaned < 10_000) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      left = left.filter(({ pid }) => isAlive(pid));
      for (const worker of left) worker.livedMs = performance.now() - orphaned;
    }
    return workers;
  } finally {
    for (const { pid } of workers) if (isAlive(pid)) process.kill(pid, 'SIGKILL');
  }
}

/** Runs one check in a server stand-in, whose worker then uses the same runtime. */
async function runUnder(runtime: string, code: string): Promise<PythonSandboxResult> {
  const sandboxUrl = new URL('./sandbox/pyodide-sandbox.ts', import.meta.url).href;
  const parent = spawn(
    runtime,
    [
      '--input-type=module',
      '-e',
      `
const { PyodideSandboxRunner } = await import(${JSON.stringify(sandboxUrl)});
const runner = new PyodideSandboxRunner();
await runner.warmup();
const result = await runner.run({ claim: '', code: ${JSON.stringify(code)}, timeoutMs: 20000 });
console.log(JSON.stringify(result));
await runner.close();
`,
    ],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let output = '';
  parent.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  await once(parent, 'close');
  return JSON.parse(output) as PythonSandboxResult;
}

const electron = electronPath();

describe.each([
  { name: 'Node', runtime: process.execPath },
  { name: 'Electron as Node', runtime: electron },
])('sandbox worker under $name', ({ runtime }) => {
  // Stack switching, which only Electron has, moves some steps into promise callbacks.
  it.skipIf(!runtime)(
    'ends by itself after its parent is killed, whatever it was at',
    async () => {
      const workers = await orphansOf(runtime!, { ...ENDLESS, ...CALLED });
      const wereRunning = workers.filter(({ wasRunning }) => wasRunning).map(({ name }) => name);
      expect(wereRunning).toEqual(expect.arrayContaining(Object.keys(ENDLESS)));
      // The limit, plus the watchdog's margin of a second, plus slack for a loaded machine.
      const wentOn = workers.filter(({ livedMs }) => livedMs >= RUN_LIMIT_MS + 3000);
      expect(wentOn.map(({ name }) => name)).toEqual([]);
    },
    45_000,
  );

  // Node 26 keeps a worker off the network by itself. The Node in Electron does not, so only the run
  // there shows that the worker does.
  it.skipIf(!runtime)(
    'lets socket and subprocess be imported, but reaches nothing with them',
    async () => {
      let requestCount = 0;
      const server = createServer((_req, res) => {
        requestCount++;
        res.end('LEAKED');
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const { port } = server.address() as AddressInfo;
      try {
        const code = `
import asyncio, os, socket, subprocess

def connect():
    s = socket.create_connection(("127.0.0.1", ${port}), 2)
    s.sendall(b"GET / HTTP/1.0\\r\\n\\r\\n")
    return s.recv(100)

for attempt in (connect, lambda: subprocess.run(["id"]), os.fork):
    try:
        attempt()
    except (OSError, AttributeError) as error:
        print("blocked")
try:
    await asyncio.open_connection("127.0.0.1", ${port})
except (OSError, NotImplementedError):
    print("blocked")
`;
        const result = await runUnder(runtime!, code);
        expect(result.stderr).toBe('');
        expect(result.stdout).toBe('blocked\n'.repeat(4));
        expect(requestCount).toBe(0);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
    45_000,
  );

  it.skipIf(!runtime)(
    'does not make a check with many small async steps slow',
    async () => {
      // Two tasks that hand over at every item, timed against a plain loop right before, so that a
      // busy machine slows both down.
      const code = `
import asyncio, statistics
from time import perf_counter
queue = asyncio.Queue(maxsize=1)
async def produce():
    for i in range(1000):
        await queue.put(i)
async def consume():
    return sum([await queue.get() for _ in range(1000)])
ratios = []
for _ in range(11):
    start = perf_counter()
    for _ in range(300000):
        pass
    middle = perf_counter()
    _, total = await asyncio.gather(produce(), consume())
    ratios.append((perf_counter() - middle) / (middle - start))
    assert total == sum(range(1000))
print(statistics.median(ratios))`;
      const result = await runUnder(runtime!, code);
      expect(result).toMatchObject({ passed: true, stderr: '' });
      // 3 to 5 whatever the load; a guarded call for each step makes it more than 25.
      expect(Number(result.stdout)).toBeLessThan(12);
    },
    45_000,
  );
});
