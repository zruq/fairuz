import type { ReportShell } from '@fairuz/contracts';

/** An error with the places it went through, and the one behind it. */
function toldOf(err: Error, depth = 0): string {
  const said = `${err.name}: ${err.message}`;
  // Firefox and some errors of others have no words in it.
  const places = typeof err.stack === 'string' ? err.stack : '';
  const stack = places.startsWith(err.name) ? places : `${said}\n${places}`;
  return err.cause instanceof Error && depth < 3
    ? `${stack}\n  [cause]: ${toldOf(err.cause, depth + 1)}`
    : stack;
}

/** What of it is for the log: our own words and an error. The shell leaves out what is private. */
export function lineOf(said: readonly unknown[]): string | null {
  const [first] = said;
  const words = typeof first === 'string' && first.startsWith('[fairuz') ? first : '';
  const err = said.find((one) => one instanceof Error);
  return [words, err ? toldOf(err) : ''].filter(Boolean).join(' ') || null;
}

/**
 * Has the log of the app know of what goes wrong in this page. From the console alone the
 * shell would only hear the words of an error, and not where it came from.
 */
export function logErrors({ log }: Pick<ReportShell, 'log'>): void {
  // From here on the shell does not listen to the console any more.
  log('');
  // Printing something must never fail, whatever kind of error somebody made.
  const pass = (lineOfIt: () => string | null) => {
    try {
      const line = lineOfIt();
      if (line) log(line);
    } catch {
      // Then it is only in the console.
    }
  };
  for (const level of ['error', 'warn'] as const) {
    const print = console[level].bind(console);
    console[level] = (...said: unknown[]) => {
      print(...said);
      pass(() => lineOf(said));
    };
  }
  const uncaught = (err: unknown) =>
    pass(() => (err instanceof Error ? `Uncaught ${toldOf(err)}` : null));
  window.addEventListener('error', ({ error }) => uncaught(error));
  window.addEventListener('unhandledrejection', ({ reason }) => uncaught(reason));
}
