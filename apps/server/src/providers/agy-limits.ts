import { httpStatusIn } from './failure-facts.ts';
import { resetTime } from './turn-notice.ts';

/**
 * How Antigravity says that a limit is reached. Over ACP it has only words for that: the turn ends
 * like any other, and the last line of the reply is a notice of its own, also after what the tutor
 * wrote before (both seen with `1.6.4` on 2026-12-26, `docs/providers.md`):
 *
 *     ⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 8m51s.
 *
 * `Third-party` is what `1.6.4` calls the quota of the models that are not Google's.
 */
const OPENINGS = ['⚠ Individual quota reached.', '⚠ Third-party quota reached.'];

/** All that may follow, so that a line which goes on to explain the notice is none. */
const REST = /^(?: Please [^.\n]{1,120}\.)?(?: Resets in [\dhms.]+\.)?$/u;

/** The last line with something in it, and what is before it. */
function lastLine(text: string): { before: string; line: string } {
  const written = text.trimEnd();
  const start = written.lastIndexOf('\n') + 1;
  return { before: written.slice(0, start).trimEnd(), line: written.slice(start) };
}

/** The notice at the end of a reply, and what the tutor wrote before it. */
export function agyLimitNotice(text: string): { before: string; said: string } | null {
  const { before, line } = lastLine(text);
  const opening = OPENINGS.find((words) => line.startsWith(words));
  if (!opening || !REST.test(line.slice(opening.length))) return null;
  return { before, said: line.slice('⚠ '.length) };
}

/** How much of a reply that is still being written can't be the beginning of a notice. */
export function agySafeLength(text: string): number {
  const { before, line } = lastLine(text);
  const mayBeNotice = OPENINGS.some((words) => words.startsWith(line) || line.startsWith(words));
  return mayBeNotice ? before.length : text.length;
}

const UNIT_MS: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1000 };

/** “Resets in 2h44m5s”, counted from now. */
function resetsAt(said: string): string | undefined {
  const wait = /\bResets in ((?:\d+(?:\.\d+)?[hms])+)(?!\w)/u.exec(said)?.[1];
  if (!wait) return undefined;
  const parts = [...wait.matchAll(/([\d.]+)([hms])/gu)];
  return resetTime(parts.reduce((at, [, n, unit]) => at + Number(n) * UNIT_MS[unit!]!, Date.now()));
}

/** However it says so, but not that of a disk. */
const QUOTA = /(?<!\bdisk )(?:\b|_)quota(?:\b|_)/iu;
const BUSY = /\brate.?limit|\btoo many requests\b|\bRESOURCE_?EXHAUSTED\b/iu;
const NOT_SIGNED_IN = /unauth|\blogin\b/iu;

/** What an error of Antigravity is about. A number only counts where it is named as a status. */
export function classifyAgyError(said: string): {
  code: 'quota_exceeded' | 'rate_limited' | 'auth_error' | 'provider_error';
  resetsAt?: string | undefined;
} {
  const status = httpStatusIn(said);
  if (QUOTA.test(said)) return { code: 'quota_exceeded', resetsAt: resetsAt(said) };
  if (status === '429' || BUSY.test(said)) return { code: 'rate_limited' };
  if (status === '401' || NOT_SIGNED_IN.test(said)) return { code: 'auth_error' };
  return { code: 'provider_error' };
}
