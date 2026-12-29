import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** What Python has besides its standard library. What these need comes along (`scripts/`). */
export const PYTHON_PACKAGES = ['numpy', 'sympy', 'matplotlib', 'pandas'] as const;
export type PythonPackage = (typeof PYTHON_PACKAGES)[number];

/**
 * By a word in the code. Plots of SymPy and pandas need Matplotlib, which they don't import, and an
 * earlier run can have imported those: `plot3d(x)` is all there is to go by then.
 */
const NEEDED_FOR: Record<PythonPackage, RegExp> = {
  numpy: /\bnumpy\b/,
  sympy: /\b(sympy|mpmath)\b/,
  matplotlib: /\b(matplotlib|mpl_toolkits|pylab|PIL)\b|plot|\.hist\b/,
  pandas: /\bpandas\b/,
};

/** Loading all of them takes seconds and 300 MB, so a run gets those that its code names. */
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
