const MAX_CHARS = 120;

/**
 * Titles come from file names, the learner or model output, so they are untrusted. JSON-quote them
 * (escaping quotes, newlines and control characters) and cap their length so a crafted title
 * cannot break out of the app-written `[Active View: ...]` pointer.
 */
export function quoteUntrustedTitle(title: string): string {
  const capped = title.length > MAX_CHARS ? `${title.slice(0, MAX_CHARS)}…` : title;
  return JSON.stringify(capped.replace(/[[\]]/g, (ch) => (ch === '[' ? '(' : ')')));
}

/** Everything that a line can end with, also for a model. */
const LINE_ENDS = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;

/**
 * A longer text that is not Fairuz's own, with `> ` before each line of it: so nothing in it can look
 * like an instruction of Fairuz's, or like the end of the text.
 */
export const quotedLines = (text: string): string =>
  text
    .split(LINE_ENDS)
    .map((line) => `> ${line}`)
    .join('\n');
