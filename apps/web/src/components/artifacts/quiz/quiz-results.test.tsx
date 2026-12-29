// @vitest-environment jsdom
import {
  AssessmentItemSchema,
  AssessmentRunSchema,
  type Attempt,
  AttemptSchema,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../../i18n/i18n.ts';
import { QuizResults } from './quiz-results.tsx';

let close = () => {};
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

const AT = '2026-12-24T10:00:00.000Z';

/** The card of one question that was handed in. */
function card(item: object, attempt: Partial<Attempt>): HTMLElement {
  const asked = AssessmentItemSchema.parse({ id: 'q', prompt: 'Why?', ...item });
  const quiz = { projectId: 'p', artifactId: 'a' };
  const run = AssessmentRunSchema.parse({
    ...quiz,
    id: 'r',
    status: 'submitted',
    itemIds: null,
    items: [{ ...asked, questionId: 'qst' }],
    answers: {},
    elapsedSeconds: 0,
    createdAt: AT,
    updatedAt: AT,
    submittedAt: AT,
  });
  const answer = { id: 't', itemId: 'q', questionId: 'qst', runId: 'r', createdAt: AT };
  const nothing = () => {};
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <QuizResults
            title="Quiz"
            items={[asked]}
            run={run}
            attempts={[AttemptSchema.parse({ responseText: '', ...quiz, ...answer, ...attempt })]}
            history={[]}
            totalQuestions={1}
            busy={false}
            next={null}
            isAwaited={false}
            isJustIn
            isStart={false}
            onDiscuss={nothing}
            onRetry={nothing}
            onRetake={nothing}
            onRegrade={nothing}
          />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  );
  return host.querySelector('ol > li')!;
}

const choices = [
  { id: 'a', text: 'Yes', right: true },
  { id: 'b', text: 'No' },
];

it('takes the keyboard to the result of a quiz that was just handed in', () => {
  card({ kind: 'mcq', choices }, { responseText: 'a', isCorrect: true });
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Quiz results');
});

it('says that a written answer is right when nobody had to grade it', () => {
  const shown = card(
    { kind: 'short_answer', expectedAnswer: 'Paris' },
    {
      responseText: 'Paris',
      isCorrect: true,
      score: 1,
      grading: { method: 'choice_match', status: 'done', criteria: [], error: null },
    },
  );
  expect(shown.textContent).toContain('Correct');
});

it('calls no choice wrong when the quiz does not say which is right', () => {
  const unsaid = choices.map((choice) => ({ ...choice, right: false }));
  const shown = card({ kind: 'mcq', choices: unsaid }, { responseText: 'b' });
  expect(shown.textContent).toContain('Not graded');
  expect(shown.textContent).not.toContain('incorrect');
  close();
  // Marked once, by a key that named none of them.
  const wrong = card({ kind: 'mcq', choices: unsaid }, { responseText: 'b', isCorrect: false });
  expect(wrong.querySelector('.sr-only:is(p)')?.textContent).toBe('Incorrect.');
});

it('says each verdict on a choice once', () => {
  const quiz = { kind: 'mcq', choices };
  const wrong = card(quiz, { responseText: 'b', isCorrect: false, score: 0 });
  expect(wrong.textContent.match(/correct answer/g)).toHaveLength(1);
  expect(wrong.querySelector('.sr-only:is(p)')?.textContent).toBe('Incorrect. The answer is A.');
  close();
  const blank = card(quiz, { isCorrect: false, score: 0 });
  expect(blank.textContent).toContain('No answer.');
  close();
  const unknown = card(quiz, { isCorrect: false, score: 0, saidUnknown: true });
  expect(unknown.textContent).toContain('You didn’t know this yet.');
  expect(unknown.textContent).not.toContain('No answer.');
});

it('says of several right choices how many were found, so that some of them are not nothing', () => {
  const primes = ['Two', 'Three', 'Four', 'Five', 'Seven'].map((text, i) => ({
    id: 'abcde'[i],
    text,
    right: text !== 'Four',
    why: `Of ${text}.`,
  }));
  const quiz = { kind: 'mcq', choices: primes, explanation: 'Count what divides them.' };
  const rows = (shown: Element) =>
    [...shown.querySelectorAll('ul > li')].map((li) => li.textContent);

  const some = card(quiz, { responseText: 'a\nb\nd', isCorrect: false, score: 0.75 });
  expect(some.getAttribute('aria-label')).toBe('Question 1: Partially correct');
  expect(some.textContent).toContain('Partially correct. You found 3 of the 4 right answers.');
  expect(some.textContent).not.toContain('You picked');
  expect(some.textContent).toContain('Count what divides them.');
  expect(rows(some).map((row) => /Of \w+\./.exec(row)?.[0])).toEqual([
    'Of Two.',
    'Of Three.',
    undefined,
    'Of Five.',
    'Of Seven.',
  ]);
  expect(rows(some).filter((row) => row.includes('Missed'))).toEqual([rows(some)[4]]);
  close();

  const wrong = card(quiz, { responseText: 'c', isCorrect: false, score: 0 });
  expect(wrong.textContent).toContain(
    'Incorrect. You found 0 of the 4 right answers. You picked 1 wrong one.',
  );
  close();

  const all = card(quiz, { responseText: 'a\nb\nd\ne', isCorrect: true, score: 1 });
  expect(all.textContent).not.toContain('You found');
  close();
  // Nobody missed a choice who did not answer.
  const blank = card(quiz, { isCorrect: false, score: 0 });
  expect(blank.textContent).toContain('No answer.');
  expect(blank.textContent).not.toContain('Missed');
});

it('opens and closes the explanation of a right answer with the same button', () => {
  const right = { responseText: 'a', isCorrect: true, score: 1 };
  const quiz = { kind: 'mcq', choices, explanation: 'Because of it.' };
  const shown = card(quiz, right);
  const why = [...shown.querySelectorAll('button')].find((b) => b.textContent === 'Why')!;
  expect([why.ariaExpanded, shown.textContent.includes('Because of it.')]).toEqual([
    'false',
    false,
  ]);
  act(() => why.click());
  expect([why.ariaExpanded, shown.textContent.includes('Because of it.')]).toEqual(['true', true]);
  act(() => why.click());
  expect(shown.textContent).not.toContain('Because of it.');
});

it('has the choices on the side of their question, also in another language', () => {
  const choices = [
    { id: 'a', text: 'Increased venous return', right: true },
    { id: 'b', text: 'Increased afterload' },
  ];
  const sideOf = (prompt: string) => {
    const shown = card({ kind: 'mcq', prompt, choices }, { isCorrect: true });
    const side = shown.querySelector('ul')!.dir;
    close();
    return side;
  };
  expect(sideOf('ما الذي يزيده؟')).toBe('rtl');
  // Nothing but a formula: then it is that of the choices.
  expect(sideOf('$x^2 = 4$')).toBe('ltr');
});
