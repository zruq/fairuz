import type { WorkMark } from '@fairuz/contracts';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table/kit';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { getSchema } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { describe, expect, it } from 'vite-plus/test';
import { markdownToProseMirrorDoc } from '../note-markdown.ts';
import { BlockMath, InlineMath } from './math-nodes.tsx';
import { placeMarks } from './work-marks.ts';

const schema = getSchema([StarterKit, TaskList, TaskItem, TableKit, InlineMath, BlockMath]);

/** The text from each mark on, up to the end of its block. */
function marked(markdown: string, lines: string[]): (string | null)[] {
  const doc = ProseMirrorNode.fromJSON(schema, markdownToProseMirrorDoc(markdown));
  const marks: WorkMark[] = lines.map((line) => ({ line, ok: true }));
  const placed = placeMarks(doc, marks);
  return marks.map((mark) => {
    const at = placed.find((p) => p.mark === mark);
    if (!at) return null;
    const $pos = doc.resolve(at.pos);
    const { parent, parentOffset } = $pos;
    return parent.isTextblock ? parent.textBetween(parentOffset, parent.content.size) : 'block';
  });
}

describe('placeMarks', () => {
  it('finds a line by its words, however it is written', () => {
    const note = '70 soixante-dix\n\n- **90** neuf-dix\n\n1. *80* huitante';
    expect(marked(note, ['70 soixante-dix', '- **90** neuf-dix', '80 huitante'])).toEqual([
      '70 soixante-dix',
      '90 neuf-dix',
      '80 huitante',
    ]);
  });

  it('tells apart the lines of one paragraph', () => {
    expect(marked('70 soixante-dix  \n90 neuf-dix', ['90 neuf-dix'])).toEqual(['90 neuf-dix']);
  });

  it('has a place for each of two lines with the same words', () => {
    expect(marked('a\n\nb\n\na', ['a', 'a', 'a'])).toEqual(['a', 'a', null]);
  });

  it('marks math, a row of a table and a task', () => {
    const note = [
      'So $x^2 = 4$',
      '',
      '$$',
      'x = 2',
      '$$',
      '',
      '| je | suis |',
      '| --- | --- |',
      '| tu | as |',
      '',
      '- [ ] nous sommes',
    ].join('\n');
    // As the tutor reads them in the note.
    const found = marked(note, ['So $x^2 = 4$', 'x = 2', '| tu | as |', '- [ ] nous sommes']);
    expect(found).toEqual(['So ', 'block', 'tu', 'nous sommes']);
  });

  it('has none for a line that has changed since', () => {
    expect(marked('90 quatre-vingt-dix', ['90 neuf-dix'])).toEqual([null]);
  });
});
