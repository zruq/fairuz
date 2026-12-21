import { describe, expect, it } from 'vite-plus/test';
import { asTheNoteWrites } from './as-the-note-writes.ts';

const DATES = '14\\. Juli 1789\n\n21\\. Januar 1793\n\nTeh end';

describe('what the tutor writes, as the note writes it', () => {
  it.each([
    [
      'dates that begin a line',
      DATES,
      '14. Juli 1789\n\n21. Januar 1793\n\nThe end',
      DATES.replace('Teh', 'The'),
    ],
    [
      'one of them with another word',
      DATES,
      '14. July 1789\n\n21. Januar 1793\n\nTeh end',
      DATES.replace('Juli', 'July'),
    ],
    [
      'dates in another language',
      DATES,
      '14. July: storming\n\n21. January: king\n\nThe end',
      '14\\. July: storming\n\n21\\. January: king\n\nThe end',
    ],
    [
      'as items of a list',
      DATES,
      '- 14. Juli 1789\n- 21. Januar 1793\n\nThe end',
      '- 14\\. Juli 1789\n- 21\\. Januar 1793\n\nThe end',
    ],
    [
      'signs within a line',
      'It costs \\$5, a\\_b\\_c and 5\\*3\\*2\n\nteh end',
      'It costs $5, a_b_c and 5*3*2\n\nthe end',
      'It costs \\$5, a\\_b\\_c and 5\\*3\\*2\n\nthe end',
    ],
    [
      'signs in a line with another word, and none in code or a formula',
      'Use 5\\*3 or `a*b` in teh $a*b$',
      'Use 5*3 or `a*b` in the $a*b$',
      'Use 5\\*3 or `a*b` in the $a*b$',
    ],
    [
      'a line after a break, with a list under it',
      '- a\\\n  \\- b\n  - c\n\nteh',
      '- a\\\n  - b\n  - c\n\nthe',
      '- a\\\n  \\- b\n  - c\n\nthe',
    ],
    ['one more in a quote', '> \\> 5\n\nteh', '> > 5\n\nthe', '> \\> 5\n\nthe'],
    ['a quote sign', '\\> 5 people\n\nteh end', '> 5 people\n\nthe end', '\\> 5 people\n\nthe end'],
    ['a cell', '| P(A\\|B) | teh |', '| P(A|B) | the |', '| P(A\\|B) | the |'],
    ['a line break', 'one \\\ntwo\n\nteh end', 'one \ntwo\n\nthe end', 'one \\\ntwo\n\nthe end'],
  ])('has the backslashes of the note: %s', (_, own, written, is) => {
    expect(asTheNoteWrites(own, written).markdown).toBe(is);
    // Written as the note has it already.
    expect(asTheNoteWrites(own, is).markdown).toBe(is);
  });

  it.each([
    ['only they are gone: they want a list', '1\\. milk\n\n2\\. eggs', '1. milk\n\n2. eggs'],
    [
      'lines that they typed, as a list',
      '\\- milk\n\n\\- eggs\n\n\\- bread\n\nteh end',
      '- milk\n- eggs\n- bread\n- butter\n\nthe end',
    ],
    ['the same, and nothing else', '\\- milk\n\n\\- eggs', '- milk\n- eggs'],
    ['the same from lines with a break', '\\- milk\\\n\\- eggs\n\nteh', '- milk\n- eggs\n\nthe'],
    [
      'a page that is a link now',
      'see \\[p. 5]\n\nteh',
      'see [p. 5](fairuz-resource:res_1#page=5)\n\nthe',
    ],
    ['another link', 'as in \\[1], see', 'as in [1](https://a.org/x), seen'],
    [
      'a list, and not lines by themselves',
      '1\\. milk\n\n2\\. eggs\n\nteh end',
      '1. milk\n2. eggs\n\nthe end',
    ],
    ['a formatted word', 'a \\* b and c', 'a \\* **b** and c'],
    ['all of it bold', '\\*a\\* b\n\nteh', '**\\*a\\* b**\n\nthe'],
    ['another sign', '\\*a\\* b', '**a** b c'],
    ['lines with a break that are items now', 'a\\\nb\n\nteh', '- a\n- b\n\nthe'],
    ['code', 'a \\* b\n\n```\na * b\n```\n\nteh', 'a \\* b\n\n```\na * b\n```\n\nthe'],
  ])('is left alone: %s', (_, own, written) => {
    expect(asTheNoteWrites(own, written).markdown).toBe(written);
  });

  it('says which lines stay text, for the tutor to hear', () => {
    const own = '\\# Cells\n\n\\*\\*Mitosis\\*\\* a\\_b\n\n21\\. Januar\n\nx\\_1 and \\[1]\n\nteh';
    const t = asTheNoteWrites(
      own,
      '# Cells\n\n**Mitosis** a_b\n\n21. Januar\n\nx_1 and [1]\n\nthe',
    );
    expect(t.markdown).toBe(own.replace('teh', 'the'));
    // Not where it would be text without that as well.
    expect(t.stays).toEqual(['# Cells', '**Mitosis** a_b', '21. Januar']);
    expect(asTheNoteWrites(own, own.replace('teh', 'the')).stays).toEqual([]);
    expect(asTheNoteWrites(own, own.replace('\\# Cells', '# Cells')).stays).toEqual([]);
  });

  it('keeps the signs beside a link', () => {
    const t = asTheNoteWrites('\\[a] and \\[b]\n\nteh', '[a] and [b](https://b.org)\n\nthe');
    expect(t.markdown).toBe('\\[a] and [b](https://b.org)\n\nthe');
  });

  it('has a line break that can be seen', () => {
    expect(asTheNoteWrites('', 'one  \ntwo\n> a   \n> b').markdown).toBe('one\\\ntwo\n> a\\\n> b');
    for (const none of [
      'one  \n\ntwo',
      '- one  \n- two',
      '# one  \ntwo',
      '```\none  \ntwo\n```',
      '| a |  \n| --- |',
    ]) {
      expect(asTheNoteWrites('', none).markdown).toBe(none);
    }
  });

  it('shows the numbers of a list as they were written', () => {
    expect(asTheNoteWrites('', '3. a\n7. b\n8. c\n\n12. d').markdown).toBe(
      '3. a\n7) b\n8) c\n\n12. d',
    );
    expect(asTheNoteWrites('', '- x\n  1815. a\n  1852. b').markdown).toBe(
      '- x\n  1815. a\n  1852) b',
    );
    for (const [own, written] of [
      ['', '1. a\n2. b\n   1. c\n   2. d\n3. e'],
      ['', '1. a\n1. b\n1. c'],
      // One is taken out of a list of the note, and one is put in.
      ['1. a\n2. b\n3. c', '1. a\n3. c'],
      ['1. a\n2. b', '1. a\n2. new\n2. b'],
      ['', '```\n3. a\n7. b\n```'],
    ] as const) {
      expect(asTheNoteWrites(own, written).markdown).toBe(written);
    }
  });
});
