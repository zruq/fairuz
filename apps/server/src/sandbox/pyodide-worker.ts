import { constants as fsConstants } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Script } from 'node:vm';

interface WorkerRunRequest {
  type: 'run';
  id: number;
  nonce: string;
  code: string;
  /** The parent kills the worker after this; past it (and a margin) the worker ends itself. */
  timeoutMs: number;
}

interface WorkerReadyMessage {
  type: 'ready';
  coldStartMs: number;
  pythonVersion: string;
}

interface WorkerResultMessage {
  type: 'result';
  id: number;
  nonce: string;
  passed: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
}

interface WorkerInitErrorMessage {
  type: 'init_error';
  message: string;
}

type OutboundMessage = WorkerReadyMessage | WorkerResultMessage | WorkerInitErrorMessage;

interface PyodideLike {
  runPythonAsync(code: string): Promise<unknown>;
  setStdout(options: { batched: (line: string) => void }): void;
  setStderr(options: { batched: (line: string) => void }): void;
  unregisterJsModule(name: string): void;
}

const MAX_OUTPUT_CHARS = 65_536;

// Narrow shim ONLY for Emscripten's NODEFS.staticInit() reading fs flag constants
// under Node 24's --permission mode (which blocks general process.binding access).
(process as unknown as Record<string, unknown>).binding = (name: string) => {
  if (name === 'constants') {
    return { fs: fsConstants };
  }
  throw new Error(`process.binding('${name}') is denied in Fairuz sandbox`);
};

// Not a security boundary: host access is cut off outside Python (--permission, no JS bridge, no
// WebSocket), and this only makes a hopeless import fail with a clear message. `socket`, `ssl` and
// `subprocess` stay importable because Pyodide's asyncio has already loaded them and doctest needs
// them; opening a connection or starting a process with them fails.
const PYTHON_HARDEN_BOOTSTRAP = `
import sys

# Remove Pyodide's JsFinder permanently so sys.meta_path.pop(0) cannot revive "import js".
sys.meta_path = [
    finder for finder in sys.meta_path
    if "JsFinder" not in type(finder).__name__ and "_pyodide._importhook" not in type(finder).__module__
]

for _mod in ("js", "pyodide_js", "pyodide.http"):
    sys.modules.pop(_mod, None)

_FAIRUZ_BLOCKED_MODULES = frozenset({
    "js",
    "pyodide_js",
    "pyodide.http",
    "http",
    "urllib",
    "ctypes",
    "multiprocessing",
    "webbrowser",
})

class _FairuzImportBlocker:
    def find_spec(self, fullname, path, target=None):
        if fullname in _FAIRUZ_BLOCKED_MODULES:
            raise ImportError(f"Blocked in Fairuz sandbox: {fullname}")
        root = fullname.split(".", 1)[0]
        if root in _FAIRUZ_BLOCKED_MODULES:
            raise ImportError(f"Blocked in Fairuz sandbox: {fullname}")
        return None

sys.meta_path.insert(0, _FairuzImportBlocker())
del _mod
`;

/** How long past the parent's own hard limit the worker waits before ending itself. */
const WATCHDOG_MARGIN_MS = 1000;

/** How long steps may share one guarded call before other events get a turn. */
const WATCHDOG_BATCH_MS = 10;

const WATCHDOG_STEP = '__fairuzWatchdogStep';

/**
 * Ends the worker when a check runs past its limit, for when the parent died and cannot do it.
 * A timer would never fire while Python keeps the only thread busy, and a worker thread would
 * need a `--permission` grant. The timeout of `node:vm` runs on a native thread instead, and it
 * stops WebAssembly too. It covers one synchronous call, so every callback Pyodide's event loop
 * schedules goes through it: each step of the learner's code is one of those. Starting that thread
 * costs more than most steps, so steps that are ready one after another share a call.
 *
 * Has to run before Pyodide loads. Returns the function that starts the countdown.
 */
function installWatchdog(exit: () => void): (limitMs: number) => void {
  // Where WebAssembly can switch stacks (Electron), Pyodide continues a step in a promise callback.
  // Those normally run after the guarded call has returned, so they are run inside it instead.
  const runMicrotasks = (process as unknown as { _tickCallback: () => void })._tickCallback;
  let deadline = Number.POSITIVE_INFINITY;
  let step: () => void = () => {};
  const ready: Array<() => void> = [];
  Object.defineProperty(globalThis, WATCHDOG_STEP, { value: () => step() });
  const script = new Script(`${WATCHDOG_STEP}()`);

  const runGuarded = (work: () => void): void => {
    const left = deadline - performance.now();
    if (left === Number.POSITIVE_INFINITY) {
      work();
      return;
    }
    step = work;
    try {
      script.runInThisContext({ timeout: Math.max(1, Math.ceil(left)) });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') exit();
      throw err;
    }
  };

  const { FinalizationRegistry, setImmediate, setTimeout } = globalThis;
  let scheduled = false;
  const schedule = () => {
    if (scheduled || ready.length === 0) return;
    scheduled = true;
    setImmediate(() => {
      try {
        runGuarded(runReady);
      } finally {
        scheduled = false;
        schedule();
      }
    });
  };
  // Runs what is ready, and what that makes ready, then lets timers and messages have a turn.
  const runReady = () => {
    const batchEnd = performance.now() + WATCHDOG_BATCH_MS;
    do {
      ready.shift()?.();
      runMicrotasks();
    } while (ready.length > 0 && performance.now() < batchEnd);
  };
  Object.assign(globalThis, {
    // Collecting a JavaScript proxy releases its Python object, which can run a `__del__`.
    FinalizationRegistry: class<Held> extends FinalizationRegistry<Held> {
      constructor(cleanup: (held: Held) => void) {
        super((held) => runGuarded(() => cleanup(held)));
      }
    },
    setImmediate: (callback: (...args: unknown[]) => void, ...args: unknown[]) => {
      ready.push(() => callback(...args));
      schedule();
    },
    setTimeout: (callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) =>
      setTimeout(
        () =>
          runGuarded(() => {
            callback(...args);
            runMicrotasks();
          }),
        ms,
      ),
  });

  return (limitMs) => {
    deadline = performance.now() + limitMs;
  };
}

