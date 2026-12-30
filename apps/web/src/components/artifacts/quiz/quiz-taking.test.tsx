// @vitest-environment jsdom
import {
  type AssessmentItem,
  AssessmentItemSchema,
  type AssessmentPayload,
  AssessmentPayloadSchema,
  type AssessmentRun,
  EMPTY_ANSWER,
  type RunAnswer,
  RunAnswerSchema,
  WrittenCheckSchema,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../../i18n/i18n.ts';
import { QuizQuestion } from './quiz-question.tsx';
import { QuizTaking, type QuizTakingProps } from './quiz-taking.tsx';

const question = (id: string) =>
  AssessmentItemSchema.parse({
    id,
    kind: 'mcq',
    prompt: `Question ${id}`,
    choices: [
      { id: 'a', text: 'Yes', right: true },
      { id: 'b', text: 'No' },
    ],
    hints: ['Think.'],
  });

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
});
afterEach(() => {
  close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function render(node: ReactNode) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  // A question asks which plugins are on, for a way to draw the answer.
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>{node}</I18nProvider>
      </QueryClientProvider>,
    ),
  );
  const press = (text: string, inside: ParentNode = host) =>
    act(() =>
      [...inside.querySelectorAll<HTMLElement>('button, [role=radio], [role=checkbox]')]
        .find((el) => (el.getAttribute('aria-label') ?? el.textContent)?.includes(text))!
        .click(),
    );
  return { host, press };
}

const asked = (ids: string[], wording = 'v1') =>
  ids.map((id) => ({ ...question(id), questionId: `${id}-${wording}` }));
const RUN: AssessmentRun = {
  id: 'run',
  projectId: 'p',
  artifactId: 'art',
  status: 'in_progress',
  itemIds: null,
  items: asked(['q1', 'q2']),
  answers: {},
  elapsedSeconds: 0,
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z',
  submittedAt: null,
};

/** A quiz being taken, and what reached the server. */
function taking(run: AssessmentRun | null, props: Partial<QuizTakingProps> = {}) {
  const sent: Array<Record<string, RunAnswer>> = [];
  const items = run?.items ?? [question('q1'), question('q2')];
  const shown = render(
    <QuizTaking
      artifactId="art"
      title="Quiz"
      payload={AssessmentPayloadSchema.parse({ items })}
      items={items}
      run={run}
      totalQuestions={2}
      startRun={() => Promise.resolve(RUN)}
      saveAnswers={({ answers }) => {
        sent.push(answers);
        return Promise.resolve();
      }}
      submitRun={({ answers }) => {
        sent.push(answers);
        return Promise.resolve();
      }}
      submitting={false}
      submitError={null}
      {...props}
    />,
  );
  const [first, second] = shown.host.querySelectorAll<HTMLElement>('ol > li');
  const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
  return { ...shown, first: first!, second: second!, sent, wait };
}

it('gives the time before a change to the question that changed, and no long breaks', async () => {
  const { press, first, second, sent, wait } = taking(RUN);
  await wait(20);
  press('Yes', first);
  await wait(5);
  press('Sure', first);
  await wait(3600);
  press('No', second);
  await wait(10);
  press('Submit answers');
  await wait(1);
  expect(sent.at(-1)).toMatchObject({
    q1: { response: 'a', confidence: 'sure', seconds: 25, questionId: 'q1-v1' },
    q2: { response: 'b', seconds: 300, questionId: 'q2-v1' },
  });
});

it('starts a question that took the place of another without its hints', () => {
  const hinted = { ...EMPTY_ANSWER, questionId: 'q1-v0', hintsUsed: 1 };
  const { first, second } = taking({
    ...RUN,
    answers: { q1: hinted, q2: { ...hinted, questionId: 'q2-v1' } },
  });
  expect(first.textContent).not.toContain('Think.');
  expect(second.textContent).toContain('Think.');
});

