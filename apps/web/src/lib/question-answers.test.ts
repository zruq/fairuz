import {
  ASK_LEARNER_TOOL,
  type LearnerQuestion,
  type MessageStep,
  WEEKDAYS,
  type ThreadMessage,
} from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import {
  answersByReply,
  answersToDrafts,
  draftsToAnswers,
  EMPTY_DRAFT,
  inlineQuestion,
  isShownInCard,
  nextUnanswered,
  onlyQuestion,
  pickDay,
  pickOption,
  toggleWeekday,
  typeAnswer,
} from './question-answers.ts';

const one: LearnerQuestion = {
  question: 'How long can you study?',
  kind: 'choice',
  options: ['30 min', '1 hour'],
  multiple: false,
  dateOption: null,
};
const many: LearnerQuestion = { ...one, options: ['Mon', 'Tue', 'Wed'], multiple: true };
const purpose: LearnerQuestion = { ...one, options: ['A course'], dateOption: 'An exam' };
const time: LearnerQuestion = { ...one, kind: 'study_time', options: [] };

function message(overrides: Partial<ThreadMessage>): ThreadMessage {
  return {
    id: 'm1',
    threadId: 't1',
    role: 'user',
    content: '1 hour',
    captureIds: [],
    pictures: {},
    drawingIds: [],
    artifactIds: [],
    steps: [],
    quizRef: null,
    answerRef: null,
    workRef: null,
    reports: [],
    skillId: null,
    citedResourceId: null,
    turnId: null,
    stopReason: null,
    createdAt: '2026-12-21T10:00:00.000Z',
    ...overrides,
  };
}

