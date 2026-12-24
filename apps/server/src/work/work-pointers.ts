import {
  beginsWithTutor,
  isPartUnderWay,
  kindOfStep,
  type PluginReport,
  quizOfPart,
  stepIndexOf,
  stepOfPart,
  type ThreadMessage,
  WORK_SKILL_ID,
  type WorkPages,
  type WorkPart,
  type WorkState,
  type WorkStep,
  type WorkStepKind,
} from '@fairuz/contracts';
import { quotedLines, quoteUntrustedTitle } from '../providers/untrusted-title.ts';
import { UNTRUSTED_NOTE_HEADER } from '../tools/note-tools.ts';
import { UNTRUSTED_ITEM_HEADER } from '../tools/plugin-item-tools.ts';
import { withFairuz } from './with-fairuz.ts';
import type { PartInChat } from './work-service.ts';

/**
 * What the tutor is told while it works on something with the learner, step by step. The
 * recipe comes once, with its first words. Where the learner is, and what is in their note, comes
 * with every message, so that it never has to ask and never goes by what the note was before.
 */

/** Away for this long, they are greeted when they go on. */
const AWAY_MS = 3 * 60 * 60 * 1000;
/** A longer note is read with `read_note`. */
const NOTE_CHARS = 6000;

export type Greeting = 'start' | 'again' | 'step' | 'back' | 'anew';

const isTutorsTurn = ({ part, place }: PartInChat): boolean =>
  beginsWithTutor(stepOfPart(part, place), quizOfPart(part, place));

/** Why the tutor speaks by itself now. Null when it has nothing to say: they just go on. */
export function greetingFor(
  work: PartInChat,
  messages: readonly Pick<ThreadMessage, 'createdAt'>[],
  now: Date,
): Greeting | null {
  const { part, place } = work;
  if (!isPartUnderWay(part, place)) return null;
  const last = messages.at(-1);
  if (!last) return 'start';
  if (place.again && place.begun.length === 0) return 'again';
  if (isTutorsTurn(work) && !place.begun.includes(stepOfPart(part, place).id)) return 'step';
  return now.getTime() - Date.parse(last.createdAt) > AWAY_MS ? 'back' : null;
}

/** The same when its first words are asked for again, though nothing new has come up since. */
export const greetingAnew = (
  work: PartInChat,
  messages: readonly Pick<ThreadMessage, 'createdAt'>[],
  now: Date,
): Greeting =>
  greetingFor(work, messages, now) ??
  (isPartUnderWay(work.part, work.place) && isTutorsTurn(work) ? 'step' : 'anew');

const NOTHING_WRITTEN = 'The learner has written nothing: you speak first.';

/** `called` is what the part is, such as an item. */
export function greetingPointer(greeting: Greeting, called: string): string {
  switch (greeting) {
    case 'start':
      return `[${NOTHING_WRITTEN} They have just started this ${called}.]`;
    case 'again':
      return `[${NOTHING_WRITTEN} They do this ${called} once more, from its first step and on a new page. Say in a sentence or two what to do differently this time, going by how it went.]`;
    case 'step':
      return `[${NOTHING_WRITTEN} They have come to the step they are at now: begin it with them.]`;
    case 'back':
      return `[${NOTHING_WRITTEN} They are back after some time and go on with this ${called}: say in a sentence or two where you stopped and what is next. When the step they are at is a conversation, go on with it.]`;
    case 'anew':
      return `[${NOTHING_WRITTEN} They asked for these words again: say in a sentence or two what helps them where they are now.]`;
  }
}

/** The same turn once it is history. */
export const GREETED = '[The learner had written nothing here: you spoke first.]';

/** In place of words of the learner's, when they are done with what the step they are at is done in. */
export const STEP_FINISHED =
  '[The learner has written nothing: Fairuz tells you that they are done with what this step is done in. Say in a sentence or two what it shows, or ask one question about it, as your recipe says. They go on to the next step themselves, with the button over the page.]';