it('keeps an answer with the question it was given to when only “Sure” is added', async () => {
  // The quiz changed: this is an answer to the wording before.
  const old = { ...EMPTY_ANSWER, questionId: 'q1-v0', response: 'a' };
  const { press, first, sent, wait } = taking({ ...RUN, answers: { q1: old } });
  press('Sure', first);
  await wait(1);
  expect(sent.at(-1)?.q1).toMatchObject({ confidence: 'sure', questionId: 'q1-v0' });
  press('No', first);
  await wait(1);
  expect(sent.at(-1)?.q1).toMatchObject({ response: 'b', questionId: 'q1-v1' });
});

it('says which wording was answered, also before the first answer has started a run', async () => {
  const { press, first, sent, wait } = taking(null);
  press('Yes', first);
  await wait(2);
  expect(sent.at(-1)).toMatchObject({ q1: { response: 'a', questionId: 'q1-v1' } });
});

it('saves how sure they are before a written answer is checked', async () => {
  const essay = AssessmentItemSchema.parse({ id: 'q1', kind: 'free_response', prompt: 'Why?' });
  const order: string[] = [];
  const { press, first, wait } = taking(
    {
      ...RUN,
      items: [{ ...essay, questionId: 'q1-v1' }],
      answers: { q1: { ...EMPTY_ANSWER, response: 'Because.' } },
    },
    {
      saveAnswers: ({ answers }) => Promise.resolve(order.push(`saved ${answers.q1?.confidence}`)),
      checkWritten: ({ questionId }) => Promise.resolve(order.push(`checked ${questionId}`)),
    },
  );
  press('Sure', first);
  press('Grade answer', first);
  await wait(0.1);
  expect(order).toEqual(['saved sure', 'checked q1-v1']);
});

it('takes neither hints nor “How sure?” once the solution is shown', () => {
  const shown = (answer: Partial<RunAnswer>) => {
    const { host } = render(
      <QuizQuestion
        item={question('q1')}
        number={1}
        answer={RunAnswerSchema.parse({ ...EMPTY_ANSWER, response: 'b', ...answer })}
        onChange={() => {}}
        helps
      />,
    );
    const buttons = [...host.querySelectorAll('button')].map((button) => ({
      text: button.textContent,
      disabled: button.disabled,
    }));
    close();
    return (text: string) => buttons.find((button) => button.text === text);
  };
  const open = shown({ confidence: 'sure' });
  expect([open('Sure')?.disabled, open('Hint')?.disabled]).toEqual([false, false]);
  const checked = shown({ checked: true, confidence: 'sure' });
  expect([checked('Sure')?.disabled, checked('Hint')]).toEqual([true, undefined]);
  // Never said: too late to ask.
  expect(shown({ checked: true })('Sure')).toBeUndefined();
});

it('shows the page a question is from only once that gives nothing away', () => {
  const cited = { ...question('q1'), citation: { pageNum: 12 } };
  const showsPage = (helps: boolean, answer: Partial<RunAnswer> = {}) => {
    const { host } = render(
      <QuizQuestion
        item={cited}
        number={1}
        answer={RunAnswerSchema.parse({ ...EMPTY_ANSWER, ...answer })}
        onChange={() => {}}
        helps={helps}
      />,
    );
    const isShown = host.textContent.includes('p. 12');
    close();
    return isShown;
  };
  expect(showsPage(false)).toBe(false);
  expect(showsPage(false, { response: 'a' })).toBe(false);
  // Practice is with help.
  expect(showsPage(true)).toBe(true);
});

it('reads out how a checked choice went', () => {
  const { host } = taking({
    ...RUN,
    answers: { q1: { ...EMPTY_ANSWER, questionId: 'q1-v1', response: 'b', checked: true } },
  });
  expect(host.querySelector('[role=status]')?.textContent).toContain('Incorrect. The answer is A.');
});

it('draws the formulas in the title and the instructions', () => {
  const items = [question('q1')];
  const { host } = taking(null, {
    title: 'Maps on $V$',
    payload: AssessmentPayloadSchema.parse({ items, instructions: 'Here $W$ is a subspace.' }),
  });
  const header = host.querySelector('header')!;
  expect(header.querySelectorAll('h1 .katex')).toHaveLength(1);
  expect(header.querySelectorAll('.katex')).toHaveLength(2);
});

