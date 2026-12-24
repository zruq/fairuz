// @vitest-environment jsdom
import { type NoteSwap, serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import { closeHistory, history, undo } from '@tiptap/pm/history';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { getSchema, type JSONContent } from '@tiptap/react';
import { describe, expect, it } from 'vite-plus/test';
import { canTakeBack, changeMarks, takeBackChanges, writeInNote } from './note-changes.ts';
import { NOTE_CONTENT_EXTENSIONS } from './note-extensions.ts';
import { markdownToProseMirrorDoc } from './note-markdown.ts';
import { noteReader } from './note-merge.ts';

const schema = getSchema(NOTE_CONTENT_EXTENSIONS);
type Json = JSONContent;
const docOf = (from: string | Json[]) =>
  ProseMirrorNode.fromJSON(
    schema,
    typeof from === 'string' ? markdownToProseMirrorDoc(from) : { type: 'doc', content: from },
  );
const inMarkdown = (doc: ProseMirrorNode) => serializeProseMirrorToMarkdown(doc.toJSON());

const text = (words: string, ...marks: string[]): Json => ({
  type: 'text',
  text: words,
  ...(marks.length > 0 ? { marks: marks.map((type) => ({ type })) } : {}),
});
const paragraph = (...content: (string | Json)[]): Json => ({
  type: 'paragraph',
  ...(content.length > 0
    ? { content: content.map((one) => (typeof one === 'string' ? text(one) : one)) }
    : {}),
});
const item = (...content: Json[]): Json => ({ type: 'listItem', content });
const list = (...content: Json[]): Json => ({ type: 'bulletList', content });
const task = (checked: boolean, ...content: Json[]): Json => ({
  type: 'taskItem',
  attrs: { checked },
  content,
});
const picture = (attrs: object = {}): Json => ({
  type: 'noteImage',
  attrs: {
    drawingId: 'drw_1',
    cropId: null,
    alt: 'cell.png',
    caption: '',
    pageNum: null,
    ...attrs,
  },
});
const AREA = { drawingId: null, cropId: 'crop_1', alt: 'a', pageNum: 5, resourceId: 'res_1' };
const sketch = (attrs: object = {}): Json => ({
  type: 'pluginItem',
  attrs: {
    pluginId: 'whiteboards',
    kind: 'whiteboard',
    itemId: 'pi_1',
    drawingId: 'drw_9',
    title: 'Sketch',
    caption: '',
    height: 800,
    ...attrs,
  },
});

const writingOf = (markdown: string, place: { replaces: string; orAtEnd: boolean }) => ({
  id: 'npa_1',
  turnId: 'turn_1',
  markdown,
  place,
});
function change(
  from: string | Json[] | ProseMirrorNode,
  replaces: string,
  markdown: string,
  { orAtEnd = false } = {},
) {
  const was = from instanceof ProseMirrorNode ? from : docOf(from);
  const { tr } = EditorState.create({ doc: was });
  const writing = { id: 'npa_1', turnId: 'turn_1', markdown, place: { replaces, orAtEnd } };
  const [written] = writeInNote(tr, [writing], noteReader(schema));
  const done = 'error' in written! ? null : written!;
  // As it is saved and read again.
  const swaps = done?.swap ? [JSON.parse(JSON.stringify(done.swap)) as typeof done.swap] : [];
  return {
    done,
    error: 'error' in written! ? written.error : null,
    tr,
    was,
    doc: tr.doc,
    text: inMarkdown(tr.doc),
    swaps,
    /** What is marked, by its words. */
    marked: changeMarks(tr.doc, swaps).map(({ from: at, to, is }) =>
      `${is === 'changed' ? '' : `${is} `}${tr.doc.textBetween(at, to, ' ')}`.trim(),
    ),
    undone: (doc = tr.doc) => {
      const back = EditorState.create({ doc }).tr;
      return { ...takeBackChanges(back, swaps, [0]), doc: back.doc };
    },
  };
}
/** The note with words typed in it, before others that are there. */
function typed(doc: ProseMirrorNode, words: string, before: string): ProseMirrorNode {
  let at = -1;
  doc.descendants((node, pos) => {
    if (at < 0 && node.text?.includes(before)) at = pos + node.text.indexOf(before);
  });
  const state = EditorState.create({ doc });
  return state.apply(state.tr.insertText(words, at)).doc;
}

const NOTE = '# Traces\n\nAdd up the diagonal.\n\n- one\n- two\n- three\n\nThe end.';

describe('a change of the tutor in a note', () => {
  it('puts other words in one place, and can be undone', () => {
    const t = change(NOTE, 'the diagonal', 'the *main* diagonal');
    expect(t.text).toBe(NOTE.replace('the diagonal', 'the *main* diagonal'));
    expect(t.marked).toEqual(['Add up the main diagonal.']);
    // All else is the very same.
    expect(t.doc.child(2)).toBe(t.was.child(2));
    const { atEnd, doc } = t.undone();
    expect(atEnd).toBe(0);
    expect(doc.eq(t.was)).toBe(true);
  });

  it.each([
    ['a line of a list', '- two\n', '', '- one\n- three'],
    ['a line in a list', 'two', 'two and a half', '- two and a half'],
    ['a line more in a list', '- two', '- two\n- half', '- two\n- half\n- three'],
    ['a whole block', 'Add up the diagonal.', '', '# Traces\n\n- one'],
    ['the last block', 'The end.', '', '- three'],
    [
      'several blocks',
      'Add up the diagonal.\n\n- one\n- two\n- three',
      'Short.',
      'Short.\n\nThe end.',
    ],
    ['one block with two', 'The end.', 'So:\n\n$$\nx = 1\n$$', 'So:\n\n$$\nx = 1\n$$'],
    ['a heading', '# Traces', '## Traces', '## Traces\n\nAdd'],
  ])('changes %s, and puts it back', (_, replaces, markdown, expected) => {
    const t = change(NOTE, replaces, markdown);
    expect(t.text).toContain(expected);
    expect(t.text).not.toContain('\n\n\n');
    expect(t.undone().doc.eq(t.was)).toBe(true);
  });

  it('takes out all there is, which leaves an empty note', () => {
    const t = change('Only this.', 'Only this.', '');
    expect(t.text).toBe('');
    expect(inMarkdown(t.undone().doc)).toBe('Only this.');
  });

  it('writes the whole note anew, and marks only what is different', () => {
    const anew = '# Traces\n\nSum the diagonal.\n\n- one\n- two\n- three\n\nThat is all.';
    const t = change(NOTE, NOTE, anew);
    expect(t.text).toBe(anew);
    expect(t.marked).toEqual(['Sum the diagonal.', 'That is all.']);
    expect(t.undone().doc.eq(t.was)).toBe(true);
  });

  it('finds what the tutor wrote with other signs than the note is saved with', () => {
    const wrote = 'Traces:\n\n* first __one__\n* a_1 * b_2\n\n| a | b |\n|---|---|\n| 1 | 2 |';
    expect(change(wrote, '* first __one__\n* a_1 * b_2', 'None.').text).toContain(
      'Traces:\n\nNone.',
    );
    expect(change(wrote, 'a_1 * b_2', 'c').text).toContain('- c');
    expect(change(wrote, wrote, 'Anew.').text).toBe('Anew.');
    expect(change(wrote, '| 1 | 2 |', '| 1 | 3 |').text).toContain('| 1 | 3 |');
  });

  it('does nothing when the passage is gone, or there twice', () => {
    for (const passage of ['no such words', 'e']) {
      const t = change(NOTE, passage, 'x');
      expect(t.done).toBeNull();
      expect(t.doc).toBe(t.was);
    }
  });

  it('of a second try stands where the first does by itself, and else at the end', () => {
    const again = { orAtEnd: true };
    expect(change(NOTE, 'The end.', 'Anew.', again).text).toBe(NOTE.replace('The end.', 'Anew.'));
    const gone = change(NOTE, 'no such words', 'Anew.', again);
    expect(gone.done).toEqual({ id: 'npa_1', swap: null, isAtEnd: true });
    expect(gone.text).toBe(`${NOTE}\n\nAnew.`);
    expect(change(NOTE, 'no such words', '', again).text).toBe(NOTE);
    // Never in a sentence of theirs that happens to say it.
    const theirs = 'I think osmosis is the passive kind.';
    expect(change(theirs, 'osmosis', 'Anew.', again).text).toBe(`${theirs}\n\nAnew.`);
  });
});

/** One word is put right, and all the rest of the block says more than its Markdown. */
describe('what stands beside a change in the same block', () => {
  const cell = (...content: Json[]) => ({ type: 'tableCell', content });
  const row = (...content: Json[]) => ({ type: 'tableRow', content });
  const cases: [string, Json[]][] = [
    ['underlined words', [paragraph('Learn ', text('this', 'underline'), ' and teh rest.')]],
    [
      'a highlight with bold in it',
      [
        paragraph(
          text('key ', 'highlight'),
          text('word', 'bold', 'highlight'),
          text(' here', 'highlight'),
          ' and teh rest.',
        ),
      ],
    ],
    ['a highlight with a sign in it', [paragraph(text('a=b * c', 'highlight'), ' and teh rest.')]],
    ['bold right before a letter', [paragraph(text('定义：', 'bold'), '向量 teh')]],
    ['a space just typed', [paragraph('one teh two ')]],
    ['a formula', [paragraph({ type: 'inlineMath', attrs: { latex: 'a_1*b' } }, ' and teh rest.')]],
    ['a sketch in a list', [list(item(paragraph('teh one')), item(paragraph('see'), sketch()))]],
    [
      'pictures in a list and a box',
      [
        list(item(paragraph('teh one')), item(paragraph('see'), picture({ caption: 'My cell' }))),
        { type: 'callout', attrs: { tone: 'tip' }, content: [paragraph('one'), picture(AREA)] },
      ],
    ],
    [
      'a list, a picture and a sketch in a table',
      [
        {
          type: 'table',
          content: [
            row(cell(paragraph('teh')), cell(picture())),
            row(cell(list(item(paragraph('x')), item(paragraph('y')))), cell(sketch())),
          ],
        },
      ],
    ],
    [
      'a list in a checklist',
      [
        {
          type: 'taskList',
          content: [
            task(true, paragraph('Read teh chapter')),
            task(false, paragraph('Exercises'), {
              type: 'taskList',
              content: [task(true, paragraph('one')), task(false, paragraph('two'))],
            }),
          ],
        },
      ],
    ],
    [
      'a formula on its own in a list',
      [
        list(
          item(
            paragraph('teh one'),
            { type: 'blockMath', attrs: { latex: 'x=1' } },
            list(item(paragraph('nested'))),
          ),
          item(paragraph('two')),
        ),
      ],
    ],
    [
      'empty lines in a list and a quote',
      [
        list(item(paragraph('teh one'), paragraph(), paragraph('more')), item(paragraph())),
        { type: 'blockquote', content: [paragraph('a'), paragraph(), paragraph('b')] },
      ],
    ],
    [
      'bold code, as older notes have it',
      [paragraph('Call ', text('map', 'bold', 'code'), ' teh')],
    ],
  ];

  it.each(cases)('stays as it is: %s', (_, content) => {
    const wanted = docOf(JSON.parse(JSON.stringify(content).replace('teh', 'the')) as Json[]);
    const t = change(content, 'teh', 'the');
    expect(t.doc.toString()).toBe(wanted.toString());
    expect(t.doc.eq(wanted)).toBe(true);
    expect(t.undone().doc.eq(t.was)).toBe(true);
    // The same when the tutor writes all of the note anew.
    const read = inMarkdown(t.was);
    const anew = change(content, read, read.replace('teh', 'the'));
    expect(anew.doc.eq(wanted)).toBe(true);
  });

  it('is not lost with other changes: a line more, a box ticked, a picture that moves', () => {
    const lines = [list(item(paragraph('one')), item(paragraph('see'), sketch()))];
    const more = change(lines, '- one', '- one\n- one and a half');
    expect(more.doc.child(0).childCount).toBe(3);
    expect(more.doc.child(0).child(2)).toBe(more.was.child(0).child(1));

    const tasks = [
      { type: 'taskList', content: [task(false, paragraph('Learn ', text('it', 'underline')))] },
    ];
    const ticked = change(tasks, '- [ ] Learn', '- [x] Learn');
    expect(
      ticked.doc.eq(
        docOf([
          { type: 'taskList', content: [task(true, paragraph('Learn ', text('it', 'underline')))] },
        ]),
      ),
    ).toBe(true);

    const pictures = [
      paragraph('Before.'),
      picture({ ...AREA, caption: 'Mine' }),
      paragraph('After.'),
    ];
    const read = inMarkdown(docOf(pictures));
    const [before, area, after] = read.split('\n\n') as [string, string, string];
    const moved = change(
      pictures,
      read,
      [area, before, after.replace('After', 'Later')].join('\n\n'),
    );
    expect(moved.doc.child(0).attrs).toMatchObject({
      cropId: 'crop_1',
      caption: 'Mine',
      pageNum: 5,
    });
    expect(moved.doc.childCount).toBe(3);
  });

  it('is not lost where the passage ends in the middle of its link', () => {
    const note = [paragraph('See this.'), sketch(), paragraph('The end.')];
    const link = inMarkdown(docOf([sketch()]));
    for (const passage of ['whiteboard/pi_1)\n\nThe', link.slice(0, 40)]) {
      const t = change(note, passage, 'x');
      expect(t.error, passage).toContain('without losing');
      expect(t.doc.eq(t.was)).toBe(true);
    }
    // Taken out whole it goes.
    expect(change(note, link, '').text).toBe('See this.\n\nThe end.');
  });

  it('is not lost in a list that ends with an empty box', () => {
    const milk = task(false, paragraph(text('oat', 'underline'), ' milk'));
    const note = [
      {
        type: 'taskList',
        content: [milk, task(true, paragraph('eggs')), task(false, paragraph())],
      },
    ];
    const ticked = change(note, '- [ ] oat', '- [x] oat');
    expect(ticked.text).toBe('- [x] oat milk\n- [x] eggs\n- [ ]');
    expect(
      ticked.doc.firstChild!.firstChild!.firstChild!.eq(
        ticked.was.firstChild!.firstChild!.firstChild!,
      ),
    ).toBe(true);
    expect(ticked.undone().doc.eq(ticked.was)).toBe(true);
    const all = inMarkdown(ticked.was);
    const filled = change(note, all, all.replace(/\[ \]$/, '[ ] bread'));
    expect(filled.doc.firstChild!.lastChild!.textContent).toBe('bread');
    const more = change(note, '- [x] eggs', '- [x] eggs\n- [ ] bread');
    expect(more.text).toBe('- [ ] oat milk\n- [x] eggs\n- [ ] bread\n- [ ]');
  });

  it('is not lost in a checklist that gets a line without a box', () => {
    const milk = task(true, paragraph(text('oat', 'underline'), ' milk'));
    const items = [milk, task(false, paragraph('eggs')), task(true, paragraph('call mum'))];
    const note = [{ type: 'taskList', content: items }];
    const isUnderlined = (doc: ProseMirrorNode) =>
      doc.firstChild!.firstChild!.firstChild!.firstChild!.marks.length === 1;
    for (const [passage, written, now] of [
      [
        '- [ ] eggs',
        '- [ ] eggs\n- bread',
        '- [x] oat milk\n- [ ] eggs\n\n* bread\n\n- [x] call mum',
      ],
      ['- [ ] eggs', '- eggs', '- [x] oat milk\n\n* eggs\n\n- [x] call mum'],
    ] as const) {
      const t = change(note, passage, written);
      expect(t.error).toBeNull();
      expect(t.text).toBe(now);
      expect(isUnderlined(t.doc)).toBe(true);
      expect(t.undone().doc.eq(t.was)).toBe(true);
    }
  });

  it('is not made words of another line where a list is too far in to be read as one', () => {
    const NOTE = '- a\n  - b\n    - c\n      - d\n\n        more';
    // What is under it stays where it was, and nobody named that.
    for (const [passage, written] of [
      ['  - b\n    - c', '  - b\n- c'],
      ['      - d', '              - d'],
      ['      - d', '              - [ ] d'],
    ] as const) {
      const t = change(NOTE, NOTE, NOTE.replace(passage, written));
      expect(t.error, written).toContain('without losing');
      expect(t.doc.eq(t.was)).toBe(true);
    }
    const whole = '    - c\n      - d\n\n        more';
    const t = change(NOTE, NOTE, NOTE.replace(whole, '- c\n  - d\n\n    more'));
    expect(t.text).toBe('- a\n  - b\n- c\n  - d\n\n    more');
  });

  it('is not lost where a row gets more cells than there are, which reading it drops', () => {
    const table = '| Name | Rule |\n| --- | --- |\n| Omar | reads |\n| Lina | writes |';
    const t = change(table, table, table.replace('| Omar', '| new | Omar'));
    expect(t.error).toContain('without losing');
    expect(t.doc.eq(t.was)).toBe(true);
    // A word that they wanted gone is.
    expect(change(table, 'reads', '').error).toBeNull();
  });

  it('is not said of other words: which of a translation are underlined, nobody can tell', () => {
    const under = (...words: string[]) =>
      paragraph(text(words[0]!), text(words[1]!, 'underline'), text(words[2]!));
    const underlined = (t: ReturnType<typeof change>) => {
      const words: string[] = [];
      t.doc.descendants((node) => {
        if (node.marks.some(({ type }) => type.name === 'underline')) words.push(node.text!);
      });
      return words;
    };
    const note = [under('One, ', 'two makes', ' three.')];
    expect(underlined(change(note, 'One, two makes three.', 'Un, deux fait trois.'))).toEqual([]);
    expect(underlined(change(note, 'two makes', 'two make'))).toEqual(['two make']);
    // All of it was underlined, and is.
    const all = [paragraph(text('One, two', 'underline'))];
    expect(underlined(change(all, 'One, two', 'Un, deux')).join('')).toBe('Un, deux');
  });

  it('is not lost with a table whose cells were merged', () => {
    const cell = (words: string, attrs: object = {}) => ({
      type: 'tableCell',
      attrs,
      content: [paragraph(words)],
    });
    const row = (...content: Json[]) => ({ type: 'tableRow', content });
    const note = [
      { type: 'table', content: [row(cell('Al wide', { colspan: 2 })), row(cell('a'), cell('b'))] },
    ];
    const was = inMarkdown(docOf(note));
    const t = change(note, 'Al wide', 'All wide');
    expect(t.doc.firstChild!.firstChild!.firstChild!.attrs.colspan).toBe(2);
    const wider = change(
      note,
      was,
      was.replaceAll(/ \|$/gm, ' | new |').replace(/---\s\| new/, '--- | ---'),
    );
    expect(wider.error).toContain('without losing');
    expect(wider.doc.eq(wider.was)).toBe(true);
  });

  it('is kept by changing nothing where that can’t be done', () => {
    const table = docOf([
      {
        type: 'table',
        content: [
          row(cell(paragraph('a')), cell(paragraph('b'))),
          row(cell(list(item(paragraph('x')), item(paragraph('y')))), cell(sketch())),
        ],
      },
    ]);
    const read = inMarkdown(table);
    const place = { replaces: read, orAtEnd: false };
    const refused = EditorState.create({ doc: table }).tr;
    // The list in the cell can't be said in Markdown, and so neither can what is new in it.
    const markdown = read.replace('- x - y', '- x - y - z');
    expect(writeInNote(refused, [writingOf(markdown, place)], noteReader(schema))).toMatchObject([
      { error: expect.stringContaining('without losing') as string },
    ]);
    expect(refused.docChanged).toBe(false);
    // A row more is no matter for it.
    const more = change(table, read, `${read}\n| new | row |`);
    expect(more.doc.child(0).child(1)).toBe(table.child(0).child(1));
    expect(more.doc.child(0).childCount).toBe(3);
    // Words of its own in place of all of it are fine, and can be undone.
    const t = change(table, read, 'No table any more.');
    expect(t.text).toBe('No table any more.');
    expect(t.undone().doc.eq(table)).toBe(true);
  });
});

describe('what the tutor writes with other spaces', () => {
  const inside = {
    type: 'taskList',
    content: [task(true, paragraph('one')), task(false, paragraph('two'))],
  };
  const NOW = '- [ ] Exercises\n  - [x] one\n  - [ ] two\n\nThe end.';
  const note = () =>
    docOf([
      { type: 'taskList', content: [task(false, paragraph('Exercises'), inside)] },
      paragraph('The end.'),
    ]);

  it.each([
    [
      'a box that is ticked, with what is under it',
      NOW.split('\n\n')[0]!,
      (text: string) => text.replace('- [ ] E', '- [x] E'),
    ],
    ['all of the note', NOW, (text: string) => text.replace('The end', 'This is all')],
    ['a line more under a box', NOW, (text: string) => text.replace('two', 'two\n  - [ ] three')],
  ])('keeps a list under a box: %s', (_, passage, write) => {
    const t = change(note(), passage, write(passage));
    expect(t.error).toBeNull();
    expect(t.text).toBe(NOW.replace(passage, write(passage)));
    expect(t.undone().doc.eq(t.was)).toBe(true);
  });

  it('is not written where a list would be read as text', () => {
    for (const spaces of [6, 11]) {
      const t = change(note(), NOW, NOW.replaceAll('\n  - ', `\n${' '.repeat(spaces)}- `));
      expect(t.error).toContain('without losing');
      expect(t.doc.eq(t.was)).toBe(true);
    }
  });

  it('moves a line of a list in or out, though only spaces are different', () => {
    const t = change('- one\n- two\n\nThe end.', '- one\n- two', '- one\n  - two');
    expect(t.text).toBe('- one\n  - two\n\nThe end.');
    expect(change(t.doc, '- one\n  - two', '- one\n- two').text).toBe('- one\n- two\n\nThe end.');
  });
});

describe('a note written anew in another shape', () => {
  const link = {
    type: 'text',
    text: 'my page',
    marks: [{ type: 'link', attrs: { href: 'https://a.b/c' } }],
  };
  const checklist: Json = {
    type: 'taskList',
    content: [
      task(true, paragraph('call')),
      task(false, paragraph('write'), list(item(paragraph('to Omar')))),
    ],
  };
  const highlit = paragraph(
    text('key ', 'highlight'),
    text('word', 'bold', 'highlight'),
    text(' here', 'highlight'),
    ' stays.',
  );
  const swapped = (markdown: string) => markdown.split('\n\n').toReversed().join('\n\n');
  const under = (...words: string[]) =>
    paragraph(words[0]!, text(words[1]!, 'underline'), words[2]!);

  const cases: [string, Json[], (markdown: string) => string, Json[]][] = [
    [
      'three paragraphs become bullets',
      [paragraph('First.'), paragraph('Second.'), paragraph('Third.')],
      () => '- First.\n- Second.\n- Third.',
      [list(...['First.', 'Second.', 'Third.'].map((one) => item(paragraph(one))))],
    ],
    [
      'a sentence after two lists in a row',
      [list(item(paragraph('milk'))), checklist, paragraph('End.')],
      (markdown) => `${markdown}\n\nOne more.`,
      [list(item(paragraph('milk'))), checklist, paragraph('End.'), paragraph('One more.')],
    ],
    ['a checklist that moves', [checklist, highlit], swapped, [highlit, checklist]],
    [
      'pictures and sketches that move',
      [paragraph('A.'), sketch({ caption: 'c' }), picture(AREA)],
      (markdown) => {
        const [a = '', ...others] = markdown.split('\n\n');
        return [...others, a].join('\n\n');
      },
      [sketch({ caption: 'c' }), picture(AREA), paragraph('A.')],
    ],
    [
      'italics taken off around an underline',
      [
        paragraph(
          'The ',
          text('cat', 'italic'),
          ' sat on ',
          text('my mat', 'underline'),
          ' and ',
          text('ran', 'italic'),
          '.',
        ),
      ],
      () => 'The cat sat on my mat and ran.',
      [under('The cat sat on ', 'my mat', ' and ran.')],
    ],
    [
      'a paragraph that becomes a heading',
      [under('Learn ', 'this', ' now.')],
      () => '## Learn this now.',
      [{ ...under('Learn ', 'this', ' now.'), type: 'heading', attrs: { level: 2 } }],
    ],
    [
      'a paragraph that becomes a list',
      [under('Learn ', 'this', ' now.')],
      () => '- Learn this now.',
      [list(item(under('Learn ', 'this', ' now.')))],
    ],
    [
      'bullets that become numbers',
      [list(item(under('one ', 'u', ' x')), item(paragraph('three'), sketch()))],
      (markdown) => markdown.replace(/^- /gm, '1. ').replace(/^ {2}/gm, '   '),
      [
        {
          type: 'orderedList',
          attrs: { start: 1 },
          content: [item(under('one ', 'u', ' x')), item(paragraph('three'), sketch())],
        },
      ],
    ],
    [
      'a box that is ticked over a list',
      [
        {
          type: 'taskList',
          content: [
            task(false, paragraph('Read'), list(item(paragraph('a')))),
            task(false, paragraph('Write')),
          ],
        },
      ],
      (markdown) => markdown.replace('- [ ] Read', '- [x] Read'),
      [
        {
          type: 'taskList',
          content: [
            task(true, paragraph('Read'), list(item(paragraph('a')))),
            task(false, paragraph('Write')),
          ],
        },
      ],
    ],
    [
      'words after an underlined one',
      [paragraph('Learn ', text('this', 'underline'))],
      (markdown) => `${markdown} and more`,
      [paragraph('Learn ', text('this', 'underline'), ' and more')],
    ],
    [
      'other words in a link',
      [paragraph('See ', link, ' end')],
      (markdown) => markdown.replace('my page', 'our page'),
      [paragraph('See ', { ...link, text: 'our page' }, ' end')],
    ],
  ];
  it.each(cases)('%s', (_, content, does, wanted) => {
    const read = inMarkdown(docOf(content));
    const t = change(content, read, does(read));
    expect(t.error).toBeNull();
    expect(t.doc.toString()).toBe(docOf(wanted).toString());
    expect(t.doc.eq(docOf(wanted))).toBe(true);
    expect(t.undone()).toMatchObject({ atEnd: 0, isLeft: false });
    expect(t.undone().doc.eq(t.was)).toBe(true);
  });

  it('is undone in the order it was in, though they wrote in the note since', () => {
    const three = [paragraph('First.'), paragraph('Second.'), paragraph('Third.')];
    for (const content of [three, [paragraph('A.'), paragraph(), ...three]]) {
      const t = change(content, 'First.\n\nSecond.', '');
      const { doc } = t.undone(typed(t.doc, 'My ', 'Third'));
      expect(inMarkdown(doc)).toContain('First.\n\nSecond.\n\nMy Third.');
    }
  });
});

describe('the caret', () => {
  it.each([
    ['the same line', [paragraph('teh cat sat on '), paragraph('Next')], 'sat on '],
    [
      'another item',
      [list(item(paragraph('teh one')), item(paragraph('I am wri'))), paragraph('Next')],
      'I am wri',
    ],
    ['before the change', [paragraph('I am wri and teh rest'), paragraph('Next')], 'I am wri'],
  ])('stays in the word that is being written: %s', (_, content, words) => {
    const doc = docOf(content);
    let at = 0;
    doc.descendants((node, pos) => {
      if (node.text?.includes(words)) at = pos + node.text.indexOf(words) + words.length;
    });
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, at) });
    const place = { replaces: 'teh', orAtEnd: false };
    const { tr } = state;
    writeInNote(tr, [writingOf('the', place)], noteReader(schema));
    const next = state.apply(tr);
    const after = next.apply(next.tr.insertText('ting')).doc;
    expect(after.textContent).toContain(`${words}ting`);
  });

  it('stays between two words that are both changed', () => {
    const doc = docOf('teh one and teh other');
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 8) });
    const { tr } = state;
    const place = { replaces: 'teh one and teh other', orAtEnd: false };
    writeInNote(tr, [writingOf('the one and the other', place)], noteReader(schema));
    const next = state.apply(tr);
    expect(next.apply(next.tr.insertText('|')).doc.textContent).toBe('the one| and the other');
  });
});

