import type { MessageStep } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { lastTries } from './tries.ts';

const [WRONG, DONE] = [true, false];
const step = (toolName: string, input: unknown, isError: boolean): MessageStep => ({
  toolName,
  input,
  isError,
});
const PLAN = 'pi_0a1b2c3d4e5f';

/** A quiz as models send it: the first time without its choices. */
const quiz = (about: string, { title = about, hasChoices = true } = {}) => ({
  title,
  mode: 'diagnostic',
  items: ['q1', 'q2'].map((id) => ({
    id,
    kind: 'mcq',
    prompt: `${id}: what does ${about} say about a map between two groups?`,
    choices: hasChoices
      ? [
          { text: 'It keeps products', right: true, why: 'That is what makes it one.' },
          { text: 'It is onto', right: false, why: 'It need not be.' },
        ]
      : null,
    explanation: `For ${about}, compare the image of a product with the product of the images.`,
    topic: about,
    citation: { resourceId: 'res_0a1b2c3d4e5f', pageNum: 12 },
  })),
});

describe('what the tutor tried several times', () => {
  const KERNELS = quiz('Kernels', { hasChoices: false });
  const other = quiz('Quotient groups');
  const note = {
    notePageId: 'np_0a1b2c3d4e5f',
    markdown: '## Kernels\nThe kernel is all that a map sends to the identity.',
  };
  const code = 'from sympy import *\nn = symbols("n")\nprint(summation(n, (n, 1, 100)))';

  it.each<[string, string, unknown, unknown]>([
    ['a quiz that has its choices now', 'save_quiz', KERNELS, quiz('Kernels')],
    ['under another name', 'save_quiz', KERNELS, quiz('Kernels', { title: 'What stayed' })],
    ['through another app', 'mcp__fairuz__save_quiz', KERNELS, quiz('Kernels')],
    [
      'the same page',
      'read_pdf_page',
      { resourceId: 'r', pageNum: 5 },
      { resourceId: 'r', pageNum: 5 },
    ],
    ['a call with nothing in it', 'get_weak_spots', {}, {}],
    ['a note under its right id', 'append_to_note', { ...note, notePageId: 'np_1' }, note],
    [
      'a program with one line changed',
      'run_python_sandbox',
      { code },
      { code: `${code}\nprint(n)` },
    ],
    [
      'a question with fewer answers',
      'ask_learner',
      { questions: [{ question: 'What is this for?', options: ['An exam', 'A course', 'Fun'] }] },
      { questions: [{ question: 'What is this for?', options: ['An exam', 'A course'] }] },
    ],
  ])('is one step once it is there: %s', (_, toolName, first, second) => {
    const failed = step(toolName, first, WRONG);
    const done = step('save_quiz', second, DONE);
    const later = { ...done, toolName: toolName.replace(/^mcp__fairuz__/, '') };
    const between = step('get_project_context', {}, DONE);
    expect(lastTries([failed, between, later])).toEqual([between, later]);
  });

  it.each<[string, string, unknown, unknown]>([
    ['another quiz', 'save_quiz', KERNELS, other],
    [
      'another quiz of the same name',
      'save_quiz',
      { ...KERNELS, title: 'Quiz' },
      { ...other, title: 'Quiz' },
    ],
    [
      'another page',
      'read_pdf_page',
      { resourceId: 'r', pageNum: 5 },
      { resourceId: 'r', pageNum: 6 },
    ],
    [
      'the same page of another file',
      'read_pdf_page',
      { resourceId: 'r', pageNum: 5 },
      { resourceId: 's', pageNum: 5 },
    ],
    [
      'more in the same note',
      'append_to_note',
      note,
      { ...note, markdown: 'Cosets have one size.' },
    ],
    [
      'another change to the same plan',
      'study_plan_change',
      { itemId: PLAN, minutesPerDay: 20 },
      { itemId: PLAN, weekdays: ['mon'] },
    ],
    [
      'another part on the same day',
      'study_plan_change',
      { itemId: PLAN, move: [{ partId: 'part_0a1b2c3d', day: '2027-01-05' }] },
      { itemId: PLAN, move: [{ partId: 'part_4e5f6a7b', day: '2027-01-05' }] },
    ],
    [
      'another mistake',
      'update_mistake',
      { mistakeId: 'mst_1', resolved: true },
      { mistakeId: 'mst_2', resolved: true },
    ],
  ])('is said to have failed when what came after is %s', (_, toolName, first, second) => {
    const steps = [step(toolName, first, WRONG), step(toolName, second, DONE)];
    expect(lastTries(steps)).toEqual(steps);
  });

  it('is said once to have failed when it never worked, and goes by no other tool', () => {
    const tries = [1, 2, 3].map(() => step('save_quiz', KERNELS, WRONG));
    expect(lastTries(tries)).toEqual([tries[0]]);
    const steps = [tries[0]!, step('log_mistake', KERNELS, DONE)];
    expect(lastTries(steps)).toEqual(steps);
    // It was there, and then came to nothing.
    const late = [step('save_quiz', quiz('Kernels'), DONE), tries[0]!];
    expect(lastTries(late)).toEqual(late);
  });

  it('counts a calculation that was stopped as one that failed', () => {
    const input = { claim: 'The sum is 5050', code };
    const output = { claim: 'x', code, stdout: '', stderr: '', passed: false, durationMs: 1 };
    const stopped = {
      ...step('run_python_sandbox', input, DONE),
      output: { ...output, timedOut: true },
    };
    const wrong = { ...step('run_python_sandbox', input, DONE), output };
    const done = step('run_python_sandbox', input, DONE);
    expect(lastTries([stopped, done])).toEqual([done]);
    // One that came to something else than it said has not failed.
    expect(lastTries([wrong, done])).toEqual([wrong, done]);
  });
});