export const isStepFinishedIn = (
  { part, place }: PartInChat,
  reports: readonly Pick<PluginReport, 'about' | 'itemId'>[],
): boolean => {
  const { doneIn } = stepOfPart(part, place);
  const itemId = doneIn && 'itemId' in doneIn ? doneIn.itemId : null;
  return (
    itemId !== null &&
    reports.some((report) => report.about === 'finished' && report.itemId === itemId)
  );
};

/** What the tutor works by in a chat of something that is worked on step by step. */
export const isWorkSkill = (skillId: string | null): boolean => skillId === WORK_SKILL_ID;

/** The first message of a chat with its Skill is where the recipe belongs. */
export const isFirstWithSkill = (
  messages: readonly Pick<ThreadMessage, 'skillId'>[],
  index: number,
): boolean => messages.findIndex((m) => m.skillId === messages[index]?.skillId) === index;

export interface WorkNow {
  work: PartInChat;
  /** Pages as the tutor reads them, with the file they are in. */
  pagesText: (pages: WorkPages) => string;
  /** `hasWaiting`: the tutor added to it, and the learner has not opened it since. */
  note: { id: string; title: string; markdown: string; hasWaiting: boolean } | null;
  /** What they draw in. */
  board: { id: string; pluginId: string; title: string } | null;
  /** Whether there is a plugin to do a step by hand with. */
  hasBoards: boolean;
  /** The quiz made for it, and how far they are with it. */
  quiz: string | null;
  /** Chats about what belongs together with it, the latest first. */
  earlier: { chatId: string; title: string; state: string }[];
}

/** As the recipe calls them. */
const KIND_WORDS: Record<WorkStepKind, string> = {
  read: 'read',
  note: 'note',
  drawing: 'board',
  item: 'item',
  quiz: 'quiz',
  talk: 'talk',
  search: 'search',
  away: 'away',
};

/** The tutor’s own words, where brackets can be part of a formula. */
export const quote = (text: string) => JSON.stringify(text.replace(/\s+/g, ' ').trim());

const REVIEWED = {
  asked:
    'They have handed in the work of this step: look at all of it now and, unless there is nothing there yet, call review_work with what you think.',
  open: 'You have looked at the work of this step, and something in it was not right yet.',
  right: 'You have looked at the work of this step, and it was right.',
};

function describeStep(step: WorkStep, { pagesText, hasBoards }: WorkNow): string {
  const { text, pages, forTutor, searchFor, isFromMemory, isHandedIn, isToCorrect, isMissing } =
    step;
  const kind = kindOfStep(step);
  const facts = [
    kind && KIND_WORDS[kind],
    forTutor ? quote(forTutor) : null,
    pages
      ? pagesText(pages)
      : isFromMemory
        ? 'without the book'
        : kind === 'read'
          ? 'not in their files'
          : null,
    kind === 'drawing' && !hasBoards ? 'on paper: they send a photo' : null,
    kind === 'item' ? `itemId=${(step.doneIn as { itemId: string }).itemId}` : null,
    isMissing ? 'what it was done in is not there now, so nothing opens for it' : null,
    isHandedIn ? 'they hand it in' : null,
    isToCorrect ? 'skipped when the work before it is right' : null,
    searchFor ? `search words ${quote(searchFor)}` : null,
  ].filter(Boolean);
  return `${facts.length > 0 ? `[${facts.join(', ')}] ` : ''}${quote(text)}`;
}

const HOUR = 60;
const span = (minutes: number): string => {
  if (minutes < 1) return 'less than a minute';
  if (minutes < 2 * HOUR) return counted(minutes, 'minute');
  return minutes < 48 * HOUR
    ? counted(minutes / HOUR, 'hour')
    : counted(minutes / HOUR / 24, 'day');
};
const counted = (count: number, what: string): string =>
  `${Math.round(count)} ${what}${Math.round(count) === 1 ? '' : 's'}`;

/**
 * How it went, as Fairuz counted it: an AI that is to find out such a thing itself finds what is
 * not there. Null for what nothing is known of.
 */
