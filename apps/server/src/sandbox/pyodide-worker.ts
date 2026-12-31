import { constants as fsConstants } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Script } from 'node:vm';
// Nothing but types from a file that the server imports as well: the build puts code that both have
// outside this folder, where this process may not read, and Python would not start.
import type { PICTURE_LIMITS, PicturesLeftOut } from './picture-limits.ts';
import { MATPLOTLIBRC, PLOT_STYLE } from './plot-style.ts';
import { PLOT_TEXT, SHAPER } from './plot-text.ts';

interface WorkerRunRequest {
  type: 'run';
  id: number;
  nonce: string;
  code: string;
  /** Loaded before the code runs. */
  packages: string[];
  /** Written before the code runs. */
  files: Array<{ path: string; text: string }>;
  pictureLimits: typeof PICTURE_LIMITS;
  /** How long the packages may take, and then the code. The parent kills the worker after that; past it
   * (and a margin) the worker ends itself. */
  loadTimeoutMs: number;
  timeoutMs: number;
}

interface WorkerReadyMessage {
  type: 'ready';
  coldStartMs: number;
  pythonVersion: string;
}

/** The packages are there, and the code begins. */
interface WorkerBegunMessage {
  type: 'begun';
  id: number;
  nonce: string;
}

interface WorkerResultMessage {
  type: 'result';
  id: number;
  nonce: string;
  passed: boolean;
  stdout: string;
  stderr: string;
  /** PNG files as Base64. */
  pictures: string[];
  picturesLeftOut: PicturesLeftOut;
  durationMs: number;
}

interface WorkerInitErrorMessage {
  type: 'init_error';
  message: string;
}

type OutboundMessage =
  | WorkerReadyMessage
  | WorkerBegunMessage
  | WorkerResultMessage
  | WorkerInitErrorMessage;

interface PyodideLike {
  runPythonAsync(code: string): Promise<unknown>;
  setStdout(options: { write: (bytes: Uint8Array) => number }): void;
  setStderr(options: { write: (bytes: Uint8Array) => number }): void;
  unregisterJsModule(name: string): void;
  loadPackage(
    names: string[],
    options: {
      messageCallback: (message: string) => void;
      errorCallback: (message: string) => void;
    },
  ): Promise<unknown>;
  FS: {
    mkdirTree(path: string): void;
    writeFile(path: string, content: string, options?: { flags: string }): void;
    readFile(path: string): Uint8Array;
    readdir(path: string): string[];
    stat(path: string): { size: number };
    analyzePath(path: string): { exists: boolean };
  };
}

const MAX_OUTPUT_CHARS = 65_536;
/** For files of the project, and for what other tools returned. */
const GIVEN_DIRS = ['/files', '/results'];
const PICTURES_DIR = '/pictures';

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
// them; opening a connection or starting a process with them fails. pandas needs `ctypes`, which can
// call the functions of Emscripten, but none that gets JavaScript to run a text.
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
    "urllib.request",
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

import os, warnings
# It would look for a window to draw in.
os.environ["MPLBACKEND"] = "agg"
warnings.filterwarnings("ignore", message=".*is non-interactive, and thus cannot be shown")
# Matplotlib warns of its own code in this build.
warnings.filterwarnings("ignore", message=r"The \\w+ parameter as float was deprecated")
`;

/**
 * Saves the plots that are still open, as a notebook shows them. When there are none, the PNG files
 * that the code saved where it runs are taken.
 */
/**
 * Gives how many there are, also of those it leaves out. Not with `len`: the code can have a variable
 * of that name.
 */
const collectPictures = (most: number) => `
def _fairuz_collect():
    import os, shutil, sys
    plt = sys.modules.get("matplotlib.pyplot")
    numbers = plt.get_fignums() if plt else []
    try:
        for i, number in enumerate(numbers[:${most}]):
            from _fairuz_plot_style import save
            save(plt.figure(number), f"${PICTURES_DIR}/{i}.png")
    except Exception as error:
        raise RuntimeError(f"A plot could not be drawn: {error}") from None
    if numbers:
        return numbers.__len__()
    saved = sorted(
        name for name in os.listdir(".") if name.lower().endswith(".png") and os.path.isfile(name)
    )
    for i, name in enumerate(saved[:${most}]):
        shutil.copyfile(name, f"${PICTURES_DIR}/{i}.png")
    return saved.__len__()
_fairuz_collect()
`;

/**
 * Has to run after every run, also one that failed: the next would draw into the plots it left open,
 * and return its pictures.
 */
const DROP_PICTURES = `
def _fairuz_drop():
    import os, sys
    plt = sys.modules.get("matplotlib.pyplot")
    if plt:
        plt.close("all")
    for folder in (".", "${PICTURES_DIR}"):
        for name in os.listdir(folder):
            path = os.path.join(folder, name)
            if name.lower().endswith(".png") and os.path.isfile(path):
                os.remove(path)
