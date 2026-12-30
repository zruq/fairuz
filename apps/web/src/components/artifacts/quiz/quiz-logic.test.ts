import {
  type AssessmentItem,
  AssessmentPayloadSchema,
  type AssessmentRun,
  type Attempt,
  EMPTY_ANSWER,
  isAnswered,
} from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
// Activates English, so the functions that return UI text can be tested.
import '../../../i18n/i18n.ts';
import {
  checkedOutcome,
  helpSummary,
  inkTiming,
  outcomeOf,
  quizKeyAction,
  quizProgress,
  quizRefLabel,
  resultHeadline,
  retryItemIds,
  tallyRun,
} from './quiz-logic.ts';

function item(id: string, overrides: Partial<AssessmentItem> = {}): AssessmentItem {
  return {
    id,
    kind: 'mcq',
    prompt: `Question ${id}`,
    choices: [
      { id: 'a', text: 'A', right: false },
      { id: 'b', text: 'B', right: true },
    ],
    hints: [],
    ...overrides,
  };
}

function attempt(itemId: string, overrides: Partial<Attempt> = {}): Attempt {
  return {
    id: `att_${itemId}`,
    projectId: 'p',
    artifactId: 'art',
    itemId,
    questionId: `qst_${itemId}`,
    runId: 'run',
    confidence: null,
    hintsUsed: 0,
    askedTutor: false,
    saidUnknown: false,
    seconds: null,
    grading: { method: 'choice_match', status: 'done', criteria: [], error: null },
    responseText: 'b',
    isCorrect: true,
    errorType: null,
    score: 1,
    feedback: '',
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('quiz logic', () => {
  it('classifies outcomes, including what is partly right and grading states', () => {
    expect(outcomeOf(undefined)).toBe('unanswered');
    expect(outcomeOf(attempt('q', { responseText: '', isCorrect: false }))).toBe('unanswered');
    expect(outcomeOf(attempt('q', { isCorrect: false, score: 0 }))).toBe('incorrect');
    const tutor = { method: 'tutor' as const, status: 'done' as const, criteria: [], error: null };
    expect(outcomeOf(attempt('q', { grading: tutor, isCorrect: false, score: 0.5 }))).toBe(
      'partial',
    );
    expect(outcomeOf(attempt('q', { grading: tutor, isCorrect: false, score: 0.2 }))).toBe(
      'incorrect',
    );
    // Some of several right choices.
    expect(outcomeOf(attempt('q', { isCorrect: false, score: 0.75 }))).toBe('partial');
    expect(
      outcomeOf(attempt('q', { grading: { ...tutor, status: 'pending' }, isCorrect: null })),
    ).toBe('grading');
  });

  it('counts confident misses and lucky guesses, and words the headline around them', () => {
    const items = [item('q1'), item('q2'), item('q3')];
    const attempts = [
      attempt('q1', { confidence: 'sure', isCorrect: false, score: 0, responseText: 'a' }),
      attempt('q2', { confidence: 'guess' }),
      attempt('q3', { responseText: '', isCorrect: false }),
    ];
    const tally = tallyRun(items, attempts);
    expect(tally).toMatchObject({ correct: 1, missed: 2, confidentMisses: 1, luckyGuesses: 1 });
    expect(resultHeadline(tally)).toMatch(/1 confident miss/);
    expect(retryItemIds(items, attempts)).toEqual(['q1', 'q3']);
  });

  it('reveals a practice check only for checked choice items with an answer', () => {
    expect(checkedOutcome(item('q'), { ...EMPTY_ANSWER, response: 'b', checked: true })).toBe(
      'correct',
    );
    expect(checkedOutcome(item('q'), { ...EMPTY_ANSWER, response: 'a', checked: true })).toBe(
      'incorrect',
    );
    expect(checkedOutcome(item('q'), { ...EMPTY_ANSWER, response: 'a' })).toBeNull();
    expect(
      checkedOutcome(item('q', { kind: 'short_answer', choices: [] }), {
        ...EMPTY_ANSWER,
        response: 'b',
        checked: true,
      }),
    ).toBeNull();
  });

  it('maps letters and digits to choices', () => {
    expect(quizKeyAction('b', 4)).toEqual({ kind: 'choose', index: 1 });
    expect(quizKeyAction('3', 4)).toEqual({ kind: 'choose', index: 2 });
    expect(quizKeyAction('e', 4)).toBeNull();
    expect(quizKeyAction('ArrowRight', 4)).toBeNull();
    expect(quizKeyAction('Enter', 4)).toBeNull();
  });

  it('describes how sure the learner was and the help taken on a question', () => {
    expect(helpSummary(undefined)).toBe('');
    expect(helpSummary({ confidence: null, hintsUsed: 0, askedTutor: false })).toBe('');
    expect(helpSummary({ confidence: null, hintsUsed: 1, askedTutor: false })).toBe('1 hint');
    expect(helpSummary({ confidence: null, hintsUsed: 2, askedTutor: true })).toBe(
      '2 hints · Asked Fairuz',
    );
    expect(helpSummary({ confidence: 'guess', hintsUsed: 0, askedTutor: false })).toBe('Guessing');
    expect(helpSummary({ confidence: 'sure', hintsUsed: 1, askedTutor: true })).toBe(
      'Sure · 1 hint · Asked Fairuz',
    );
  });

  it('draws marks in only right after submitting', () => {
    const now = Date.parse('2026-12-20T10:00:30Z');
    expect(inkTiming('2026-12-20T10:00:00Z', now).draw).toBe(true);
    expect(inkTiming('2026-12-20T09:50:00Z', now).draw).toBe(false);
    expect(inkTiming(null, now).draw).toBe(false);
  });

  it('labels a quiz reference by the question, not a number that changes between runs', () => {
    const items = [item('q1', { prompt: 'Which map is **not** a homomorphism?' })];
    expect(quizRefLabel('Groups', items, 'q1')).toBe('Which map is not a homomorphism?');
    expect(quizRefLabel('Groups', items, undefined)).toBe('Groups');
  });

  it('calls a question by what it asks, not by the picture, table, code or passage it is about', () => {
    const picture = '![A graph](fairuz-drawing:drw_1)';
    const about = [picture, '| a |\n| - |', '```js\n1\n```', '> Call me Ishmael.'].join('\n\n');
    const name = (prompt: string) => quizRefLabel('Quiz', [item('q1', { prompt })], 'q1');
    expect(name(`${about}\n\nWhat is $x$?`)).toBe('What is x?');
    expect(name(`What is in ${picture} here?`)).toBe('What is in here?');
    expect(name(picture)).toBe('A graph');
  });

  it('treats empty and whitespace-only written responses as unanswered', () => {
    expect(isAnswered({ ...EMPTY_ANSWER, response: '' })).toBe(false);
    expect(isAnswered({ ...EMPTY_ANSWER, response: '   \n\t  ' })).toBe(false);
    expect(isAnswered({ ...EMPTY_ANSWER, response: '**answer**' })).toBe(true);
    const picture = '![sketch](fairuz-drawing:drw_1#sk_1)';
    expect(isAnswered({ ...EMPTY_ANSWER, response: picture })).toBe(true);
    // Just opened, there is nothing on the canvas.
    expect(isAnswered({ ...EMPTY_ANSWER, response: '![sketch](fairuz-drawing:#sk_1)' })).toBe(
      false,
    );
  });
});

describe('“I don’t know yet” in a diagnostic quiz', () => {
  it('answers the question without a choice', () => {
    expect(isAnswered(EMPTY_ANSWER)).toBe(false);
    expect(isAnswered({ ...EMPTY_ANSWER, unknown: true })).toBe(true);
  });
});

describe('quizProgress', () => {
  const payload = AssessmentPayloadSchema.parse({
    items: [item('1'), item('2'), item('3', { kind: 'short_answer', choices: [] })],
  });
  const run = (overrides: Partial<AssessmentRun> = {}): AssessmentRun => ({
    id: 'run',
    projectId: 'p',
    artifactId: 'art',
    status: 'in_progress',
    itemIds: null,
    items: payload.items.map((asked) => ({ ...asked, questionId: `qst_${asked.id}` })),
    answers: {},
    elapsedSeconds: 0,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    submittedAt: null,
    ...overrides,
  });

  it('is new until it is taken', () => {
    expect(quizProgress(payload, null)).toEqual({ stage: 'new', total: 3 });
    expect(quizProgress(payload, { run: null, attempts: [] })).toEqual({ stage: 'new', total: 3 });
  });

  it('counts “I don’t know yet” and a sketch as answers, and an empty one not', () => {
    const answers = {
      1: { ...EMPTY_ANSWER, unknown: true },
      2: { ...EMPTY_ANSWER, hintsUsed: 1 },
      3: { ...EMPTY_ANSWER, response: '![sketch](fairuz-drawing:d#sk_1)' },
    };
    expect(quizProgress(payload, { run: run({ answers }), attempts: [] })).toEqual({
      stage: 'started',
      answered: 2,
      total: 3,
    });
  });

  it('gives no score while a written answer is still being graded', () => {
    const submitted = run({ status: 'submitted' });
    const written = (status: 'pending' | 'done') =>
      attempt('3', { grading: { method: 'tutor', status, criteria: [], error: null } });
    const marked = [attempt('1'), attempt('2', { isCorrect: false, score: 0 })];
    expect(
      quizProgress(payload, { run: submitted, attempts: [...marked, written('pending')] }),
    ).toEqual({
      stage: 'grading',
      total: 3,
    });
    expect(
      quizProgress(payload, { run: submitted, attempts: [...marked, written('done')] }),
    ).toEqual({
      stage: 'done',
      correct: 2,
      total: 3,
    });
  });

  it('is about the questions of the sitting, whatever the quiz asks now', () => {
    const retry = run({
      status: 'submitted',
      itemIds: ['2'],
      items: [{ ...item('2'), questionId: 'qst_2' }],
    });
    expect(quizProgress(payload, { run: retry, attempts: [attempt('2')] })).toEqual({
      stage: 'done',
      correct: 1,
      total: 1,
    });
  });
});
