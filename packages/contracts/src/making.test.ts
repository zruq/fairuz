import { describe, expect, it } from 'vite-plus/test';
import type { MessageStep, QuizRef } from './domain.ts';
import { afterQuiz, makingsIn, type Making } from './making.ts';

const DECK: Making = {
  skillId: 'decks/make',
  called: 'deck',
  tool: 'decks_make',
  tools: ['decks_make', 'decks_change', 'decks_read'],
  meanwhile: 'Ask how many cards they want.',
  quizIsIn: 'Leave out what they know.',
};
const TIMELINE: Making = {
  ...DECK,
  skillId: 'timeline/make',
  called: 'timeline',
  tools: ['timeline_make'],
};
const makingOf = (id: string) => [DECK, TIMELINE].find(({ skillId }) => skillId === id) ?? null;
/** Starting quizzes, by the aid in their name. */
const starting = (id: string) =>
  id.startsWith('quiz ') ? { skillId: `${id.split(' ')[1]}/make` } : null;
const read = (messages: Parameters<typeof makingsIn>[0]) =>
  makingsIn(messages, { makingOf, starting });

const step = (toolName: string, more: Partial<MessageStep> = {}): MessageStep => ({
  toolName,
  input: {},
  isError: false,
  ...more,
});
const target = (id: string) => ({ target: { kind: 'plugin_item' as const, id } });
const learner = (skillId: string | null = null, quizRef: QuizRef | null = null) => ({
  role: 'user' as const,
  steps: [],
  artifactIds: [],
  skillId,
  quizRef,
  createdAt: '2026-12-24T09:00:00.000Z',
});
const tutor = (...steps: MessageStep[]) => ({
  role: 'assistant' as const,
  steps,
  artifactIds: [] as string[],
  skillId: null,
  quizRef: null,
  createdAt: '2026-12-24T09:01:00.000Z',
});
const gets = (skillId: string) => step('get_recipe', { input: { skillId } });
const made = step('decks_make', target('deck_1'));

describe('what a chat makes over several replies', () => {
  const all = (...messages: Parameters<typeof makingsIn>[0][number][]) =>
    read(messages).map(({ making, isMade }) => [making.called, isMade]);
  /** Of the only one. */
  const state = (...messages: Parameters<typeof makingsIn>[0][number][]) => {
    const [first, ...others] = all(...messages);
    expect(others).toEqual([]);
    return first ?? null;
  };

  it('is being made from the request until it is there', () => {
    expect(state(learner(), tutor())).toBeNull();
    expect(state(learner(DECK.skillId), tutor())).toEqual(['deck', false]);
    // Asked for in the learner’s own words.
    expect(state(learner(), tutor(gets(DECK.skillId)), learner())).toEqual(['deck', false]);
    expect(state(learner(), tutor(gets('practice-drill')))).toBeNull();
    expect(state(learner(DECK.skillId), tutor(), learner(), tutor(made))).toEqual(['deck', true]);
    // All in one reply.
    expect(state(learner(), tutor(gets(DECK.skillId), made))).toEqual(['deck', true]);
    const refused = { ...made, isError: true };
    expect(state(learner(DECK.skillId), tutor(refused))).toEqual(['deck', false]);
    // It said something, and nothing came of it.
    expect(state(learner(DECK.skillId), tutor(step('decks_make')))).toEqual(['deck', false]);
  });

  it('is there as well when the tutor changed one instead, and not when it only read it', () => {
    const asked = learner(DECK.skillId);
    expect(state(asked, tutor(step('decks_read')))).toEqual(['deck', false]);
    expect(state(asked, tutor(step('decks_change', target('deck_1'))))).toEqual(['deck', true]);
  });

  it('begins again when the learner asks for another, and not with the recipe alone', () => {
    const asked = learner(DECK.skillId);
    expect(state(asked, tutor(made), learner(), tutor(gets(DECK.skillId)))).toEqual(['deck', true]);
    expect(state(asked, tutor(made), asked, tutor())).toEqual(['deck', false]);
    // The recipe can also come after the tutor changed one that was there before this chat.
    const changed = tutor(step('decks_change', target('deck_1')));
    expect(state(learner(), changed, learner(), tutor(gets(DECK.skillId)))).toEqual(['deck', true]);
  });

  it('has a place of its own for each study aid', () => {
    const [deck, timeline] = [learner(DECK.skillId), learner(TIMELINE.skillId)];
    const drawn = tutor(step('timeline_make', target('timeline_1')));
    expect(all(deck, tutor(), timeline, tutor())).toEqual([
      ['deck', false],
      ['timeline', false],
    ]);
    // One that waits is not forgotten over the other, nor is one begun again to change it.
    expect(all(deck, tutor(), timeline, drawn)).toEqual([
      ['deck', false],
      ['timeline', true],
    ]);
    expect(all(deck, tutor(made), timeline, tutor(gets(DECK.skillId)))).toEqual([
      ['deck', true],
      ['timeline', false],
    ]);
    // The one begun last is the last.
    expect(all(deck, tutor(made), timeline, drawn, deck)).toEqual([
      ['timeline', true],
      ['deck', false],
    ]);
  });
});

