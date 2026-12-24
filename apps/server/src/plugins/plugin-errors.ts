import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ServerMessage } from '@fairuz/contracts';
import { ERRORS_FILE } from './plugin-folder.ts';

/** What throws can throw again and again. */
const MOST_ERRORS = 50;

/** What is there of a plugin, for whoever writes it. */
export interface PluginState {
  folder: string;
  /** Why it can't be used at all. */
  problem: ServerMessage | null;
  /** The files that were looked at. */
  read: readonly string[];
  /** Another one whenever a file was saved. */
  files: string;
  runs: 'as_it_is' | 'as_it_was' | 'not_yet' | 'not';
}

const RUNS: Record<PluginState['runs'], string> = {
  as_it_is: 'It runs with these files.',
  as_it_was: 'What runs is from before the last change, until somebody presses the reload button.',
  not_yet: 'It does not run until somebody presses the reload button.',
  not: 'It does not run.',
};

/**
 * How it is with an added plugin, in a file beside its code: that is where a coding agent looks.
 * It is always there and says when which Fairuz looked last, so that nothing wrong can't be taken for not
 * looked at yet. What the window said goes when the window starts again.
 */
export class ErrorsFile {
  readonly #said = new Map<string, string[]>();
  /** What each one says, but for the time. */
  readonly #written = new Map<string, string>();
  readonly #appVersion: string;

  constructor(appVersion: string) {
    this.#appVersion = appVersion;
  }

  clear(): void {
    this.#said.clear();
  }

  /** What it said is about files that are not there any more. */
  forget(id: string): void {
    this.#said.delete(id);
  }

  /** What was thrown while the plugin ran. */
  add(id: string, text: string): void {
    const said = this.#said.get(id) ?? [];
    if (said.length < MOST_ERRORS && !said.includes(text)) this.#said.set(id, [...said, text]);
  }

  write(id: string, { folder, problem, read, files, runs }: PluginState): void {
    const path = join(folder, ERRORS_FILE);
    const said = this.#said.get(id) ?? [];
    const wrong = [
      ...(problem === null ? [] : [`It can't be used:\n\n${problem.detail ?? problem.message}`]),
      ...(said.length === 0 ? [] : [`Since the window of Fairuz started:\n\n${said.join('\n\n')}`]),
    ];
    const text = wrong.length > 0 ? wrong.join('\n\n') : 'Nothing wrong.';
    const written = [text, read.join(), files, runs].join('\0');
    if (this.#written.get(id) === written && existsSync(path)) return;
    const looked = `Fairuz ${this.#appVersion} looked at ${timeNow()}${read.length > 0 ? ` at ${read.join(', ')}` : ''}.`;
    try {
      writeFileSync(path, `${text}\n\n${looked} ${RUNS[runs]}\n`);
      this.#written.set(id, written);
    } catch (err) {
      // It is only for whoever writes the plugin, and the folder may be read-only.
      console.warn(`[fairuz] ${ERRORS_FILE} of ${id} could not be written:`, err);
    }
  }
}

/** By this computer's clock, as the times of files are shown. */
function timeNow(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}
