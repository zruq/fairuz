import { type MessageStep, parseSandboxOutput } from '@fairuz/contracts';
import { baseToolName } from '../../lib/tool-labels.ts';

export const isCalculation = ({ toolName }: Pick<MessageStep, 'toolName'>): boolean =>
  baseToolName(toolName) === 'run_python_sandbox';

export const hasFailed = (step: MessageStep): boolean =>
  step.isError || (isCalculation(step) && parseSandboxOutput(step.output)?.timedOut === true);

/** What another id weighs, in characters: as much as a sentence, since it is about something else. */
const OTHER_ID = 40;

/** Every line of text and every value in what a tool was called with, and whether that is an id. */
function saidIn(sent: unknown, field = ''): [said: string, isId: boolean][] {
  if (typeof sent === 'object' && sent !== null) {
    return Object.entries(sent).flatMap(([key, value]) =>
      saidIn(value, Array.isArray(sent) ? field : key),
    );
  }
  if (!['string', 'number', 'boolean'].includes(typeof sent)) return [];
  const isId = /^id$|Id$/.test(field);
  return `${sent as string | number | boolean}`
    .split('\n')
    .flatMap((line) => (line.trim() ? [[line.trim(), isId]] : []));
}

/**
 * Whether a call does once more what an earlier one was to do: the same tool, and most of what was sent
 * is sent again. That it is about the same thing proves nothing, since two changes to one plan are too.
 * In doubt it is another one, so that nobody is kept from hearing that something was lost.
 */
function isSentAgain(first: MessageStep, later: MessageStep): boolean {
  if (baseToolName(first.toolName) !== baseToolName(later.toolName)) return false;
  const again = new Map(saidIn(later.input));
  let kept = 0;
  let gone = 0;
  for (const [said, isId] of new Map(saidIn(first.input))) {
    if (!again.has(said)) gone += isId ? OTHER_ID : said.length;
    else if (!isId) kept += said.length;
  }
  return gone === 0 || kept > gone;
}

/** Of what the tutor tried several times only the last try: that one failed is nothing to know of then. */
export const lastTries = <T extends MessageStep>(steps: readonly T[]): T[] =>
  steps.filter(
    (step, i) => !hasFailed(step) || !steps.slice(i + 1).some((later) => isSentAgain(step, later)),
  );
