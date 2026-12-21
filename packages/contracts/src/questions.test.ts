import { describe, expect, it } from 'vite-plus/test';
import {
  answersToMessage,
  AskLearnerToolInputSchema,
  type LearnerQuestion,
  optionsOf,
  readAnswer,
} from './questions.ts';

const parse = (question: Record<string, unknown>): LearnerQuestion => {
  const { questions } = AskLearnerToolInputSchema.parse({
    questions: [{ question: 'Why?', ...question }],
  });
  return questions[0]!;
};
describe('questions to the learner', () => {
  it('puts the option with a date first, and only once', () => {
    const q = parse({ dateOption: 'An exam', options: ['A course', 'An exam'] });
    expect(q).toMatchObject({ kind: 'choice', dateOption: 'An exam', options: ['A course'] });
    expect(optionsOf(q)).toEqual(['An exam', 'A course']);
    // Several answers cannot each open a calendar: it is an ordinary option then.
    expect(parse({ dateOption: 'An exam', options: ['A course'], multiple: true })).toMatchObject({
      dateOption: null,
      options: ['An exam', 'A course'],
    });
  });

  it('leaves the choices of a study time to the app', () => {
    expect(parse({ kind: 'study_time', options: ['1 hour'], multiple: true })).toMatchObject({
      kind: 'study_time',
      options: [],
      multiple: false,
    });
  });

  it('reads options sent as objects, and a kind that there is not as a choice', () => {
    expect(parse({ kind: 'slider' }).kind).toBe('choice');
    expect(parse({ options: [{ label: 'A' }, { text: 'B' }] }).options).toEqual(['A', 'B']);
  });

  it('takes an answer apart into its values and the learner’s words', () => {
    const purpose = parse({ dateOption: 'An exam', options: ['A course'] });
    expect(readAnswer(purpose, ['An exam', '2027-01-14'])).toMatchObject({
      day: '2027-01-14',
      words: ['An exam'],
    });
    // A date someone typed under another answer is their words, not the exam's day.
    expect(readAnswer(purpose, ['2027-01-14']).day).toBeNull();
    expect(readAnswer(parse({ kind: 'study_time' }), ['45', 'mon', 'sat', 'or 30'])).toEqual({
      day: null,
      minutes: 45,
      weekdays: ['mon', 'sat'],
      words: ['or 30'],
    });
  });

  it('says the answers in the words it is given', () => {
    const questions = [parse({}), { ...parse({}), question: 'How?' }];
    const say = (_q: LearnerQuestion, answer: readonly string[]) => answer.join(' and ');
    expect(answersToMessage(questions, [[], ['a', 'b']], say)).toBe('How?\na and b');
    expect(answersToMessage([questions[0]!], [['a', 'b']], say)).toBe('a and b');
  });
});