describe('the starting quiz of what a chat makes', () => {
  const quiz = (id: string, ...steps: MessageStep[]) => ({ ...tutor(...steps), artifactIds: [id] });
  const quizOf = (...messages: Parameters<typeof makingsIn>[0][number][]) =>
    read(messages).map(({ making, quizId }) => [making.called, quizId]);
  const [deck, timeline] = [learner(DECK.skillId), learner(TIMELINE.skillId)];

  it('goes to the aid that it was made for, whatever came first', () => {
    expect(quizOf(deck, timeline, quiz('quiz decks 1'))).toEqual([
      ['deck', 'quiz decks 1'],
      ['timeline', null],
    ]);
    expect(quizOf(learner(), quiz('quiz decks 1'), learner(), tutor(gets(DECK.skillId)))).toEqual([
      ['deck', 'quiz decks 1'],
    ]);
    expect(quizOf(learner(), quiz('quiz decks 1'), deck, tutor())).toEqual([
      ['deck', 'quiz decks 1'],
    ]);
    // Of two the last one, and no other artifact.
    expect(quizOf(deck, quiz('quiz decks 1'), quiz('quiz decks 2'), quiz('mistake'))).toEqual([
      ['deck', 'quiz decks 2'],
    ]);
  });

  it('is used up once something was made after it and another is asked for', () => {
    const withQuiz = [deck, quiz('quiz decks 1')];
    // They finish it after the deck is there: that can still change it.
    expect(quizOf(...withQuiz, learner(), tutor(made))).toEqual([['deck', 'quiz decks 1']]);
    expect(quizOf(...withQuiz, deck, tutor())).toEqual([['deck', 'quiz decks 1']]);
    expect(quizOf(...withQuiz, learner(), tutor(made), deck)).toEqual([['deck', null]]);
    // One that came after what was made is for the next.
    expect(quizOf(deck, tutor(made), learner(), quiz('quiz decks 1'), deck)).toEqual([
      ['deck', 'quiz decks 1'],
    ]);
  });

  it('begins as made where the reply with it changed what was there', () => {
    const changed = quiz('quiz decks 1', step('decks_change', target('deck_1')));
    expect(read([learner(), changed])).toMatchObject([{ isMade: true, quizId: 'quiz decks 1' }]);
    expect(read([learner(), changed, learner(), tutor()])[0]!.isMade).toBe(true);
  });

  it('is no request for anything by itself', () => {
    const [now] = read([learner(), quiz('quiz decks 1')]);
    expect(now).toMatchObject({ isAskedFor: false, isMade: false });
    const [then] = read([learner(), quiz('quiz decks 1'), learner(), tutor(gets(DECK.skillId))]);
    expect(then).toMatchObject({ isAskedFor: true, isMade: false });
  });
});

it('counts what is made from their first message that has no answer', () => {
  const at = (hour: number, message: Parameters<typeof makingsIn>[0][number]) => ({
    ...message,
    createdAt: `2026-12-24T${hour}:00:00.000Z`,
  });
  const [lost, again] = [at(11, learner(DECK.skillId)), at(12, learner(DECK.skillId))];
  const before = [at(9, learner()), at(10, tutor())];
  expect(read([...before, lost, again])).toMatchObject([{ since: lost.createdAt }]);
  const asked = [at(11, learner()), at(12, learner()), at(13, tutor(gets(DECK.skillId)))];
  expect(read([...before, ...asked])).toMatchObject([{ since: lost.createdAt }]);
});

describe('what came of a quiz', () => {
  const sent = learner(null, { artifactId: 'quiz_1', runId: 'run_1' });

  it('is what was saved once the tutor had the result', () => {
    expect(afterQuiz([learner(), tutor(made)], 'run_1', DECK.tools)).toEqual({
      isSent: false,
      made: null,
    });
    const aboutOne = learner(null, { artifactId: 'quiz_1', runId: 'run_1', itemId: 'q1' });
    expect(afterQuiz([aboutOne, tutor(made)], 'run_1', DECK.tools).isSent).toBe(false);
    expect(afterQuiz([tutor(made), sent, tutor()], 'run_1', DECK.tools)).toEqual({
      isSent: true,
      made: null,
    });
    expect(afterQuiz([sent, tutor(made)], 'run_1', DECK.tools)).toEqual({
      isSent: true,
      made: { kind: 'plugin_item', id: 'deck_1' },
    });
  });

  it('is nothing that was made with other tools, before or after it', () => {
    const others = ['save_quiz', 'whiteboards_draw', 'open_item'].map((tool) =>
      step(tool, target('other')),
    );
    expect(afterQuiz([sent, tutor(...others)], 'run_1', DECK.tools).made).toBeNull();
    const all = [sent, tutor(made), tutor(...others)];
    expect(afterQuiz(all, 'run_1', DECK.tools).made).toEqual({ kind: 'plugin_item', id: 'deck_1' });
  });
});
