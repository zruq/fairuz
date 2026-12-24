import { expect, it } from 'vite-plus/test';
import { writtenLine } from './written-line.ts';

it('says a passage on one line, without the signs of a table', () => {
  expect(
    writtenLine('It is:\n\n| Metal | $T$ |\n| --- | --- |\n| Iron | $|x|$ |\n\n> # So\n> - a | b'),
  ).toBe('It is: Metal $T$ Iron $|x|$ So a | b');
  expect(writtenLine('|  |  |\n| --- | --- |\n| Iron | 1538 |')).toBe('Iron 1538');
  expect(writtenLine('Then:\n```\nif a:\n```\nand 10^6')).toBe('Then: if a: and 10^6');
});