function appendCapped(current: string, chunk: string): string {
  if (current.length >= MAX_OUTPUT_CHARS) return current;
  const next = current + chunk;
  if (next.length <= MAX_OUTPUT_CHARS) return next;
  return `${next.slice(0, MAX_OUTPUT_CHARS)}\n...[truncated]`;
}

function lockDownHostGlobals(): void {
  // Node calls this for an uncaught error, after the watchdog's guarded call has ended.
  Object.defineProperty(Error, 'prepareStackTrace', {
    value: undefined,
    writable: false,
    configurable: false,
  });

  const proc = process as unknown as Record<string, unknown>;
  for (const name of ['getBuiltinModule', 'binding', 'dlopen', 'kill', 'send']) {
    try {
      Object.defineProperty(proc, name, {
        value: () => {
          throw new Error(`process.${name} is disabled in Fairuz sandbox`);
        },
        writable: false,
        configurable: false,
      });
    } catch {
      // Ignore non-configurable properties.
    }
  }

  const g = globalThis as Record<string, unknown>;
  for (const name of ['fetch', 'WebSocket', 'XMLHttpRequest', 'process']) {
    try {
      Object.defineProperty(g, name, {
        value: undefined,
        writable: false,
        configurable: false,
      });
    } catch {
      try {
        g[name] = undefined;
      } catch {
        // Ignore non-configurable globals.
      }
    }
  }
}

async function main(): Promise<void> {
  if (typeof process.send !== 'function') {
    throw new Error('pyodide-worker must run as a child process with IPC');
  }

  const sendIpc = process.send.bind(process) as (msg: OutboundMessage) => boolean;
  const onIpc = process.on.bind(process);
  const exitProcess = process.exit.bind(process);
  const pyodideRealDir = process.argv[2];

  if (!pyodideRealDir) {
    sendIpc({ type: 'init_error', message: 'Missing pyodide directory argument' });
    exitProcess(1);
    return;
  }

  // The parent is gone: nobody is left to read a result or to stop a check.
  onIpc('disconnect', () => exitProcess(1));

  // Unlike a step, this has to wait for the result to be sent.
  const { setImmediate: afterSending } = globalThis;
  const startWatchdog = installWatchdog(() => exitProcess(1));

  const start = performance.now();
  const pyodideEntryUrl = pathToFileURL(join(pyodideRealDir, 'pyodide.mjs')).href;
  const { loadPyodide } = (await import(pyodideEntryUrl)) as {
    loadPyodide: (opts: { indexURL: string }) => Promise<PyodideLike>;
  };
  const pyodide = await loadPyodide({ indexURL: pyodideRealDir });

  // Capture stdout/stderr strictly in JS (never via Python StringIO / json.dumps).
  let stdoutBuf = '';
  let stderrBuf = '';
  pyodide.setStdout({
    batched: (line) => {
      stdoutBuf = appendCapped(stdoutBuf, `${line}\n`);
    },
  });
  pyodide.setStderr({
    batched: (line) => {
      stderrBuf = appendCapped(stderrBuf, `${line}\n`);
    },
  });

  // Permanently unregister JS bridge modules BEFORE any untrusted code executes.
  for (const modName of ['js', 'pyodide_js']) {
    try {
      pyodide.unregisterJsModule(modName);
    } catch {
      // Ignore if already absent.
    }
  }

  await pyodide.runPythonAsync(PYTHON_HARDEN_BOOTSTRAP);
  const versionRaw = await pyodide.runPythonAsync('import sys; sys.version.split()[0]');
  const pythonVersion = typeof versionRaw === 'string' ? versionRaw : 'unknown';

  // Lock down host globals after Pyodide init & before signaling ready.
  lockDownHostGlobals();

  let consumed = false;
  const coldStartMs = Math.round(performance.now() - start);
  sendIpc({ type: 'ready', coldStartMs, pythonVersion });

  onIpc('message', (msg: WorkerRunRequest) => {
    if (consumed || !msg || msg.type !== 'run') return;
    consumed = true;

    stdoutBuf = '';
    stderrBuf = '';
    const runStart = performance.now();
    startWatchdog(msg.timeoutMs + WATCHDOG_MARGIN_MS);

    void (async () => {
      let passed = false;
      try {
        // Fresh one-shot interpreter: passed verdict is decided strictly in JS.
        await pyodide.runPythonAsync(msg.code);
        passed = true;
      } catch (err) {
        passed = false;
        const message = err instanceof Error ? err.message : String(err);
        stderrBuf = appendCapped(stderrBuf, stderrBuf ? `${message}\n` : `${message}\n`);
      }

      sendIpc({
        type: 'result',
        id: msg.id,
        nonce: msg.nonce,
        passed,
        stdout: stdoutBuf,
        stderr: stderrBuf,
        durationMs: Math.round(performance.now() - runStart),
      });

      // Always exit immediately after one check so no interpreter state survives.
      afterSending(() => exitProcess(0));
    })();
  });
}

main().catch((err: unknown) => {
  if (typeof process.send === 'function') {
    process.send({
      type: 'init_error',
      message: err instanceof Error ? err.message : String(err),
    } satisfies OutboundMessage);
  }
  process.exit(1);
});
