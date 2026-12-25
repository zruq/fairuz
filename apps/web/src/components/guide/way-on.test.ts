import { describe, expect, it } from 'vite-plus/test';
import { begunItem } from '../../testing/plan-items.ts';
import { wayOn } from './way-on.ts';

const TODAY = '2026-12-23';

const itemWith = (work: object, more: object = {}) =>
  begunItem({
    id: 'a',
    kind: 'practice',
    title: 'Write the numbers',
    date: TODAY,
    steps: [
      { kind: 'note', text: 'Write', check: true },
      { kind: 'note', text: 'Correct', corrects: true },
      { kind: 'talk', text: 'Say it' },
    ],
    work: { threadId: 't', noteId: 'n', ...work },
    ...more,
  });

const way = ({ part, place }: ReturnType<typeof begunItem>, more: object = {}) =>
  wayOn({ part, place, next: null, isOnScreen: true, isReplying: false, ...more });

describe('wayOn', () => {
  it('asks for the work to be handed in before the next step', () => {
    expect(way(itemWith({ at: 0 }))).toEqual({ kind: 'check' });
    expect(way(itemWith({ at: 0, review: 'asked' }), { isReplying: true })).toEqual({
      kind: 'check',
    });
  });

  it('goes on once the tutor has answered, whatever it said', () => {
    expect(way(itemWith({ at: 0, review: 'asked' }))).toEqual({ kind: 'next', stepId: '1' });
    expect(way(itemWith({ at: 0, review: 'open' }))).toEqual({ kind: 'next', stepId: '1' });
  });

  it('skips the correcting when nothing was wrong', () => {
    expect(way(itemWith({ at: 0, review: 'right' }))).toEqual({ kind: 'next', stepId: '2' });
  });

  it('brings the work back when it is not on screen', () => {
    expect(way(itemWith({ at: 0 }), { isOnScreen: false })).toEqual({ kind: 'open', isNew: false });
    expect(way(itemWith({ at: 0, noteId: null }), { isOnScreen: false })).toEqual({
      kind: 'open',
      isNew: true,
    });
  });

  it('ticks it off at the last step, unless a quiz does that', () => {
    expect(way(itemWith({ at: 2 }))).toEqual({ kind: 'done' });
    const steps = [{ kind: 'quiz', text: 'Quiz' }];
    const atQuiz = itemWith({ at: 0 }, { kind: 'quiz', quizId: 'art', steps });
    expect(way(atQuiz, { isTickedByQuiz: true })).toBeNull();
    expect(way(atQuiz)).toEqual({ kind: 'done' });
  });

  it('goes to what comes after it once it is done, and not while it is done once more', () => {
    const next = { title: 'Read on' };
    const done = itemWith({ at: 2 }, { doneOn: TODAY });
    expect(way(done, { next })).toEqual({ kind: 'start', next });
    expect(way(done)).toBeNull();
    const again = itemWith({ at: 2, again: true }, { doneOn: TODAY });
    expect(way(again, { next })).toEqual({ kind: 'done' });
  });
});