it('shows one more hint under the row each time, and keeps the button where it was', () => {
  const item = { ...question('q1'), hints: ['Think.', 'Think twice.'] };
  const row = (hintsUsed: number) => {
    const { host } = render(
      <QuizQuestion
        item={item}
        number={1}
        answer={RunAnswerSchema.parse({ ...EMPTY_ANSWER, hintsUsed })}
        onChange={() => {}}
        helps
      />,
    );
    const button = [...host.querySelectorAll('button')].find((b) => /hint/i.test(b.textContent))!;
    const hints = [...host.querySelectorAll('[aria-live] li')].map((li) => li.textContent.trim());
    const shown = [button.textContent, button.getAttribute('aria-disabled') === 'true', hints];
    close();
    return shown;
  };
  expect(row(0)).toEqual(['Hint', false, []]);
  expect(row(1)).toEqual(['Next hint', false, ['Think.']]);
  expect(row(2)).toEqual(['Next hint', true, ['Think.', 'Think twice.']]);
});

/** One question whose answer can be changed from outside, as the server does. */
function live(item: AssessmentItem, start: Partial<RunAnswer>) {
  let change: (patch: Partial<RunAnswer>) => void = () => {};
  function Question() {
    const [answer, setAnswer] = useState(RunAnswerSchema.parse({ ...EMPTY_ANSWER, ...start }));
    change = (patch) => act(() => setAnswer((prev) => ({ ...prev, ...patch })));
    return (
      <ol>
        <QuizQuestion
          item={item}
          number={1}
          answer={answer}
          onChange={(patch) => setAnswer((prev) => ({ ...prev, ...patch }))}
          onCheckWritten={() => {}}
          helps
          offersUnknown
        />
        <button type="button">Elsewhere</button>
      </ol>
    );
  }
  const { host } = render(<Question />);
  const pressed = (text: string) => {
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
    button.focus();
    act(() => button.click());
  };
  return { host, change: (patch: Partial<RunAnswer>) => change(patch), pressed };
}
const essay = AssessmentItemSchema.parse({ id: 'q1', kind: 'free_response', prompt: 'Why?' });
const check = (status: 'pending' | 'failed') => ({
  writtenCheck: WrittenCheckSchema.parse({ status }),
});

it('goes on with the keyboard at what a press led to, when its button is gone', () => {
  const choice = live(question('q1'), { response: 'b' });
  choice.pressed('Check answer');
  expect(document.activeElement?.textContent).toContain('Incorrect. The answer is A.');
  close();

  const written = live(essay, { response: 'Because.' });
  written.pressed('Grade answer');
  written.change(check('pending'));
  const note = document.activeElement;
  expect(note?.textContent).toContain('Grading this answer');
  written.change(check('failed'));
  expect(document.activeElement).toBe(note);
  written.pressed('Grade again');
  written.change(check('pending'));
  expect(document.activeElement).toBe(note);
  close();

  // Somewhere else by the time the tutor starts: they stay there.
  const left = live(essay, { response: 'Because.' });
  left.pressed('Grade answer');
  left.pressed('Elsewhere');
  left.change(check('pending'));
  expect(document.activeElement?.textContent).toBe('Elsewhere');
});

it('offers “I don’t know yet” again once an answer is taken back', () => {
  const { host, change } = live(essay, { response: 'Because.', confidence: 'sure' });
  expect(host.textContent).toContain('How sure?');
  change({ response: '' });
  expect(host.textContent).not.toContain('How sure?');
  expect(host.textContent).toContain('I don’t know yet');
});

