import { describe, expect, it } from 'vite-plus/test';
import {
  isRecalled,
  LogMistakeToolInputSchema,
  mistakeMarkdown,
  MistakePayloadSchema,
  MistakePointSchema,
  UpdateMistakeToolInputSchema,
  withSaid,
} from './mistake.ts';

const recalled = (answer: string, said: string, also: string[] = []) =>
  isRecalled({ answer, also }, said);

describe('what was remembered', () => {
  it('is right however it is typed', () => {
    expect(recalled('Six years', ' six  years. ')).toBe(true);
    expect(recalled('Six years', '6 years', ['6 years'])).toBe(true);
    expect(recalled("l'eau", 'l’eau')).toBe(true);
    // Vowel marks are mostly left out.
    expect(recalled('كُتُب', 'كتب')).toBe(true);
    expect(recalled('كتب', 'كُتُبٌ')).toBe(true);
  });

  it('is wrong where the letters differ, accents included', () => {
    expect(recalled('كُتُب', 'كتابات')).toBe(false);
    expect(recalled('pêche', 'péché')).toBe(false);
    expect(recalled('−1', '1')).toBe(false);
    expect(recalled('-1', '1')).toBe(false);
    expect(recalled('−1', '-1')).toBe(true);
    expect(recalled('C#', 'C')).toBe(false);
    expect(recalled('Six years', '  ')).toBe(false);
    expect(recalled('?', '!')).toBe(false);
  });
});

describe('what the tutor sends', () => {
  const log = {
    errorType: 'conceptual_confusion',
    topic: 'Eigenvalues',
    points: [{ right: 'v is not 0.' }],
  };

  it('is an idea unless it says what to know by heart', () => {
    expect(LogMistakeToolInputSchema.parse(log)).toEqual({
      ...log,
      points: [{ said: '', right: 'v is not 0.', recall: null }],
      toDo: [],
    });
    // Models send nested lists as text, and empty what does not apply.
    const sent = LogMistakeToolInputSchema.parse({
      ...log,
      points: JSON.stringify([
        {
          right: 'Half of a deed.',
          recall: { ask: 'How long?', answer: 'six years', also: null, place: {} },
        },
      ]),
      toDo: '[{"what":"Read it again","resourceId":"r","pageNum":"134","firstWords":"","recipe":""}]',
    });
    expect(sent.toDo).toEqual([{ what: 'Read it again', resourceId: 'r', pageNum: 134 }]);
    expect(sent.points[0]?.recall).toEqual({ ask: 'How long?', answer: 'six years', also: [] });
  });

  it('says one thing in one sentence, and at least one', () => {
    expect(LogMistakeToolInputSchema.safeParse({ ...log, points: [] }).success).toBe(false);
    const long = { right: 'So it is. '.repeat(40) };
    expect(LogMistakeToolInputSchema.safeParse({ ...log, points: [long] }).success).toBe(false);
  });

  it('changes only what is in it', () => {
    const only = { mistakeId: 'm', resolved: true };
    expect(UpdateMistakeToolInputSchema.parse(only)).toEqual(only);
    const cleared = { mistakeId: 'm', points: [{ id: 'p', cleared: true }] };
    expect(UpdateMistakeToolInputSchema.parse(cleared)).toEqual(cleared);
    // One that is not there yet has to say what holds.
    const said = { mistakeId: 'm', points: [{ said: 'x' }] };
    expect(UpdateMistakeToolInputSchema.safeParse(said).success).toBe(false);
  });
});

it('reads as a text, without what is to be remembered where it must not show', () => {
  const at = '2026-12-26T10:00:00.000Z';
  const payload = MistakePayloadSchema.parse({
    points: [
      {
        id: 'a',
        said: [
          { words: '5 is one.', at },
          { words: 'So is 6.', at },
        ],
        right: 'Every T sends 0 to 0.',
        addedAt: at,
      },
      { id: 'b', right: 'Half.', addedAt: at, recall: { ask: 'How long?', answer: 'six years' } },
    ],
    toDo: [
      { kind: 'read', what: 'Read the definition', resourceId: 'r', pageNum: 134 },
      { kind: 'aid', what: 'Turn a vector', skillId: 'interactive/make' },
    ],
    words: 'Some vector other than 0.',
  });
  const cite = ({ pageNum }: { pageNum: number }) => `[p. ${pageNum}]`;
  expect(mistakeMarkdown(payload, cite)).toBe(
    '> 5 is one.\n>\n> So is 6.\n\nEvery T sends 0 to 0.\n\n**How long?** six years\n\nHalf.\n\n- Read the definition [p. 134]\n\nSome vector other than 0.',
  );
  expect(mistakeMarkdown(payload, cite, { hidesAnswers: true })).not.toContain('six years');
});

it('keeps the last of what was said, each of them once', () => {
  const point = MistakePointSchema.parse({ id: 'a', right: 'x', addedAt: 'then' });
  const said = ['a', 'b', 'a', 'c', 'd', 'e', 'f'].reduce(
    (now, words) => withSaid(now, words, 'then'),
    point,
  ).said;
  expect(said.map(({ words }) => words)).toEqual(['a', 'c', 'd', 'e', 'f']);
});