export function howItWent(
  { minutes }: Pick<WorkPart, 'minutes'>,
  { startedAt, doneAt, seconds, handIns, reviews, notRight }: WorkState,
): string | null {
  if (startedAt === null || doneAt === null) return null;
  const all = (Date.parse(doneAt) - Date.parse(startedAt)) / 60_000;
  const planned = minutes === null ? '' : ` (planned: ${counted(minutes, 'minute')})`;
  // Its own judgement, which it can have been wrong in, and nothing where it gave none.
  const found =
    notRight === 0 ? 'nothing wrong' : `something not right yet ${counted(notRight, 'time')}`;
  const judged =
    reviews === 0 ? '' : ` You judged it ${counted(reviews, 'time')}, and found ${found}.`;
  const work = handIns === 0 ? '' : ` They handed in work ${counted(handIns, 'time')}.${judged}`;
  return `Fairuz saw them at it for ${span(seconds / 60)}${planned}, and from beginning to end it took ${span(all)}.${work} What they do on paper is not counted, and quick can be known well or rushed.`;
}

export function workPointer(state: WorkNow): string {
  const { work, note, board, quiz, earlier } = state;
  const { part, place, words } = work;
  const going = isPartUnderWay(part, place);
  const at = stepIndexOf(part, place);
  const lines = [
    `[${words.intro}`,
    'Its steps:',
    ...part.steps.map((step, i) => {
      const here = going && i === at ? ' <- they are at this step' : '';
      return `${i + 1}. ${describeStep(step, state)}${here}`;
    }),
    ...(part.isLaidOut ? [] : [words.layOut]),
    ...(going
      ? place.review
        ? [REVIEWED[place.review]]
        : place.finished.includes(part.steps[at]!.id)
          ? ['They are done with what this step is done in, and have not gone on yet.']
          : []
      : [
          `They have ticked it off as done. They start the next ${words.called} themselves.`,
          howItWent(part, place),
        ].filter((line) => line !== null)),
    ...(quiz ? [quiz] : []),
    ...(board
      ? [
          `They draw in ${quoteUntrustedTitle(board.title)} (itemId=${board.id}, plugin=${board.pluginId}). It can have changed since you last saw it: call read_plugin_item with this id before you say anything about it.`,
        ]
      : []),
    ...(earlier.length > 0
      ? [
          `${words.others}, which read_chat can read: ${earlier.map(({ chatId, title, state: how }) => `${quoteUntrustedTitle(title)} (chatId=${chatId}, ${how})`).join('; ')}.`,
        ]
      : []),
  ];
  const text = note?.markdown.trim() ?? '';
  const noteText = note
    ? `\n[Their note ${quoteUntrustedTitle(note.title)} (notePageId=${note.id}), as it is right now, with “> ” before each line${text.length > NOTE_CHARS ? '; cut here, so read the rest with read_note' : ''}. Sketches and pictures in it are only seen with read_note.]\n${UNTRUSTED_NOTE_HEADER}\n${text ? quotedLines(text.slice(0, NOTE_CHARS)) : '(empty)'}\n[End of their note${note.hasWaiting ? '. What you added yourself is not in it yet, and is no work of theirs: it goes in when they open it' : ''}]`
    : '';
  const about = part.about.trim();
  const aboutText = about
    ? `\n[What this ${words.called} is about, as it is saved, with “> ” before each line.]\n${UNTRUSTED_ITEM_HEADER}\n${quotedLines(about)}\n[End of what it is about.]`
    : '';
  const step = stepOfPart(part, place);
  // Steps that are still to be laid out come before any of them is begun.
  const isTalk = going && part.isLaidOut && kindOfStep(step) === 'talk';
  const talk = isTalk
    ? `\n${withFairuz(quote(step.text), step.forTutor ? quote(step.forTutor) : null)}`
    : '';
  return `${lines.join('\n')}]${aboutText}${noteText}${talk}`;
}
