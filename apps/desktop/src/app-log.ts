import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { LogText } from './log-text.ts';

/** Two of these at most. Enough for weeks of errors, and small enough to never be noticed. */
const MAX_BYTES = 512 * 1024;
const TAIL_LINES = 120;
const TAIL_CHARS = 16_000;
/** The same thing over and over, such as a page that cannot be drawn, would push out the rest. */
const MAX_REPEATS = 3;

export type LogSource = 'shell' | 'server' | 'window';

const two = (part: number) => String(part).padStart(2, '0');
const stamp = (now: Date) =>
  `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;

/**
 * What went wrong, in a file of the data folder, for a report. The shell has it, because it is
 * there when the server and the window are not. Nothing goes in that `LogText` does not let through,
 * and nothing here may stop Fairuz: without a place to write, there is no log.
 */
export class AppLog {
  readonly #dir: string;
  readonly #path: string;
  readonly #old: string;
  readonly #text: LogText;
  readonly #now: () => Date;
  #last = '';
  #repeats = 0;

  constructor(dir: string, text: LogText, now: () => Date = () => new Date()) {
    this.#dir = dir;
    this.#path = join(dir, 'fairuz.log');
    this.#old = join(dir, 'fairuz.1.log');
    this.#text = text;
    this.#now = now;
  }

  get text(): LogText {
    return this.#text;
  }

  /** Something that happened, in words that are only ever Fairuz's own. */
  note(what: string): void {
    this.#write('shell', what);
  }

  /** What was printed somewhere. */
  printed(source: LogSource, output: string): void {
    const from = source === 'window' ? 'window' : 'process';
    const entry = this.#text.entry(output, { from });
    if (entry !== null) this.#write(source, entry);
  }

  /** The end of it, whole lines only. */
  tail(): string {
    const lines = [this.#old, this.#path].flatMap((path) => {
      try {
        return readFileSync(path, 'utf8').split('\n');
      } catch {
        return [];
      }
    });
    const last = lines.filter(Boolean).slice(-TAIL_LINES);
    let length = 0;
    const from = last.findLastIndex((line) => (length += line.length + 1) > TAIL_CHARS);
    return last.slice(from + 1).join('\n');
  }

  #write(source: LogSource, entry: string): void {
    const said = `${source.padEnd(6)} ${entry}`;
    this.#repeats = said === this.#last ? this.#repeats + 1 : 0;
    this.#last = said;
    if (this.#repeats >= MAX_REPEATS) return;
    const more = this.#repeats === MAX_REPEATS - 1 ? '\n  (from here on it is not repeated)' : '';
    try {
      mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
      if (this.#size() > MAX_BYTES) renameSync(this.#path, this.#old);
      // At once: the next thing to happen may be the end.
      appendFileSync(this.#path, `${stamp(this.#now())} ${said}${more}\n`, { mode: 0o600 });
    } catch {
      // The disk may be full, or the folder not ours.
    }
  }

  #size(): number {
    return statSync(this.#path, { throwIfNoEntry: false })?.size ?? 0;
  }
}

/** Hands on what comes in a stream, those lines at once that belong together. */
export function inLines(onLines: (lines: string) => void): {
  push: (chunk: string) => void;
  /** Nothing more comes. */
  flush: () => void;
} {
  let rest = '';
  let waiting: NodeJS.Timeout | undefined;
  const flush = () => {
    clearTimeout(waiting);
    waiting = undefined;
    const lines = rest;
    rest = '';
    if (lines.trim()) onLines(lines);
  };
  const push = (chunk: string) => {
    rest += chunk;
    // An error comes with the places it went through, over several lines and sometimes several chunks.
    if (rest.length > 64_000) flush();
    else waiting ??= setTimeout(flush, 50);
  };
  return { push, flush };
}
