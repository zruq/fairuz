import { WORK_MAX_PARTS, WorkPartsSchema } from '@fairuz/contracts';
import type { WorkPart, WorkStep } from 'fairuz/next';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { DataFormat, ItemData } from '../plugin.ts';
import { contentOf } from './item-content.ts';
import { workPartsOf } from './work-parts.ts';

const writeDown = vi.hoisted(() => vi.fn());
vi.mock('../added/errors.ts', () => ({ writeDown }));
afterEach(() => vi.restoreAllMocks());

const kindWith = (parts: unknown): DataFormat => ({
  version: 1,
  next: {
    work: {
      parts: (typeof parts === 'function' ? parts : () => parts) as () => WorkPart[],
      finish: (data) => data,
    },
  },
});
/** Its parts, and what is said to whoever writes the plugin. */
const read = (parts: unknown) => {
  const { parts: read_, problem } = workPartsOf(kindWith(parts), {});
  // What the server would refuse is never sent to it.
  expect(WorkPartsSchema.parse(read_)).toEqual(read_);
  return { parts: read_, said: problem instanceof Error ? problem.message : null };
};
const step = (more: Partial<WorkStep> = {}): WorkStep => ({ id: 's', text: 'Do it', ...more });
const part = (more: object = {}) => ({
  id: 'p',
  title: 'One',
  about: '',
  steps: [step()],
  ...more,
});