describe('answers to the tutor’s questions', () => {
  it('takes one answer, picked or typed, unless several can be true', () => {
    const picked = pickOption(EMPTY_DRAFT, '1 hour', one);
    expect(picked).toEqual({ ...EMPTY_DRAFT, picked: ['1 hour'] });
    const typed = typeAnswer(picked, '40 min', one);
    expect(typed).toEqual({ ...EMPTY_DRAFT, typed: '40 min' });
    expect(pickOption(typed, '30 min', one)).toEqual({ ...EMPTY_DRAFT, picked: ['30 min'] });
    // Emptying the field again does not bring anything back or take a pick away.
    expect(typeAnswer(picked, ' ', one).picked).toEqual(['1 hour']);

    const days = pickOption(pickOption(EMPTY_DRAFT, 'Wed', many), 'Mon', many);
    const withText = typeAnswer(days, ' some Sundays ', many);
    expect(draftsToAnswers([many, one], [withText])).toEqual([['Mon', 'Wed', 'some Sundays'], []]);
  });

  it('reopens with what was answered', () => {
    const answers = [['Mon', 'some Sundays'], ['1 hour']];
    const drafts = answersToDrafts([many, one], answers);
    expect(drafts).toEqual([
      { ...EMPTY_DRAFT, picked: ['Mon'], typed: 'some Sundays' },
      { ...EMPTY_DRAFT, picked: ['1 hour'] },
    ]);
    expect(draftsToAnswers([many, one], drafts)).toEqual(answers);
    expect(answersToDrafts([one], null)).toEqual([EMPTY_DRAFT]);
  });

  it('folds an answer into its card, unless it carries something else', () => {
    const reply = message({ id: 'r1', role: 'assistant' });
    const answer = message({
      id: 'a1',
      answerRef: { messageId: 'r1', answers: [['1 hour'], ['Mon']] },
    });
    const answers = answersByReply([reply, answer]);
    expect(answers.get('r1')).toBe(answer);
    expect(isShownInCard(answer, answers)).toBe(true);
    expect(isShownInCard(message({ id: 'x' }), answers)).toBe(false);

    const withCrop = { ...answer, captureIds: ['crop_1'] };
    expect(isShownInCard(withCrop, answersByReply([reply, withCrop]))).toBe(false);
    // A reply that is no longer there cannot show it.
    expect(isShownInCard(answer, answersByReply([answer]))).toBe(false);
    // The answer to a single question is a message like any other.
    const single = message({ id: 'a2', answerRef: { messageId: 'r1', answers: [['1 hour']] } });
    expect(isShownInCard(single, answersByReply([reply, single]))).toBe(false);
  });

  it('asks a single question in the conversation, and the rest on a card', () => {
    const asks = (...questions: LearnerQuestion[]) => [
      { toolName: ASK_LEARNER_TOOL, input: { questions }, isError: false } satisfies MessageStep,
    ];
    expect(inlineQuestion(asks(many))).toEqual(many);
    expect(inlineQuestion(asks(many, one))).toBeNull();
    expect(inlineQuestion([])).toBeNull();
    // Study time has a control of its own, but its answer is a message all the same.
    expect(inlineQuestion(asks(time))).toBeNull();
    expect(onlyQuestion(asks(time))).toEqual(time);
  });

  it('keeps a day with the option it was picked under', () => {
    const exam = pickDay(EMPTY_DRAFT, '2027-01-14', purpose);
    expect(draftsToAnswers([purpose], [exam])).toEqual([['An exam', '2027-01-14']]);
    expect(answersToDrafts([purpose], [['An exam', '2027-01-14']])).toEqual([exam]);
    // The option alone says that there is an exam without a date yet.
    const noDay = pickOption(EMPTY_DRAFT, 'An exam', purpose);
    expect(draftsToAnswers([purpose], [noDay])).toEqual([['An exam']]);
    expect(pickOption(exam, 'A course', purpose).day).toBeNull();
    // Words beside it are about it: what it covers, or a day that is not on a calendar.
    const oral = typeAnswer(exam, 'only the oral', purpose);
    expect(draftsToAnswers([purpose], [oral])).toEqual([
      ['An exam', '2027-01-14', 'only the oral'],
    ]);
    expect(pickDay(oral, '2027-01-15', purpose).typed).toBe('only the oral');
    const [sent] = answersToDrafts([purpose], [['An exam', 'in March']]);
    expect(draftsToAnswers([purpose], [typeAnswer(sent!, 'in April', purpose)])).toEqual([
      ['An exam', 'in April'],
    ]);
    // They take the place of any other answer.
    const course = pickOption(EMPTY_DRAFT, 'A course', purpose);
    expect(typeAnswer(course, 'a thesis', purpose).picked).toEqual([]);
  });

  it('keeps a day and the words sent with it, whichever is changed later', () => {
    const when: LearnerQuestion = { ...one, kind: 'date', options: ['No deadline'] };
    const [sent] = answersToDrafts([when], [['2027-01-14', 'only the oral']]);
    expect(draftsToAnswers([when], [pickDay(sent!, '2027-01-15', when)])).toEqual([
      ['2027-01-15', 'only the oral'],
    ]);
    expect(draftsToAnswers([when], [typeAnswer(sent!, 'only the first part', when)])).toEqual([
      ['2027-01-14', 'only the first part'],
    ]);
    // Words instead of a day, for one that is not on a calendar.
    const day = pickDay(EMPTY_DRAFT, '2027-01-14', when);
    expect(draftsToAnswers([when], [typeAnswer(day, 'in March', when)])).toEqual([['in March']]);
    expect(draftsToAnswers([when], [pickOption(sent!, 'No deadline', when)])).toEqual([
      ['No deadline'],
    ]);
  });

  it('sends the study time with what was typed beside it', () => {
    expect(draftsToAnswers([time], [EMPTY_DRAFT])).toEqual([[]]);
    const hour = typeAnswer({ ...EMPTY_DRAFT, minutes: 60 }, 'less in January', time);
    const noFridays = toggleWeekday(hour, 'fri');
    const answers = [['60', 'sun', 'mon', 'tue', 'wed', 'thu', 'sat', 'less in January']];
    expect(draftsToAnswers([time], [noFridays])).toEqual(answers);
    expect(answersToDrafts([time], answers)).toEqual([noFridays]);
    expect(toggleWeekday(noFridays, 'fri').weekdays).toEqual(WEEKDAYS);
    // Somebody studies on at least one day.
    const mondays = { ...hour, weekdays: ['mon'] as const };
    expect(toggleWeekday(mondays, 'mon').weekdays).toEqual(['mon']);
  });

  it('goes on to the next question that has no answer', () => {
    expect(nextUnanswered([['a'], [], []], 0)).toBe(1);
    expect(nextUnanswered([[], ['a'], ['b']], 2)).toBe(0);
    expect(nextUnanswered([['a'], ['b']], 1)).toBeNull();
  });
});
