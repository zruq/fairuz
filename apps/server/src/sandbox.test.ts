import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PythonSandboxResult } from '@fairuz/contracts';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { PyodideSandboxRunner } from './sandbox/pyodide-sandbox.ts';
import { packagesFor } from './sandbox/python-packages.ts';
import type { PythonRunInput } from './tools/python-tool.ts';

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

describe('the packages that a run gets', () => {
  it.each([
    ['print(sum(range(10)))', []],
    ['import numpy as np', ['numpy']],
    ['from scipy.stats import norm', ['scipy']],
    // From here on, an earlier run has done the imports.
    ['f = lambdify(x, erf(x))', ['scipy']],
    ['print(sample(X), stats.sample(X))', ['scipy']],
    ['a.corr(b, method="spearman"); df.corr("kendall")', ['scipy']],
    ['s.interpolate(method="cubic")', ['scipy']],
    ['s.rolling(3, win_type="hamming").mean()', ['scipy']],
    ['df.plot(kind="density")', ['scipy', 'matplotlib']],
    ['df.plot.kde()', ['scipy', 'matplotlib']],
    ['dendrogram(Z)', ['matplotlib']],
    // SciPy takes the most of all, so what looks like these and does without it must not load it.
    ['s.interpolate(); df.sample(5); random.sample(a, 2); s.rolling(3).mean()', []],
    ['ax.hist(a, density=True)', ['matplotlib']],
    ['density(X)(x)', []],
  ])('%s', (code, packages) => {
    expect(packagesFor(code)).toEqual(packages);
  });
});