it('forgets how sure they were with an answer that is taken back', async () => {
  const response = '![image](fairuz-drawing:d)';
  const sketched = { ...EMPTY_ANSWER, questionId: 'q1-v1', response, confidence: 'sure' };
  const { host, press, sent, wait } = taking(
    {
      ...RUN,
      items: [{ ...essay, questionId: 'q1-v1' }],
      answers: { q1: RunAnswerSchema.parse(sketched) },
    },
    { payload: AssessmentPayloadSchema.parse({ mode: 'diagnostic', items: [essay] }) },
  );
  // The editor is loaded once it is needed.
  const remove = () => host.querySelector<HTMLElement>('.answer-picture [aria-label="Remove"]');
  while (!remove()) await wait(0.01);
  act(() => remove()!.click());
  await wait(1);
  expect(sent.at(-1)?.q1).toMatchObject({ response: '', confidence: null });
  press('I don’t know yet');
  await wait(1);
  expect(sent.at(-1)?.q1).toMatchObject({ unknown: true, confidence: null });
});

it('takes a choice back when it is picked again, by mouse or keyboard', async () => {
  const { first, press, sent, wait } = taking(RUN);
  const picked = () => first.querySelector('[aria-checked=true]')?.textContent ?? null;
  const key = (name: string) =>
    act(() => {
      const row = first.querySelector('[role=radio][tabindex="0"]')!;
      row.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
    });
  press('No', first);
  press('Sure', first);
  expect(picked()).toContain('No');
  press('No', first);
  expect(picked()).toBeNull();
  await wait(1);
  expect(sent.at(-1)?.q1).toMatchObject({ response: '', confidence: null });
  for (const name of [' ', 'Enter', 'a']) {
    key(name);
    expect(picked()).toContain('Yes');
    key(name);
    expect(picked()).toBeNull();
  }
});

describe('a question of which several choices are right', () => {
  const several = {
    ...question('q1'),
    choices: ['Two', 'Three', 'Four', 'Five'].map((text, i) => {
      const [id, right] = ['abcd'[i]!, i !== 2];
      return { id, text, right, why: `${text}, so ${right ? 'prime' : 'even'}.` };
    }),
    questionId: 'q1-v1',
  };
  const boxes = (card: Element) => [...card.querySelectorAll<HTMLElement>('[role=checkbox]')];
  const picked = (card: Element) =>
    boxes(card).flatMap((box) => (box.ariaChecked === 'true' ? [box.textContent] : []));
  const sit = (mode: AssessmentPayload['mode']) =>
    taking(
      { ...RUN, items: [several, RUN.items[1]!] },
      { payload: AssessmentPayloadSchema.parse({ mode, items: [several] }) },
    );

  it('has check boxes, and says to choose all that apply but not how many', async () => {
    const { first, second, press, sent, wait } = sit('diagnostic');
    expect(first.textContent).toContain('Choose all that apply.');
    expect(first.textContent).not.toMatch(/3|three (right|of)/);
    expect([boxes(first).length, first.querySelectorAll('[role=radio]').length]).toEqual([5, 0]);
    // One that has one right choice stays as it was.
    expect(second.textContent).not.toContain('Choose all that apply.');
    expect(boxes(second)).toEqual([]);

    act(() => boxes(first)[3]!.click());
    act(() => boxes(first)[0]!.click());
    await wait(1);
    expect(sent.at(-1)?.q1).toMatchObject({ response: 'a\nd' });
    press('I don’t know yet', first);
    expect(picked(first)).toEqual([expect.stringContaining('I don’t know yet')]);
    await wait(1);
    expect(sent.at(-1)?.q1).toMatchObject({ response: '', unknown: true });
    act(() => boxes(first)[1]!.click());
    expect(picked(first)).toEqual([expect.stringContaining('Three')]);
    act(() => boxes(first)[1]!.click());
    await wait(1);
    expect(sent.at(-1)?.q1).toMatchObject({ response: '', unknown: false });
  });

  it('can be answered with the keyboard alone', () => {
    const { first } = sit('diagnostic');
    const key = (name: string) =>
      act(() => {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true });
        document.activeElement!.dispatchEvent(event);
      });
    // Each is a stop of its own.
    expect(boxes(first).map((box) => box.tabIndex)).toEqual([0, 0, 0, 0, 0]);
    boxes(first)[0]!.focus();
    key('ArrowDown');
    expect([document.activeElement, picked(first)]).toEqual([boxes(first)[1], []]);
    key(' ');
    key('d');
    expect(document.activeElement).toBe(boxes(first)[3]);
    expect(picked(first)).toHaveLength(2);
    key('b');
    expect(picked(first)).toEqual([expect.stringContaining('Five')]);
  });

  it('says how many were found once it is checked, with the reason at each', () => {
    const { first, press } = sit('practice');
    for (const at of [0, 1, 2]) act(() => boxes(first)[at]!.click());
    press('Check answer', first);
    expect(first.querySelector('[role=status]')?.textContent).toBe(
      'Incorrect. You found 2 of the 3 right answers. You picked 1 wrong one.',
    );
    const [two, , four, five] = boxes(first).map((box) => box.textContent);
    expect(two).toContain('Two, so prime.');
    expect(four).toContain('Four, so even.');
    expect(five).toContain('Missed');
    expect(two).not.toContain('Missed');
    act(() => boxes(first)[3]!.click());
    expect(picked(first)).toHaveLength(3);
  });
});

