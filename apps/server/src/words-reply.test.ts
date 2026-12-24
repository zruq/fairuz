import { describe, expect, it } from 'vite-plus/test';
import { parseWordsReply, sameWords } from './mistakes/words-reply.ts';

const HEAD = 'right: 1, 2\nwrong: none\n';
const ONE = [{ said: 'for every vector', right: 'One vector is enough.' }];
const read = (middle: string) => parseWordsReply(`${HEAD}${middle}\nAnd $0$?`);

describe('what the AI says of their own words', () => {
  it('has the numbers and what it says to them', () => {
    expect(parseWordsReply('right: 1, 3\nwrong: none\nYou say so.')).toEqual({
      right: [1, 3],
      wrong: [],
      added: [],
      reply: 'You say so.',
    });
    expect(parseWordsReply('```\n**Right:** None.\n**Wrong:** 2\n\nWhy? $1$\n```')).toEqual({
      right: [],
      wrong: [2],
      added: [],
      reply: 'Why? $1$',
    });
    expect(parseWordsReply('right: ١، ٢\r\nwrong: none\r\nلماذا؟')).toMatchObject({
      right: [1, 2],
      reply: 'لماذا؟',
    });
  });

  it('leaves out what it says before it answers, which can have the answer in it', () => {
    const thought = 'Their words say “every vector”, but one is enough, so 2 is wrong.';
    expect(parseWordsReply(`${thought}\n\nright: 1\nwrong: 2\n---\nAnd $0$?`)).toEqual({
      right: [1],
      wrong: [2],
      added: [],
      reply: 'And $0$?',
    });
  });

  it('is asked again when it changed its mind, and shows nothing it thought', () => {
    const again = 'Wait, they say “every vector”, so 2 is not right.\nright: 1\nwrong: 2\nAnd $0$?';
    expect(parseWordsReply(`${HEAD}${again}`)).toBeNull();
    const thought = 'They also say that $v$ can be 0.';
    const more = 'also wrong: v can be 0\nholds: $v$ must not be $0$.';
    expect(read(`${thought}\n${more}`)).toMatchObject({
      added: [{ said: 'v can be 0', right: '$v$ must not be $0$.' }],
      reply: 'And $0$?',
    });
  });

  it('takes the words as they are, with brackets and colons of their own', () => {
    expect(read('also wrong: (0, 1)\nholds: It takes a case in which it holds: $[0, 1]$.')).toEqual(
      {
        right: [1, 2],
        wrong: [],
        added: [{ said: '(0, 1)', right: 'It takes a case in which it holds: $[0, 1]$.' }],
        reply: 'And $0$?',
      },
    );
  });

  it.each([
    ['none (2 is only copied)', []],
    ['1 (they say so), 2 (implied)', [1, 2]],
    ['#1, #3', [1, 3]],
    ['points 1 and 3', [1, 3]],
    ['**1**, **2**', [1, 2]],
  ])('reads “%s” as numbers', (value, numbers) => {
    expect(parseWordsReply(`right: ${value}\nwrong: none\nWhy?`)?.right).toEqual(numbers);
  });

  it.each(['1-3', '1, since they say 2v', 'all but 2'])('does not guess at “%s”', (value) => {
    expect(parseWordsReply(`right: ${value}\nwrong: none\nWhy?`)).toBeNull();
  });

  it('never shows a label it did not understand', () => {
    for (const label of ['also wrong —', 'also wrong for them:', 'holds (now):']) {
      expect(read(`${label} One vector is enough.`)).toBeNull();
    }
    // A word that only begins the same way is no label.
    expect(read('Holds for which $v$?')?.reply).toBe('Holds for which $v$?\nAnd $0$?');
  });

  it('tells the numbers from what is said about them, and the reply from a label', () => {
    expect(
      parseWordsReply('right: 1 and 3 (they say $2v$)\nwrong: 2\nRight: it is scaled. And $0$?'),
    ).toEqual({ right: [1, 3], wrong: [2], added: [], reply: 'Right: it is scaled. And $0$?' });
  });

  it.each([
    ['as asked for', 'also wrong: for every vector\nholds: One vector is enough.'],
    ['in bold', '**Also wrong:** for every vector\n\n**Holds:** One vector is enough.'],
    ['all in bold', '**also wrong: for every vector**\n**holds: One vector is enough.**'],
    ['quoted', 'also wrong: “for every vector”\nholds: "One vector is enough."'],
    ['quoted in French', 'also wrong : « for every vector »\nholds : One vector is enough.'],
    ['in a list', '- also wrong: for every vector\n- holds: One vector is enough.'],
    ['with numbers', '1. also wrong 1: for every vector\n2. holds 1: One vector is enough.'],
    ['on the lines below', 'also wrong:\nfor every vector\nholds:\nOne vector is enough.'],
    ['the other way round', 'holds: One vector is enough.\nalso wrong: for every vector'],
    ['as it is called above', 'also wrong: for every vector\nholds instead: One vector is enough.'],
    [
      'with the spaces of French',
      'also wrong\u00A0: «\u00A0for every vector\u00A0»\nholds\u202F: One vector is enough.',
    ],
    ['in brackets', 'also wrong (1): for every vector\nholds (1): One vector is enough.'],
    [
      'beside Arabic',
      '\u200Falso wrong: for every vector\n\u200Fholds: One vector is enough.\u200F',
    ],
    ['from Windows', 'also wrong: for every vector\r\nholds: One vector is enough.\r'],
  ])('finds what is added %s', (_how, middle) => {
    expect(read(middle)).toEqual({ right: [1, 2], wrong: [], added: ONE, reply: 'And $0$?' });
  });

  it('keeps several apart, and what is part of the words', () => {
    const more =
      'also wrong: *v* is any\nholds: $v \\neq 0$.\nalso wrong: "every" and "nonzero"\nholds: Wrong: it is one.';
    expect(read(more)?.added).toEqual([
      { said: '*v* is any', right: '$v \\neq 0$.' },
      { said: '"every" and "nonzero"', right: 'Wrong: it is one.' },
    ]);
  });

  it.each([
    'also wrong: none',
    'also wrong: none\nholds: none',
    'also wrong: **none**\nholds: **none**',
    'also wrong: (none)\nholds: —',
    'also wrong: none, all is right',
    'also wrong: aucun\nholds: aucun',
  ])('adds nothing for “%s”', (middle) => {
    expect(read(middle)).toEqual({ right: [1, 2], wrong: [], added: [], reply: 'And $0$?' });
  });

  it.each([
    ['half of it is missing', 'also wrong: for every vector'],
    ['it is all on one line', 'also wrong: for every vector holds: One vector is enough.'],
    ['it goes on below', 'also wrong: for every vector\nholds: One vector is enough:\n$$Tv = v$$'],
    ['the words are broken', 'also wrong: “for every\nvector”\nholds: One vector is enough.'],
    ['the pairs are mixed', 'also wrong: a\nalso wrong: b\nholds: c\nholds: d'],
  ])('is not taken for something it may not be when %s', (_why, middle) => {
    expect(read(middle)).toBeNull();
  });

  it('is no reply without one of its parts', () => {
    for (const raw of [
      'right: 1\nwrong: none',
      'wrong: 1\nWhy?',
      'right: all\nwrong: none\nWhy?',
      'I think they are right: it is so.',
    ]) {
      expect(parseWordsReply(raw)).toBeNull();
    }
  });

  it('is read at once, however long it is', () => {
    const start = performance.now();
    parseWordsReply(`${HEAD}${'* '.repeat(20_000)}\n${' '.repeat(40_000)}x\nWhy?`);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

it('knows the same words, but not other signs', () => {
  expect(sameWords('A nonzero scalar.', '“a nonzero  scalar”')).toBe(true);
  expect(sameWords('v = 0', 'v ≠ 0')).toBe(false);
});