describe.concurrent('Python that lasts for a reply', () => {
  const runner = new PyodideSandboxRunner();
  // Loading the packages takes ten times as long in CI as on a good computer.
  const run = (code: string, more: Partial<PythonRunInput> = {}) =>
    runner.run({ claim: '', code, timeoutMs: 60_000, ...more });

  afterAll(async () => {
    await runner.close();
  });

  it('has NumPy, SciPy, SymPy, pandas and Matplotlib', async () => {
    const result = await run(`
import numpy as np, sympy as sp, pandas as pd
from scipy import integrate, optimize, stats
x = sp.symbols("x")
assert sp.integrate(x ** 2, x) == x ** 3 / 3
assert np.allclose(np.linalg.eigvalsh([[2, 1], [1, 2]]), [1, 3])
assert np.isclose(stats.ttest_ind([1, 2, 3], [4, 5, 6]).pvalue, 0.0213, atol=1e-4)
t = np.linspace(0, 1, 20)
assert np.allclose(optimize.curve_fit(lambda t, a, b: a * np.exp(b * t), t, 2 * np.exp(t))[0], [2, 1])
assert np.isclose(integrate.solve_ivp(lambda t, y: -y, (0, 1), [1], rtol=1e-8).y[0, -1], np.exp(-1))
print(pd.DataFrame({"a": [1, 3]})["a"].mean())
`);
    expect(result).toMatchObject({ passed: true, stdout: '2.0\n', stderr: '' });
  }, 120_000);

  it('returns the plots that are open, once', async () => {
    const plot = 'import matplotlib.pyplot as plt\nplt.plot([1, 2, 4])\nplt.show()';
    const drawn = await run(plot, { sessionId: 'plots' });
    expect(drawn).toMatchObject({ passed: true, stderr: '' });
    expect(drawn.pictures).toHaveLength(1);
    expect(Buffer.from(drawn.pictures![0]!, 'base64').toString('latin1', 1, 4)).toBe('PNG');
    const later = await run('plt.figure(); plt.savefig("a.png"); plt.close()', {
      sessionId: 'plots',
    });
    expect(later.pictures).toHaveLength(1);
    expect((await run('print(1)', { sessionId: 'plots' })).pictures).toEqual([]);
    // What is wrong with a plot can show only when it is drawn.
    const wrong = await run('plt.plot([1]); plt.title(r"$\\frac{1$")', { sessionId: 'plots' });
    expect(wrong.passed).toBe(false);
    expect(wrong.stderr).toContain('A plot could not be drawn');
    expect(await run('print(2)', { sessionId: 'plots' })).toMatchObject({ passed: true });
    runner.endSession('plots');
  }, 120_000);

  it('counts the plots it leaves out', async () => {
    const none = { tooMany: 0, tooLarge: 0 };
    const sessionId = 'left out';
    const few = await run('import matplotlib.pyplot as plt\nplt.plot([1, 2])', { sessionId });
    expect(few).toMatchObject({ passed: true, picturesLeftOut: none });
    const many = await run(
      `import numpy as np
len = 5
plt.imshow(np.random.default_rng(1).random((1200, 1200, 3)))
plt.savefig("a.png", dpi=600)
plt.close()
for name in "bcdefg":
    plt.plot([1, 2])
    plt.savefig(f"{name}.png")
    plt.close()`,
      { sessionId },
    );
    expect(many).toMatchObject({ passed: true, picturesLeftOut: { tooMany: 3, tooLarge: 1 } });
    expect(many.pictures).toHaveLength(3);
    expect((await run('print(1)', { sessionId })).picturesLeftOut).toEqual(none);
    runner.endSession(sessionId);
  }, 120_000);

  it('has nothing of a run that failed in the pictures of the next', async () => {
    const sessionId = 'failed';
    const plot = 'import matplotlib.pyplot as plt\nplt.plot([5, 1, 4])';
    const { pictures } = await run(plot);
    await run('import matplotlib.pyplot as plt\nplt.plot([1, 2])\nraise ValueError', { sessionId });
    expect((await run(plot, { sessionId })).pictures).toEqual(pictures);
    await run('plt.plot([1]); plt.savefig("a.png"); plt.close()\nraise ValueError', { sessionId });
    expect((await run('print(1)', { sessionId })).pictures).toEqual([]);
    // The first can be drawn and the second can't.
    const half = 'plt.plot([1]); plt.figure(); plt.title(r"$\\frac{1$")';
    expect((await run(half, { sessionId })).passed).toBe(false);
    expect((await run('print(1)', { sessionId })).pictures).toEqual([]);
    expect(await run('import os\nos.mkdir("b.png")', { sessionId })).toMatchObject({
      passed: true,
    });
    runner.endSession(sessionId);
  }, 120_000);

  it('plots with SymPy that an earlier run imported', async () => {
    const sessionId = 'sympy';
    await run('from sympy import *\nx = symbols("x")', { sessionId });
    for (const code of ['plot(x**2)', 'plotting.plot3d(x**2)', 'plot_implicit(x**2 - 1)']) {
      const result = await run(code, { sessionId });
      expect(result).toMatchObject({ passed: true, stdout: '' });
      expect(result.pictures).toHaveLength(1);
    }
    runner.endSession(sessionId);
  }, 120_000);

  it('has SciPy for what needs it without naming it', async () => {
    const [sympy, pandas] = ['needs-scipy-1', 'needs-scipy-2'];
    const [, inSympy, , inPandas] = await Promise.all([
      run('import numpy as np\nfrom sympy import *\nx = symbols("x")\nf = gamma(x)', {
        sessionId: sympy,
      }),
      run('print(lambdify(x, f)(np.array([1.0, 5.0])))', { sessionId: sympy }),
      run('import pandas as pd\ns = pd.Series([1.0, None, 9.0, 16.0, 25.0])', {
        sessionId: pandas,
      }),
      run('print(round(s.interpolate("cubic")[1], 6))', { sessionId: pandas }),
    ]);
    expect(inSympy).toMatchObject({ passed: true, stdout: '[ 1. 24.]\n', stderr: '' });
    expect(inPandas).toMatchObject({ passed: true, stdout: '4.0\n', stderr: '' });
    runner.endSession(sympy);
    runner.endSession(pandas);
  }, 120_000);

  it('has a style for plots that gives way to what the code says', async () => {
    const result = await run(`
import matplotlib.pyplot as plt

def grid(draw):
    ax = draw(plt.figure().add_subplot()) or plt.gca()
    lines = [axis.get_gridlines()[0].get_visible() for axis in (ax.xaxis, ax.yaxis)]
    return "".join("xy"[i] for i in (0, 1) if lines[i]) + ("|" if ax.spines.right.get_visible() else "")

print(plt.rcParams["font.size"], grid(lambda ax: None), plt.gca().get_axisbelow())
# Over a picture it would be in the way, and on a second axis it would not meet the first.
print([grid(lambda ax: ax.imshow([[1, 2], [3, 4]]) and None), grid(lambda ax: ax.twinx())])
# By itself, grid() turns off what is on, and one for y leaves the one for x.
print([grid(lambda ax: ax.grid()), grid(lambda ax: ax.grid(True)), grid(lambda ax: ax.grid(False))])
print([grid(lambda ax: ax.grid(axis="y", alpha=0.3)), grid(lambda ax: ax.yaxis.grid(True))])
with plt.style.context("ggplot"):
    print(plt.rcParams["font.size"], grid(lambda ax: None), plt.rcParams["grid.alpha"])
plt.style.use("default")
print([key for key in plt.rcParams if plt.rcParams[key] != plt.rcParamsDefault[key]])
plt.close("all")`);
    expect(result.stderr).toBe('');
    expect(result.stdout.trim().split('\n')).toEqual([
      '12.0 xy True',
      "['', '|']",
      "['xy', 'xy', '']",
      "['y', 'y']",
      '10.0 xy| 1.0',
      '[]',
    ]);
  }, 120_000);

  it('trims plots, and keeps them apart, unless the code has placed them', async () => {
    const sessionId = 'trimmed';
    const { stderr, pictures } = await run(
      `
import matplotlib.pyplot as plt
plt.plot([1, 2])
plt.figure(); plt.plot([1, 2]); plt.text(500, 1.5, "at a wrong place")
beside = dict(bbox_to_anchor=(1, 1), loc="upper left")
plt.figure(); plt.plot([1, 2], label="a line"); plt.legend(**beside)
plt.figure(figsize=(15, 3)); plt.plot([1, 2], label="a line " * 9); plt.legend(**beside)`,
      { sessionId },
    );
    expect(stderr).toBe('');
    const [plain = 0, stray, legend, wide] = pictures!.map((picture) =>
      Buffer.from(picture, 'base64').readUInt32BE(16),
    );
    // 6.4 inches at 144 dots.
    expect(plain).toBeLessThan(870);
    expect(stray).toBe(plain);
    expect(legend).toBeGreaterThan(plain + 50);
    expect(wide).toBeGreaterThan(1500);
    expect(wide).toBeLessThanOrEqual(1601);

    const pair = (more: string) =>
      run(
        `import matplotlib.pyplot as plt
fig, axes = plt.subplots(1, 2)
for ax in axes: ax.plot([1000, 2000]); ax.set_ylabel("A label")
${more}`,
        { sessionId },
      );
    const [untouched, tight, own] = [
      await pair(''),
      await pair('plt.tight_layout()'),
      await pair('plt.subplots_adjust(wspace=1)'),
    ];
    for (const one of [untouched, tight, own]) expect(one.stderr).toBe('');
    expect(untouched.pictures).toEqual(tight.pictures);
    expect(own.pictures).not.toEqual(tight.pictures);
    runner.endSession(sessionId);
  }, 120_000);

  it('draws Arabic in plots', async () => {
    const sessionId = 'arabic';
    const drawn = await run(
      `
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
ax.plot([1, 2], label="السرعة $v = gt$")
ax.set(title="Vitesse – السرعة", xlabel="الزمن (s)", ylabel=r"$\\text{المسافة}_{الأولى}$")
ax.set_xticks([0, 1], ["الأول", "مُحَمَّد"])
ax.annotate("القيمة\\n2", (1, 2))
ax.legend()`,
      { sessionId },
    );
    // Matplotlib itself says that it doesn't support Arabic, and has no letters for it in formulas.
    expect(drawn).toMatchObject({ passed: true, stderr: '' });
    expect(drawn.pictures).toHaveLength(1);

    // From the left, in the shapes that Unicode has for letters that are joined.
    const lines = [
      ['سلام', '\ufee1\ufefc\ufeb3'],
      ['لأن', '\ufee5\ufef7'],
      ['بَبْب', '\ufe90\ufe92\ufe91'],
      ['دار', '\ufead\ufe8d\ufea9'],
      ['بعد 25 (م/ث)', '(\ufe99/\ufee1) 25 \ufeaa\ufecc\ufe91'],
      ['من -5 (°C)', '(°C) -5 \ufee6\ufee3'],
      ['x = 2 (لا)', 'x = 2 (\ufefb)'],
      ['لا f(x) = 2x', 'f(x) = 2x \ufefb'],
      ['Vitesse سلام', 'Vitesse \ufee1\ufefc\ufeb3'],
      ['سلام Vitesse', 'Vitesse \ufee1\ufefc\ufeb3'],
    ];
    const { stdout } = await run(
      `
import json
from _fairuz_shaper import visual
print(json.dumps([visual(line) for line in json.loads(${JSON.stringify(JSON.stringify(lines.map(([line]) => line)))})]))`,
      { sessionId },
    );
    expect(JSON.parse(stdout)).toEqual(lines.map(([, seen]) => seen));

    // A mark makes no letter wider, and stands above the top or below the bottom of what it is on.
    const marks = await run(
      `
from _fairuz_plot_text import outline
from matplotlib.font_manager import FontProperties
for letter in ["ب", "ط", "لا"]:
    _, _, width, bottom, top = outline(FontProperties(), letter, False)
    for mark in ["\\u064e", "\\u0650", "\\u0651\\u064e"]:
        _, _, marked, low, high = outline(FontProperties(), letter + mark, False)
        print(marked == width, bottom - low > 5, high - top > 5)`,
      { sessionId },
    );
    const [above, below] = ['True False True', 'True True False'];
    expect(marks.stdout.trim().split('\n')).toEqual([
      above,
      below,
      above,
      above,
      below,
      above,
      above,
      below,
      above,
    ]);
    expect(marks.stderr).toBe('');
    runner.endSession(sessionId);
  }, 120_000);

  it('loads what draws Arabic only for a plot that has some', async () => {
    const sessionId = 'latin';
    const { pictures } = await run(
      'import sys, matplotlib.pyplot as plt\nplt.plot([1]); plt.title("Été $x^2$")',
      { sessionId },
    );
    expect(pictures).toHaveLength(1);
    const { stdout } = await run(
      'print("_fairuz_plot_text" in sys.modules, "_fairuz_shaper" in sys.modules)',
      { sessionId },
    );
    expect(stdout).toBe('True False\n');
    runner.endSession(sessionId);
  }, 120_000);

  it('keeps variables and files within a session, and from every other', async () => {
    const files = [
      { path: '/files/a.json', text: '["été"]' },
      { path: '/results/find_items-1.json', text: '{"items": 2}' },
    ];
    await run('x = 41\nopen("made.csv", "w").write("a,b")', { sessionId: 'a', files });
    const again = await run(
      `
import json
print(x + 1, json.load(open("/files/a.json")), open("made.csv").read())
print(json.load(open("/results/find_items-1.json"))["items"])`,
      { sessionId: 'a' },
    );
    expect(again.stdout).toBe("42 ['été'] a,b\n2\n");
    expect((await run('print(x)', { sessionId: 'b' })).stderr).toContain('NameError');
    expect((await run('open("/files/a.json")')).stderr).toContain('FileNotFoundError');
    runner.endSession('a');
    expect((await run('print(x)', { sessionId: 'a' })).stderr).toContain('NameError');
    runner.endSession('a');
    runner.endSession('b');
  }, 120_000);

  it('goes on after an error, and says when a timeout lost what was defined', async () => {
    const sessionId = 'c';
    await run('x = 1', { sessionId });
    await run('raise ValueError', { sessionId });
    expect((await run('print(x)', { sessionId })).stdout).toBe('1\n');
    const slow = await run('while True: pass', { sessionId, timeoutMs: 600 });
    expect(slow).toMatchObject({ timedOut: true });
    expect(slow.stderr).toContain('is gone');
    const after = await run('print("x" in globals())', { sessionId });
    expect(after).toMatchObject({ stdout: 'False\n', stderr: '' });
    runner.endSession(sessionId);
  }, 120_000);

  it('ends when what a run left behind keeps it busy, and starts anew', async () => {
    const sessionId = 'd';
    const left = await run(
      'import asyncio\nasync def loop():\n    await asyncio.sleep(0.2)\n    while True: pass\ntask = asyncio.ensure_future(loop())',
      { sessionId },
    );
    expect(left.passed).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const after = await run('print("ok")', { sessionId });
    expect(after).toMatchObject({ passed: true, stdout: 'ok\n' });
    expect(after.stderr).toContain('is gone');
    runner.endSession(sessionId);
  }, 120_000);

  it('stops a run when its session ends', async () => {
    await run('x = 1', { sessionId: 'e' });
    const begun = performance.now();
    const running = run('while True: pass', { sessionId: 'e' });
    const waiting = run('print(1)', { sessionId: 'e' });
    setTimeout(() => runner.endSession('e'), 300);
    expect((await running).passed).toBe(false);
    expect((await waiting).passed).toBe(false);
    expect(performance.now() - begun).toBeLessThan(10_000);
  }, 120_000);

  it('counts the time of the code, and not what its packages take to load', async () => {
    const code = 'print("with scipy, pandas and matplotlib")';
    expect(await run(code, { timeoutMs: 500 })).toMatchObject({ passed: true, timedOut: false });
  }, 120_000);

  it('shows what was printed without the end of a line in the run that printed it', async () => {
    const sessionId = 'f';
    expect((await run('print("a", end="")', { sessionId })).stdout.trim()).toBe('a');
    expect((await run('print("b")', { sessionId })).stdout).toBe('b\n');
    const half = 'import sys\nsys.stdout.buffer.write("é".encode()[:1])';
    await run(half, { sessionId });
    expect((await run('print("c")', { sessionId })).stdout).toBe('c\n');
    runner.endSession(sessionId);
  }, 120_000);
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
  'what is called at an interval': `${LOOP}
import asyncio, ctypes
callback = ctypes.CFUNCTYPE(None, ctypes.c_void_p)(loop)
start = ctypes.CDLL(None).emscripten_set_interval
start.argtypes = [ctypes.c_void_p, ctypes.c_double, ctypes.c_void_p]
start(ctypes.cast(callback, ctypes.c_void_p), 50, None)
await asyncio.sleep(1000)`,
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

  // Calling these ends the worker. What counts is that nothing came of it. SciPy brings a library of
  // its own that is linked to the rest, OpenBLAS, so it is there as well.
  it.skipIf(!runtime)(
    'runs neither JavaScript nor programs through ctypes',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'fairuz-ctypes-'));
      const mark = join(dir, 'reached');
      try {
        const results = await Promise.all(
          [
            ['emscripten_run_script_int', '40 + 2'],
            ['system', `echo > "${mark}"`],
          ].map(([name, text]) =>
            runUnder(
              runtime!,
              `
import ctypes, scipy.linalg
call = getattr(ctypes.CDLL(None), "${name}")
call.argtypes, call.restype = [ctypes.c_char_p], ctypes.c_int
assert call(${JSON.stringify(text)}.encode()) not in (0, 42), "reached"`,
            ),
          ),
        );
        for (const { stderr } of results) {
          expect(stderr).not.toMatch(/AssertionError|ImportError|ModuleNotFoundError/);
        }
        expect(existsSync(mark)).toBe(false);
      } finally {
        rmSync(dir, { recursive: true, force: true });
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