describe('taking a change back', () => {
  it('finds the place when they wrote beside it', () => {
    const out = change('Above.\n\nMy own words.\n\nBelow.', 'My own words.', '');
    expect(out.marked).toEqual(['cut-before Below.']);
    for (const before of ['Above', 'Below']) {
      const { atEnd, doc } = out.undone(typed(out.doc, 'So: ', before));
      expect(atEnd).toBe(0);
      expect(inMarkdown(doc).split('\n\n')[1]).toBe('My own words.');
    }
    const all = 'one\n\ntwo\n\nsame\n\nfour\n\nfive';
    const anew = change(all, all, 'one\n\nTWO\n\nsame\n\nFOUR\n\nfive');
    const { doc } = anew.undone(typed(anew.doc, 'the ', 'same'));
    expect(inMarkdown(doc)).toBe('one\n\ntwo\n\nthe same\n\nfour\n\nfive');
  });

  it('knows one empty line from another', () => {
    const lines = [paragraph('A'), paragraph(), paragraph('B'), paragraph(), paragraph('C')];
    for (const words of ['A', 'B', 'C']) {
      const t = change(lines, words, '');
      expect(t.undone().doc.eq(t.was)).toBe(true);
    }
  });

  it('gives back what stood in a place they wrote in since, at the end', () => {
    const t = change('First.\n\nMy own words.\n\nLast.', 'My own words.', 'Shorter.');
    const theirs = typed(t.doc, 'Even ', 'Shorter');
    expect(canTakeBack(theirs, t.swaps)).toEqual([0]);
    const { atEnd, doc } = t.undone(theirs);
    expect(atEnd).toBe(1);
    expect(inMarkdown(doc)).toBe('First.\n\nEven Shorter.\n\nLast.\n\nMy own words.');
  });

  it('does nothing twice: Ctrl+Z was enough', () => {
    for (const [replaces, markdown] of [
      ['Below.', ''],
      ['Below.', 'Under.'],
    ] as const) {
      let state = EditorState.create({ doc: docOf('Above.\n\nBelow.'), plugins: [history()] });
      const { doc: was } = state;
      const tr = closeHistory(state.tr);
      const [done] = writeInNote(
        tr,
        [writingOf(markdown, { replaces, orAtEnd: false })],
        noteReader(schema),
      ) as unknown as [{ swap: NoteSwap }];
      state = state.apply(tr);
      undo(state, (step) => (state = state.apply(step)));
      expect(state.doc.eq(was)).toBe(true);
      expect(canTakeBack(state.doc, [done.swap])).toEqual([]);
      const back = state.tr;
      expect(takeBackChanges(back, [done.swap], [0])).toEqual({ atEnd: 0, isLeft: false });
      expect(back.docChanged).toBe(false);
    }
  });

  it('puts back one of two lines that say the same', () => {
    const t = change(
      [paragraph('Same.'), paragraph('Other.'), paragraph('Same.')],
      'Other.\n\nSame.',
      'Other.',
    );
    expect(canTakeBack(t.doc, t.swaps)).toEqual([0]);
    expect(t.undone().doc.eq(t.was)).toBe(true);
  });

  it('goes through several changes, the last one first', () => {
    const first = change('My own long words.\n\nEnd.', 'My own long words.', 'My words.');
    const second = change(first.doc, 'My words.', 'Words.');
    const swaps = [...first.swaps, ...second.swaps];
    // Of the first, their own words can still be given back.
    expect(canTakeBack(second.doc, swaps)).toEqual([0, 1]);
    const back = EditorState.create({ doc: second.doc }).tr;
    expect(takeBackChanges(back, swaps, [1])).toEqual({ atEnd: 0, isLeft: false });
    expect(back.doc.eq(first.doc)).toBe(true);
    expect(canTakeBack(back.doc, swaps)).toEqual([0]);
    expect(takeBackChanges(back, swaps, [0])).toEqual({ atEnd: 0, isLeft: false });
    expect(back.doc.eq(first.was)).toBe(true);
    // Both are known to be taken back.
    expect(canTakeBack(back.doc, swaps, [new Set([0]), new Set([0])])).toEqual([]);

    // Where they wrote in it since they get their own words back, and not what came in between.
    const theirs = typed(second.doc, 'All ', 'Words');
    expect(canTakeBack(theirs, swaps)).toEqual([0, 1]);
    const after = EditorState.create({ doc: theirs }).tr;
    expect(takeBackChanges(after, swaps, [0, 1])).toEqual({ atEnd: 1, isLeft: false });
    expect(inMarkdown(after.doc)).toBe('All Words.\n\nEnd.\n\nMy own long words.');
  });

  it('leaves the note alone when a place can’t be read, and has the one from before', () => {
    const t = change('First.\n\nMine.', 'First.', 'Anew.');
    const swap = JSON.parse(JSON.stringify(t.swaps[0])) as NoteSwap;
    swap.places[0]!.before = [{ type: 'from_the_future' }];
    const doc = typed(t.doc, 'All ', 'Mine');
    const back = EditorState.create({ doc }).tr;
    expect(takeBackChanges(back, [swap], [0])).toEqual({ atEnd: 0, isLeft: true });
    expect(back.docChanged).toBe(false);
    expect(inMarkdown(docOf(swap.note as Json[]))).toBe('First.\n\nMine.');
  });

  it('leaves out what this editor does not know, and never fails', () => {
    const unknown = { type: 'from_the_future' };
    const place = {
      at: 0,
      before: [unknown],
      after: [unknown],
      left: [],
      right: [],
      elsewhere: 0,
    };
    const doc = docOf('One.');
    const swaps = [{ places: [place], note: null, was: '', is: '' }];
    expect(changeMarks(doc, swaps)).toEqual([]);
    expect(canTakeBack(doc, swaps)).toEqual([]);
  });
});