_fairuz_drop()
del _fairuz_drop
`;

/** How long past the parent's own hard limit the worker waits before ending itself. */
const WATCHDOG_MARGIN_MS = 1000;

const FLUSH_OUTPUT = 'import sys\nsys.stdout.flush()\nsys.stderr.flush()';

/** Longest that what a run left behind, such as a task, may keep Python busy at a time. */
const LEFTOVER_STEP_MS = 1000;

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
 * Has to run before Pyodide loads. Returns what starts the countdown, and what ends it with the run.
 */
function installWatchdog(exit: () => void): {
  start: (limitMs: number) => void;
  runIsOver: () => void;
} {
  // Where WebAssembly can switch stacks (Electron), Pyodide continues a step in a promise callback.
  // Those normally run after the guarded call has returned, so they are run inside it instead.
  const runMicrotasks = (process as unknown as { _tickCallback: () => void })._tickCallback;
  let deadline = Number.POSITIVE_INFINITY;
  let isBetweenRuns = false;
  let step: () => void = () => {};
  const ready: Array<() => void> = [];
  Object.defineProperty(globalThis, WATCHDOG_STEP, { value: () => step() });
  const script = new Script(`${WATCHDOG_STEP}()`);

  const runGuarded = (work: () => void): void => {
    const left = isBetweenRuns ? LEFTOVER_STEP_MS : deadline - performance.now();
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

  const { FinalizationRegistry, setImmediate, setInterval, setTimeout } = globalThis;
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
  const guarded = (callback: (...args: unknown[]) => void, args: unknown[]) => () =>
    runGuarded(() => {
      callback(...args);
      runMicrotasks();
    });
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
    // Pyodide sets none, but Python can through `ctypes`.
    setInterval: (callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) =>
      setInterval(guarded(callback, args), ms),
    setTimeout: (callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) =>
      setTimeout(guarded(callback, args), ms),
  });

  return {
    start: (limitMs) => {
      isBetweenRuns = false;
      deadline = performance.now() + limitMs;
    },
    runIsOver: () => {
      isBetweenRuns = true;
    },
  };
}

function appendCapped(current: string, chunk: string): string {
  if (current.length >= MAX_OUTPUT_CHARS) return current;
  const next = current + chunk;
  if (next.length <= MAX_OUTPUT_CHARS) return next;
  // Not in the middle of a letter that is two characters. (`cutTo` is where this process can't read.)
  return `${next.slice(0, MAX_OUTPUT_CHARS).replace(/[\ud800-\udbff]$/, '')}\n...[truncated]`;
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
  const [, , pyodideRealDir, packagesDir] = process.argv;

  if (!pyodideRealDir) {
    sendIpc({ type: 'init_error', message: 'Missing pyodide directory argument' });
    exitProcess(1);
    return;
  }

  // The parent is gone: nobody is left to read a result or to stop a check.
  onIpc('disconnect', () => exitProcess(1));

  const watchdog = installWatchdog(() => exitProcess(1));

  const start = performance.now();
  const pyodideEntryUrl = pathToFileURL(join(pyodideRealDir, 'pyodide.mjs')).href;
  const { loadPyodide } = (await import(pyodideEntryUrl)) as {
    loadPyodide: (opts: { indexURL: string; packageBaseUrl?: string }) => Promise<PyodideLike>;
  };
  const pyodide = await loadPyodide({
    indexURL: pyodideRealDir,
    ...(packagesDir ? { packageBaseUrl: `${packagesDir}/` } : {}),
  });
  // Kept from here: the code can't reach these, and nothing of it has run yet.
  const { FS } = pyodide;
  for (const dir of GIVEN_DIRS) FS.mkdirTree(dir);
  FS.mkdirTree(PICTURES_DIR);

  // Capture stdout/stderr strictly in JS (never via Python StringIO / json.dumps).
  let stdoutBuf = '';
  let stderrBuf = '';
  // As bytes: line by line, one that has no end yet would come with the next run, or never.
  let stdoutDecoder = new TextDecoder();
  let stderrDecoder = new TextDecoder();
  pyodide.setStdout({
    write: (bytes) => {
      stdoutBuf = appendCapped(stdoutBuf, stdoutDecoder.decode(bytes, { stream: true }));
      return bytes.length;
    },
  });
  pyodide.setStderr({
    write: (bytes) => {
      stderrBuf = appendCapped(stderrBuf, stderrDecoder.decode(bytes, { stream: true }));
      return bytes.length;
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
  const packagesPath = String(
    await pyodide.runPythonAsync('import site; site.getsitepackages()[0]'),
  );
  FS.writeFile(`${packagesPath}/_fairuz_plot_text.py`, PLOT_TEXT);
  FS.writeFile(`${packagesPath}/_fairuz_shaper.py`, SHAPER);
  FS.writeFile(`${packagesPath}/_fairuz_plot_style.py`, PLOT_STYLE);
  FS.writeFile(`${packagesPath}/_fairuz_matplotlibrc`, MATPLOTLIBRC);
  await pyodide.runPythonAsync(
    `import os; os.environ["MATPLOTLIBRC"] = "${packagesPath}/_fairuz_matplotlibrc"`,
  );

  // Lock down host globals after Pyodide init & before signaling ready.
  lockDownHostGlobals();

  const loaded = new Set<string>();
  /** What can't be loaded is said by the import that fails, in words the AI knows. */
  const loadPackages = async (names: string[]) => {
    const missing = names.filter((name) => !loaded.has(name));
    if (missing.length === 0 || !packagesDir) return;
    const quiet = () => {};
    await pyodide.loadPackage(missing, { messageCallback: quiet, errorCallback: quiet });
    // From files of Matplotlib, so that ours cost nothing until the code imports it.
    const matplotlib = `${packagesPath}/matplotlib`;
    if (missing.includes('matplotlib') && FS.analyzePath(matplotlib).exists) {
      const append = (path: string, line: string) =>
        FS.writeFile(`${matplotlib}/${path}`, `\n${line}\n`, { flags: 'a' });
      append('backends/backend_agg.py', 'import _fairuz_plot_text');
      append('pyplot.py', 'import _fairuz_plot_style');
    }
    for (const name of missing) loaded.add(name);
  };

  const takePictures = async ({
    count,
    bytes,
  }: typeof PICTURE_LIMITS): Promise<{ pictures: string[]; leftOut: PicturesLeftOut }> => {
    const drawn = Number(await pyodide.runPythonAsync(collectPictures(count)));
    await pyodide.runPythonAsync('del _fairuz_collect');
    const paths = FS.readdir(PICTURES_DIR)
      .filter((name) => /^\d+\.png$/.test(name))
      .slice(0, count)
      .map((name) => `${PICTURES_DIR}/${name}`);
    const small = paths.filter((path) => FS.stat(path).size <= bytes);
    return {
      pictures: small.map((path) => Buffer.from(FS.readFile(path)).toString('base64')),
      leftOut: {
        tooMany: Math.max(0, drawn - count),
        tooLarge: paths.length - small.length,
      },
    };
  };

  const coldStartMs = Math.round(performance.now() - start);
  sendIpc({ type: 'ready', coldStartMs, pythonVersion });

  // The parent sends the next one only after the result of the last.
  onIpc('message', (msg: WorkerRunRequest) => {
    if (!msg || msg.type !== 'run') return;

    stdoutBuf = '';
    stderrBuf = '';
    // Or half a letter at the end of the last run would come out in this one.
    stdoutDecoder = new TextDecoder();
    stderrDecoder = new TextDecoder();
    let runStart = performance.now();
    watchdog.start(msg.loadTimeoutMs + WATCHDOG_MARGIN_MS);

    void (async () => {
      let passed = false;
      let pictures: string[] = [];
      let leftOut: PicturesLeftOut = { tooMany: 0, tooLarge: 0 };
      try {
        for (const { path, text } of msg.files) FS.writeFile(path, text);
        await loadPackages(msg.packages);
        runStart = performance.now();
        watchdog.start(msg.timeoutMs + WATCHDOG_MARGIN_MS);
        sendIpc({ type: 'begun', id: msg.id, nonce: msg.nonce });
        // The passed verdict is decided strictly in JS.
        await pyodide.runPythonAsync(msg.code);
        ({ pictures, leftOut } = await takePictures(msg.pictureLimits));
        passed = true;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        stderrBuf = appendCapped(stderrBuf, `${message}\n`);
      }

      await pyodide.runPythonAsync(DROP_PICTURES).catch(() => {});
      // The code can have put something else in their place.
      await pyodide.runPythonAsync(FLUSH_OUTPUT).catch(() => {});

      watchdog.runIsOver();
      sendIpc({
        type: 'result',
        id: msg.id,
        nonce: msg.nonce,
        passed,
        stdout: stdoutBuf,
        stderr: stderrBuf,
        pictures,
        picturesLeftOut: leftOut,
        durationMs: Math.round(performance.now() - runStart),
      });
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