it('takes “I don’t know yet” back when it is picked again', async () => {
  const { first, press, sent, wait } = taking(RUN, {
    payload: AssessmentPayloadSchema.parse({ mode: 'diagnostic', items: RUN.items }),
  });
  press('I don’t know yet', first);
  press('I don’t know yet', first);
  await wait(1);
  expect(sent.at(-1)?.q1).toMatchObject({ response: '', unknown: false });
});

it('helps only in practice, and takes a question to a chat in all', () => {
  const offered = (mode: 'practice' | 'diagnostic' | 'timed') => {
    // One from before still has its hints.
    const payload = AssessmentPayloadSchema.parse({ mode, items: RUN.items });
    const { host, press } = taking(RUN, { payload, onToChat: () => {} });
    if (mode === 'timed') press('Start quiz');
    const buttons = [...host.querySelectorAll('ol > li:first-child :is(button, [role=radio])')];
    close();
    const names = buttons.map((one) => one.getAttribute('aria-label') ?? one.textContent);
    const looked = ['Hint', 'Add to chat', 'I don’t know yet'];
    return looked.filter((name) => names.some((one) => one?.includes(name)));
  };
  expect(offered('practice')).toEqual(['Hint', 'Add to chat']);
  expect(offered('diagnostic')).toEqual(['Add to chat', 'I don’t know yet']);
  expect(offered('timed')).toEqual(['Add to chat']);
});

it('asks about the question it stands at, in a sitting that starts with that if need be', async () => {
  const about: unknown[] = [];
  const { press, second, wait } = taking(null, {
    payload: AssessmentPayloadSchema.parse({ mode: 'diagnostic', items: RUN.items }),
    onToChat: (question) => about.push(question),
  });
  press('Add to chat', second);
  await wait(1);
  expect(about).toEqual([{ runId: 'run', itemId: 'q2' }]);
});

it('keeps a choice that was checked when it is picked again', () => {
  const { first, press } = taking(RUN);
  press('Yes', first);
  press('Check answer', first);
  press('Yes', first);
  expect(first.querySelector('[aria-checked=true]')?.textContent).toContain('Yes');
});

it('takes the keyboard to the questions when a timed quiz starts or goes on', () => {
  const items = [question('q1'), question('q2')];
  const payload = AssessmentPayloadSchema.parse({ mode: 'timed', timeLimitSeconds: 60, items });
  const pressed = (host: HTMLElement, text: string) => {
    const button = [...host.querySelectorAll('button')].findLast((b) => b.textContent === text)!;
    button.focus();
    act(() => button.click());
    return document.activeElement?.getAttribute('aria-label');
  };
  const { host } = taking(null, { payload });
  expect(host.textContent).toContain('Marks and help from Fairuz come once you submit.');
  expect(host.textContent).not.toMatch(/hint/i);
  expect(pressed(host, 'Start quiz')).toBe('Question 1');
  close();
  const answers = { q1: { ...EMPTY_ANSWER, questionId: 'q1-v1', response: 'a' } };
  expect(pressed(taking({ ...RUN, answers }, { payload }).host, 'Resume')).toBe('Question 2');
});