describe('what a plugin says can be worked on', () => {
  it('is saved with all that is left out', () => {
    const { parts, said } = read([
      part({
        about: ' $1 + 1$ ',
        pages: { fileId: 'book', from: 3, to: 4 },
        group: 'g',
        quizId: 'quiz',
        steps: [
          step({ id: '1', doneIn: { note: {} }, isHandedIn: true }),
          step({ id: '2', doneIn: { itemId: 'pi_1' }, searchFor: '' }),
          step({ id: '3', pages: { fileId: 'book', from: 3, to: 3 }, isReading: false }),
          step({ id: '4', doneIn: { quiz: true }, forTutor: 'two questions' }),
          step({ id: '5', doneIn: { thisItem: true } }),
        ],
      }),
    ]);
    expect(said).toBeNull();
    expect(parts).toMatchObject([
      {
        about: '$1 + 1$',
        pages: { resourceId: 'book', from: 3, to: 4 },
        group: 'g',
        quizId: 'quiz',
        isDone: false,
        isLaidOut: true,
        steps: [
          { doneIn: { note: { start: '' } }, isHandedIn: true, isReading: null, searchFor: null },
          { doneIn: { itemId: 'pi_1' }, searchFor: '' },
          { doneIn: null, pages: { resourceId: 'book', from: 3, to: 3 }, isReading: false },
          { doneIn: { quiz: true }, forTutor: 'two questions' },
          { doneIn: { thisItem: true } },
        ],
      },
    ]);
  });

  it('has a step that stands in until the tutor lays them out', () => {
    const own = [step({ text: 'Read it first' })];
    const { parts } = read([
      part({ id: 'none', steps: [] }),
      part({ id: 'own', steps: own, isLaidOut: false }),
    ]);
    expect(parts).toMatchObject([
      { isLaidOut: false, steps: [{ text: 'One', tutorBegins: true }] },
      { isLaidOut: false, steps: [{ text: 'Read it first', tutorBegins: false }] },
    ]);
  });

  it('is cut where it is too long, and said so', () => {
    const long = 'x'.repeat(5_000);
    for (const [more, name, most] of [
      [{ title: long }, 'title', 160],
      [{ about: long }, 'about', 2_000],
      [{ steps: [step({ text: long })] }, 'text', 400],
      [{ steps: [step({ forTutor: long })] }, 'forTutor', 400],
      [{ steps: [step({ searchFor: long })] }, 'searchFor', 200],
      [{ steps: [step({ doneIn: { note: { start: long } } })] }, 'start', 2_000],
    ] as const) {
      const { parts, said } = read([part(more), part({ id: 'other' })]);
      expect(parts.map(({ id }) => id)).toEqual(['p', 'other']);
      expect(said).toMatch(new RegExp(`\`${name}\`.* has 5000 characters. It was cut to ${most}`));
    }
  });

  it('leaves out what can’t be used, and nothing else', () => {
    for (const [bad, says] of [
      [null, /a part is an object/],
      [part({ id: '' }), /a part has no `id`/],
      [part({ id: 'x'.repeat(201) }), /a part has no `id`/],
      [part({ id: 'good' }), /two parts have the same `id`, “good”/],
      [part({ title: ' ' }), /the part “p” has no `title`/],
      [part({ about: 7 }), /`about` of the part “p” is no text/],
      [part({ pages: { fileId: 'f', from: 4, to: 3 } }), /the part “p” has `pages` that can't/],
      [part({ steps: [step({ text: '' })] }), /has no `text`/],
      [part({ steps: 'all' }), /a step of the part “p” is an object/],
    ] as const) {
      const { parts, said } = read([part({ id: 'good' }), bad, part({ id: 'last' })]);
      expect(parts.map(({ id }) => id)).toEqual(['good', 'last']);
      expect(said).toMatch(says);
    }
  });

  it('keeps the other steps of a part', () => {
    const steps = [
      step({ id: '1' }),
      step({ id: '1' }),
      step({ id: '2', doneIn: { video: true } as never }),
      step({ id: '3', doneIn: { itemId: '' } }),
      null,
      ...Array.from({ length: 20 }, (_, i) => step({ id: `more ${i}` })),
    ];
    const { parts, said } = read([part({ steps })]);
    expect(parts[0]!.steps).toHaveLength(12);
    expect(parts[0]!.steps.map(({ id }) => id).slice(0, 2)).toEqual(['1', 'more 0']);
    expect(said).toMatch(/two steps of the part “p” have the same `id`/);
  });

  it('has one quiz in a part, and says so of a second', () => {
    const quiz = (id: string) => step({ id, doneIn: { quiz: true } });
    const steps = [quiz('warm-up'), step({ id: 'on' }), quiz('final'), step({ id: 'last' })];
    const { parts, said } = read([part({ steps }), part({ id: 'other', steps: [quiz('one')] })]);
    expect(parts.map((one) => one.steps.map(({ id }) => id))).toEqual([
      ['warm-up', 'on', 'last'],
      ['one'],
    ]);
    expect(said).toMatch(/two steps that are a quiz.* so “final” is left out/);
  });

  it('is up to 500 of them', () => {
    const all = Array.from({ length: WORK_MAX_PARTS + 3 }, (_, i) => part({ id: `${i}` }));
    const { parts, said } = read(all);
    expect(parts).toHaveLength(WORK_MAX_PARTS);
    expect(said).toMatch(/up to 500 parts/);
  });

  it('never keeps the item from being saved', () => {
    vi.spyOn(console, 'error').mockReturnValue();
    const data: ItemData = { text: 'Hello' };
    for (const parts of [
      () => {
        throw new Error('oops');
      },
      () => undefined,
      () => 7,
      () => Promise.resolve([]),
    ]) {
      writeDown.mockClear();
      const content = contentOf(kindWith(parts), data);
      expect(content).toMatchObject({ data: '{"text":"Hello"}' });
      expect(content.parts).toBeUndefined();
      expect(writeDown).toHaveBeenCalledOnce();
    }
    // It gets data of its own, and can't change what is saved.
    const spoil = (given: { text: string }) => {
      given.text = 'spoilt';
      return [part({ title: given.text })];
    };
    expect(contentOf(kindWith(spoil), data)).toMatchObject({
      data: '{"text":"Hello"}',
      parts: [{ title: 'spoilt' }],
    });
  });
});
