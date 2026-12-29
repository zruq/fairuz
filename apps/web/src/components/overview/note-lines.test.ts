import { NOTE_PAGE_EXCERPT_MAX_CHARS } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { noteLines } from './note-lines.ts';

it('has the lines of a note as they look in it', () => {
  const note =
    '## How to\n\n1. Find $x$.\n- [ ] ~~Ask~~\n\n> What giants?\n\n---\n| a | b |\n|---|---|';
  expect(noteLines(note)).toEqual([
    { is: 'heading', text: 'How to' },
    { is: 'item', mark: '1.', text: 'Find $x$.' },
    { is: 'item', mark: '•', text: 'Ask' },
    { is: 'quote', text: 'What giants?' },
    { is: 'text', text: ' a    b ' },
  ]);
});

it('keeps a formula of several lines in one piece', () => {
  expect(noteLines('So\n\n$$\na\n= b\n$$')).toEqual([
    { is: 'text', text: 'So' },
    { is: 'text', text: '$$ a = b $$' },
  ]);
});

it('leaves out a formula or a link that the excerpt ends in, and no price', () => {
  const cut = (end: string) => {
    const [line] = noteLines(`${'a '.repeat(NOTE_PAGE_EXCERPT_MAX_CHARS / 2)}${end}`);
    return line!.text.replaceAll('a ', '');
  };
  expect(cut('so $$\\dim E(\\lam')).toBe('so');
  expect(cut('see [p. 7](fairuz-resource:res#pa')).toBe('see');
  expect(noteLines('It costs $5')).toEqual([{ is: 'text', text: 'It costs $5' }]);
});