it('closes a timed quiz while it is paused, with the time that is left on it', async () => {
  const items = [question('q1'), question('q2')];
  const payload = AssessmentPayloadSchema.parse({ mode: 'timed', timeLimitSeconds: 60, items });
  const answers = { q1: { ...EMPTY_ANSWER, questionId: 'q1-v1', response: 'a' } };
  const saved: number[] = [];
  const { host, press, wait } = taking(
    { ...RUN, answers, elapsedSeconds: 10 },
    {
      payload,
      saveAnswers: ({ elapsedSeconds }) => {
        saved.push(elapsedSeconds);
        return Promise.resolve();
      },
    },
  );
  const button = (name: string) =>
    [...host.querySelectorAll('button')].filter((b) => b.textContent === name);
  const numbers = () => [...host.querySelectorAll<HTMLButtonElement>('nav button')];
  expect(host.textContent).toContain('0:50');
  expect(host.textContent).not.toContain('Question q1');
  expect(button('Resume')).toHaveLength(1);
  // They say what has an answer, but there is nothing to go to.
  expect(numbers().map((b) => [b.dataset.tone, b.disabled])).toEqual([
    ['full', true],
    ['open', true],
  ]);

  press('Resume');
  await wait(5);
  expect(numbers().every((b) => !b.disabled)).toBe(true);
  const [pause] = button('Pause');
  pause!.focus();
  act(() => pause!.click());
  await wait(20);
  expect(host.textContent).toContain('0:45');
  expect(host.textContent).not.toContain('Question q1');
  expect(saved).toEqual([15]);
  // Pressed again, it goes on, and the keyboard is where the next answer goes.
  expect(document.activeElement?.textContent).toBe('Resume');
  press('Resume');
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Question 2');
});

it('starts the clock of a timed quiz only when they say so, also when it is taken again', async () => {
  const items = [question('q1'), question('q2')];
  const payload = AssessmentPayloadSchema.parse({ mode: 'timed', timeLimitSeconds: 60, items });
  // As from Retake: the sitting is there, and nothing was done in it.
  const { host, wait } = taking(RUN, { payload, isJustStarted: true });
  const start = document.activeElement as HTMLElement;
  expect(start.textContent).toBe('Start quiz');
  await wait(20);
  expect(host.textContent).toContain('1:00 for 2 questions');
  expect(host.textContent).not.toMatch(/Paused|Resume|Question q1/);
  act(() => start.click());
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Question 1');
  await wait(5);
  expect(host.textContent).toContain('0:55');
});

it('keeps to its own questions when another quiz with the same ids is open beside it', () => {
  const items = [question('q1'), question('q2')];
  const payload = AssessmentPayloadSchema.parse({ mode: 'timed', timeLimitSeconds: 60, items });
  const { host: beside } = taking(RUN);
  const closeBeside = close;
  const { host } = taking(null, { payload });
  const start = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Start quiz')!;
  start.focus();
  act(() => start.click());
  expect(host.contains(document.activeElement)).toBe(true);
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Question 1');

  // The bar and the numbers of blank questions scroll to them.
  const scrolled: Element[] = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this);
  };
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  act(() => host.querySelectorAll<HTMLElement>('nav button')[1]!.click());
  expect(scrolled.map((card) => host.contains(card) && !beside.contains(card))).toEqual([true]);
  closeBeside();
});

it('takes the keyboard to the questions of a sitting that the results started', () => {
  taking(RUN, { isJustStarted: true });
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Question 1');
  close();
  taking(RUN);
  expect(document.activeElement).toBe(document.body);
});
