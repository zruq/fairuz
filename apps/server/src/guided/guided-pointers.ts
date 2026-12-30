import {
  type Crop,
  GUIDED_AWAY_MS,
  type GuidedReading,
  partAt,
  placeIn,
  type ThreadMessage,
} from '@fairuz/contracts';
import { quoteUntrustedTitle } from '../providers/untrusted-title.ts';

/**
 * What the tutor is told while it reads something with the learner: where they are comes
 * with every message, so that it never has to ask, and why it speaks now when it speaks by itself.
 */

export type Occasion = 'part' | 'question' | 'end' | 'back';

/** What there is to say at a place, also when it was said and they ask for it again. */
export const occasionAt = ({ stage }: Pick<GuidedReading, 'stage'>): Occasion =>
  stage === 'done' ? 'end' : stage === 'reading' ? 'part' : 'question';

/** Why the tutor speaks by itself now. Null when it has nothing to say: they just read on. */
export function occasionFor(
  reading: GuidedReading,
  messages: readonly Pick<ThreadMessage, 'createdAt'>[],
  now: Date,
): Occasion | null {
  if (!reading.spoken.includes(placeIn(reading))) return occasionAt(reading);
  const last = messages.at(-1);
  const isAway = last && now.getTime() - Date.parse(last.createdAt) > GUIDED_AWAY_MS;
  return isAway && reading.stage !== 'done' ? 'back' : null;
}

const NOTHING_WRITTEN = 'The learner has written nothing: you speak first.';

/** The tutor's own words, where brackets can be part of a formula. */
const quote = (text: string) => JSON.stringify(text.replace(/\s+/g, ' ').trim());

const QUESTION_CHARS = 500;

export function occasionPointer(
  occasion: Occasion,
  reading: GuidedReading,
  /** Something the learner asked that never got a reply, before they went on. */
  unanswered: string | null = null,
  /** They finished something whose result never got a reply either. */
  isResultOpen = false,
): string {
  const pointer = pointerOf(occasion, reading);
  if (isResultOpen) {
    return `${pointer}\n[Before that they finished what the last message here is about, and got no reply. Say first, briefly, what it shows, and take the next step you planned for it.]`;
  }
  return unanswered
    ? `${pointer}\n[Before that they asked something here that got no reply: ${quote(unanswered.slice(0, QUESTION_CHARS))} Answer it first, briefly.]`
    : pointer;
}

function pointerOf(occasion: Occasion, reading: GuidedReading): string {
  switch (occasion) {
    case 'part':
      return `[${NOTHING_WRITTEN} They have gone on to part ${reading.at + 1}, and its pages are before them. In one to three short sentences: what helps them read this part, which is not already above the page. Look back at the part before only when there is a reason to, such as something easily missed or needed now. Ask nothing.]`;
    case 'question':
      return `[${NOTHING_WRITTEN} They have finished part ${reading.at + 1} and want to go on. Ask them your question to it now, in your own words and fitted to what was said here: ${quote(partAt(reading).question)} Only the question, without its answer or a hint.]`;
    case 'end':
      return `[${NOTHING_WRITTEN} They have read it to the end: close it as your recipe says.]`;
    case 'back':
      return `[${NOTHING_WRITTEN} They are back after some time and go on reading: say in one or two sentences where you stopped, in terms of what it was about, and what comes now.]`;
  }
}

const HERE: Record<GuidedReading['stage'], string> = {
  reading: 'they are reading this part',
  asked: 'they have finished this part, and there is your question to it',
  answered: 'they have finished this part, and said something to your question',
  done: '',
};

export function guidedReadingPointer(
  reading: GuidedReading,
  {
    fileTitle,
    pageAsPrinted,
    notes,
  }: {
    fileTitle: string;
    pageAsPrinted: (page: number) => string;
    /** Those on the pages. */
    notes: readonly Crop[];
  },
): string {
  const { title, parts, at, stage, spoken, resourceId } = reading;
  const isDone = stage === 'done';
  const list = parts.map(({ title: name, from, to, lookFor, question, end }, i) => {
    const pages = [...new Set([from, to])].map(pageAsPrinted).join(' to ');
    const facts = [
      `PDF ${from === to ? 'page' : 'pages'} ${pages}`,
      `look for: ${quote(lookFor)}`,
      question ? `your question at its end: ${quote(question)}` : null,
      end ? null : 'ends with its last page',
    ].filter(Boolean);
    const here = !isDone && i === at ? ` <- ${HERE[stage]}` : '';
    return `${i + 1}. ${quote(name)} (${facts.join('; ')})${here}`;
  });
  const isNew = !spoken.includes(placeIn(reading));
  const lines = [
    `[You read ${quoteUntrustedTitle(title)} in ${quoteUntrustedTitle(fileTitle)} (resourceId=${resourceId}) with the learner in this chat, part by part. Above its pages Fairuz shows what to look for in the part they are at, with a button to go on, and your mark stands where the part ends. The parts:`,
    ...list,
    ...(isDone ? ['They have read all of it.'] : []),
    ...(isNew && stage === 'reading'
      ? ['You have said nothing about this part yet.']
      : isNew && stage === 'asked'
        ? ['You have not asked it yet.']
        : []),
    ...(notes.length > 0
      ? [
          `Your comments on its pages: ${notes.map(({ id, pageNum, marginNote }) => `${quote(marginNote?.text ?? '')} (cropId=${id}, page ${pageNum}${marginNote?.said ? ', with an answer of theirs' : ''})`).join('; ')}.`,
        ]
      : []),
  ];
  return `${lines.join('\n')}]`;
}
