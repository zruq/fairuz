import { serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { noteSchema } from './note-extensions.ts';
import { wordsSince } from './words-since.ts';

const inMarkdown = (markdown: string) => ({ content: null, markdown });

/** What is new, as Markdown. It has to be something that a note can hold. */
function since(before: string | null, now: string): string {
  const content = wordsSince(before === null ? null : inMarkdown(before), inMarkdown(now));
  if (content.length === 0) return '';
  const doc = { type: 'doc', content };
  noteSchema().nodeFromJSON(doc).check();
  return serializeProseMirrorToMarkdown(doc);
}

describe('wordsSince', () => {
  it.each([
    ['at the end', 'one two', 'one two three four', 'three four'],
    ['with the word that was only begun', 'one hal', 'one halves', 'halves'],
    ['in several places of a line', 'one two three', 'zero one two and three', 'zero and'],
    ['with their signs', 'one', 'one. Two, three!', '. Two, three!'],
    ['with their marks', 'one', 'one and **two**', 'and **two**'],
    ['in lines of their own', 'one\n\ntwo', 'one\n\nnew\n\ntwo', 'new'],
    ['in several lines', 'one\n\ntwo', 'one a\n\ntwo b', 'a\n\nb'],
    ['under a heading', '# One\n\ntwo', '# One\n\ntwo\n\n## Three\n\nfour', '## Three\n\nfour'],
    ['in a list', '- one\n- two', '- one\n- two more\n- three', '- more\n- three'],
    ['in a list within a list', '- one\n  - two', '- one\n  - two\n  - three', '- three'],
    ['in a checklist', '- [ ] one', '- [ ] one\n- [x] two', '- [x] two'],
    ['in a quote', '> one', '> one two', '> two'],
    [
      'in a table, without the table',
      '| a | b |\n| --- | --- |\n| c | d |',
      '| a | b |\n| --- | --- |\n| c | d new |\n| e | f |',
      'new\n\ne\n\nf',
    ],
    ['with a formula', 'one', 'one $x^2$', '$x^2$'],
    ['in code, with all of it', '```\na\n```', '```\na\nb\n```', '```\na\nb\n```'],
    ['when all of it is', '', 'one\n\ntwo', 'one\n\ntwo'],
  ])('finds what was written %s', (_, before, now, found) => {
    expect(since(before, now)).toBe(found);
  });

  it.each([
    ['nothing was written', 'one two', 'one two'],
    ['something was only taken out', 'one two three', 'one three'],
    ['a line only moved', 'one\n\ntwo\n\nthree', 'three\n\none\n\ntwo'],
    ['a word only got a mark', 'one two', 'one **two**'],
    ['all of it was erased', 'one two', ''],
  ])('finds nothing when %s', (_, before, now) => {
    expect(since(before, now)).toBe('');
  });

  it('has all of a note when nobody knows what was there before', () => {
    expect(since(null, 'one\n\ntwo')).toBe('one\n\ntwo');
  });

  it('keeps a new picture and a sketch, and not one that was there', () => {
    const sketch = (itemId: string) => ({
      type: 'pluginItem',
      attrs: { pluginId: 'whiteboards', kind: 'board', itemId, caption: '', height: 700 },
    });
    const picture = { type: 'noteImage', attrs: { drawingId: 'drw_1', alt: 'My cell' } };
    const paragraph = { type: 'paragraph', content: [{ type: 'text', text: 'one' }] };
    const note = (...content: object[]) => ({
      content: JSON.stringify({ type: 'doc', content }),
      markdown: '',
    });
    const found = wordsSince(
      note(paragraph, sketch('pi_1')),
      note(paragraph, sketch('pi_1'), picture, sketch('pi_2')),
    );
    expect(found).toMatchObject([picture, sketch('pi_2')]);
  });
});
