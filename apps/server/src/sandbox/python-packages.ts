import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** What Python has besides its standard library. What these need comes along (`scripts/`). */
export const PYTHON_PACKAGES = ['numpy', 'scipy', 'sympy', 'matplotlib', 'pandas'] as const;
export type PythonPackage = (typeof PYTHON_PACKAGES)[number];

/**
 * By a word in the code. Some of them need another without importing it: plots of SymPy, pandas and
 * SciPy need Matplotlib, and `lambdify` and parts of pandas need SciPy. An earlier run can have done
 * the imports, so `plot3d(x)` or `s.interpolate("cubic")` is all there is to go by then.
 */
const NEEDED_FOR: Record<PythonPackage, RegExp> = {
  numpy: /\bnumpy\b/,
  // `sample` is that of SymPy, not `df.sample`. `hist(density=True)` needs none, `kind="density"` does.
  scipy:
    /\b(scipy|lambdify|kendall|spearman|win_type|kde|to_coo)\b|\binterpolate\((?!\))|(?<!\.)\bsample(_iter)?\(|\bstats\.sample|\.density\(|["']density["']/,
  sympy: /\b(sympy|mpmath)\b/,
  matplotlib: /\b(matplotlib|mpl_toolkits|pylab|PIL)\b|plot|\.hist\b|\bdendrogram\b/,
  pandas: /\bpandas\b/,
};

/** Loading all of them takes seconds and 500 MB, so a run gets those that its code names. */
export const packagesFor = (code: string): PythonPackage[] =>
  PYTHON_PACKAGES.filter((name) => NEEDED_FOR[name].test(code));

/** Where `scripts/get-python-packages.ts` put them, or null when nobody ran it. */
export function pythonPackagesDir(): string | null {
  // Beside `dist` in the app, and two folders up from here in the repository.
  for (const path of ['../python-packages', '../../python-packages']) {
    const dir = fileURLToPath(new URL(path, import.meta.url));
    if (existsSync(dir)) return realpathSync(dir);
  }
  return null;
}
