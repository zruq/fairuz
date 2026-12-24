// @vitest-environment jsdom
import { serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { describe, expect, it } from 'vite-plus/test';
import { noteChanges } from '../../../../server/src/tools/note-tools.ts';
import { copyOf, docOf, type Json, noteSchema } from '../../testing/random-notes.ts';
import { canTakeBack, takeBackChanges, writeInNote } from './note-changes.ts';
import { noteReader } from './note-merge.ts';

/**
 * What learners ask of notes as they are, with what a model would write for it: what random notes
 * and changes do not reach. Each goes through the server and the editor as in the app.
 */

const reader = noteReader(noteSchema, { defaultResourceId: 'res_1' });
const T = (text: string, ...marks: (string | object)[]): Json => ({
  type: 'text',
  text,
  ...(marks.length > 0
    ? {
        marks: marks.map((one) => (typeof one === 'string' ? { type: one } : one)) as Json['marks'],
      }
    : {}),
});
const P = (...content: (string | Json)[]): Json => ({
  type: 'paragraph',
  ...(content.length > 0
    ? { content: content.map((one) => (typeof one === 'string' ? T(one) : one)) }
    : {}),
});
const H = (level: number, ...content: (string | Json)[]): Json => ({
  ...P(...content),
  type: 'heading',
  attrs: { level },
});
const LI = (...content: Json[]): Json => ({ type: 'listItem', content });
const UL = (...content: Json[]): Json => ({ type: 'bulletList', content });
const OL = (start: number, ...content: Json[]): Json => ({
  type: 'orderedList',
  attrs: { start },
  content,
});
const TK = (checked: boolean, ...content: Json[]): Json => ({
  type: 'taskItem',
  attrs: { checked },
  content,
});
const TL = (...content: Json[]): Json => ({ type: 'taskList', content });
const Q = (...content: Json[]): Json => ({ type: 'blockquote', content });
const CO = (tone: string, ...content: Json[]): Json => ({
  type: 'callout',
  attrs: { tone },
  content,
});
const CODE = (language: string | null, t: string): Json => ({
  type: 'codeBlock',
  attrs: { language },
  content: [T(t)],
});
const M = (latex: string): Json => ({ type: 'inlineMath', attrs: { latex } });
const BM = (latex: string): Json => ({ type: 'blockMath', attrs: { latex } });
const MER = (source: string): Json => ({ type: 'mermaidBlock', attrs: { source } });
const HR: Json = { type: 'horizontalRule' };
const BR: Json = { type: 'hardBreak' };
const link = (href: string) => ({ type: 'link', attrs: { href } });
const CITE = (a: object = {}): Json => ({
  type: 'pdfCitation',
  attrs: { resourceId: 'res_1', pageNum: 12, cropId: 'crop_7', label: null, ...a },
});
const AT = (a: object = {}): Json => ({
  type: 'resourceMention',
  attrs: { kind: 'note', id: 'np_1', label: 'My lab', ...a },
});
const IMG = (a: object = {}): Json => ({
  type: 'noteImage',
  attrs: {
    drawingId: 'drw_1',
    cropId: null,
    alt: 'cell.png',
    caption: '',
    resourceId: null,
    pageNum: null,
    ...a,
  },
});
const AREA = (a: object = {}): Json =>
  IMG({
    drawingId: null,
    cropId: 'crop_1',
    alt: 'Biology, p. 5',
    pageNum: 5,
    resourceId: 'res_2',
    ...a,
  });
const SK = (a: object = {}): Json => ({
  type: 'pluginItem',
  attrs: {
    pluginId: 'whiteboards',
    kind: 'whiteboard',
    itemId: 'pi_1',
    drawingId: 'drw_9',
    title: 'Sketch',
    caption: 'A cell',
    height: 800,
    ...a,
  },
});
const TAB = (head: boolean, ...rows: (string | Json[])[][]): Json => ({
  type: 'table',
  content: rows.map((r, i) => ({
    type: 'tableRow',
    content: r.map((c) => ({
      type: head && i === 0 ? 'tableHeader' : 'tableCell',
      content: typeof c === 'string' ? [P(...(c ? [c] : []))] : c,
    })),
  })),
});
const u = (t: string) => T(t, 'underline');

const says = (doc: ProseMirrorNode) => serializeProseMirrorToMarkdown(doc.toJSON());
/** The text without what can be written in more than one way. */
const plain = (markdown: string) =>
  markdown
    .replace(/\\(?=[^\w\s]|\n)/g, '')
    .replace(/^([ >]*)[*+](?= )/gm, '$1-')
    .replace(/^([ >]*)(\d+)\)(?= )/gm, '$1$2.')
    .replace(/\s+/g, ' ')
    .trim();
const wordsOf = (markdown: string) =>
  markdown
    .replace(/^([ >]*)\d+[.)](?= )/gm, '$1')
    .replace(/\]\([^)]*\)/g, ']')
    .match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
const without = (all: readonly string[], some: readonly string[]) => {
  const left = [...some];
  return all.filter((one) => {
    const i = left.indexOf(one);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
};

/** Each line with its marks and its box, by what it says. */
function linesOf(doc: ProseMirrorNode) {
  const lines: { says: string; is: string }[] = [];
  doc.descendants((node, _pos, parent) => {
    if (!node.isTextblock || node.childCount === 0) return;
    const box =
      parent?.type.name === 'taskItem' && parent.firstChild === node
        ? `[${parent.attrs.checked ? 'x' : ' '}] `
        : '';
    const text = plain(serializeProseMirrorToMarkdown({ type: 'doc', content: [node.toJSON()] }));
    lines.push({ says: box + text, is: box + JSON.stringify(node.content.toJSON()) });
  });
  return lines;
}

interface Ask {
  /** Each what is found, and what is written in its place. */
  changes?: [string, string][];
  /** All of the note anew. */
  all?: string | ((markdown: string) => string);
}

/** What came of an ask: `ok` when the note says what was written, and all else in it is as it was. */
function outcomeOf(content: Json[], { changes, all }: Ask): string {
  const doc = docOf(content);
  doc.check();
  const text = says(doc);
  let wanted: { replaces: string; markdown: string }[];
  try {
    wanted = noteChanges(
      text,
      all === undefined
        ? { changes: changes!.map(([find, replaceWith]) => ({ find, replaceWith })) }
        : { markdown: typeof all === 'string' ? all : all(text) },
    );
  } catch {
    return 'told at once';
  }
  const { tr } = EditorState.create({ doc });
  const written = writeInNote(
    tr,
    wanted.map(({ replaces, markdown }, i) => ({
      id: `npa_${i}`,
      turnId: 'turn_1',
      markdown,
      place: { replaces, orAtEnd: false },
    })),
    reader,
  );
  tr.doc.check();
  const swaps = written.flatMap((one) => ('swap' in one && one.swap ? [copyOf(one.swap)] : []));
  const back = EditorState.create({ doc: tr.doc }).tr;
  if (canTakeBack(tr.doc, swaps).length > 0) {
    takeBackChanges(
      back,
      swaps,
      swaps.map((_, i) => i),
    );
  }
  if (!back.doc.eq(doc)) return 'Undo is not exact';
  if (written.some((one) => 'error' in one)) {
    return tr.doc.eq(doc) ? 'refused' : 'refused in part';
  }

  const final = wanted.reduce((now, one) => now.replace(one.replaces, () => one.markdown), text);
  const lost = without(wordsOf(final), wordsOf(says(tr.doc)));
  if (lost.length > 0) return `lost: ${lost.join(' ')}`;
  if (plain(says(tr.doc)) !== plain(final)) return `says: ${says(tr.doc)}`;
  const now = linesOf(tr.doc);
  const gone = linesOf(doc).filter(
    (line) =>
      now.some((one) => one.says === line.says) &&
      without(
        [line.is],
        now.map(({ is }) => is),
      ).length > 0,
  );
  return gone.length > 0 ? `not as it was: ${gone.map((line) => line.says).join(' | ')}` : 'ok';
}

/** Those where something else than that is right, or at least does no harm. */
const OTHERS: Record<string, string> = {
  'callout as GitHub has it':
    'says: > **Note:**\n> Do not mix acid and water.\n>\n> - goggles\n> - gloves\n\n> \\[!TIP] Then stir.',
  'callout with its words on one line':
    'says: > **Note:**\n> Do not mix acid and water.\n>\n> - goggles\n> - gloves\n\nThen stir.',
  'table: columns trade places': 'refused',
  'table: rows sorted': 'refused',
  'table: aligned columns':
    'says: | who | what | when |\n| --- | --- | --- |\n| Lina | reads | Mon |\n| Omar | writes | Sat |',
  'table: line under it at once':
    'says: | who | what | when |\n| --- | --- | --- |\n| Lina | reads | Mon |\n| Omar | writes | Fri |\n| That is all. |  |  |',
  'table with a list: made a real list': 'refused',
  'picture: caption with bold': 'refused',
  'sketch: linked without its picture': 'told at once',
  'picture in a line of text': 'refused',
  'numbers: item out, not renumbered': 'says: 3. three mine\n4. five\n\nBetween\n\n6. six',
  'numbers: item in the middle':
    'says: 3. three mine\n4. four\n5. and a half\n6. five\n\nBetween\n\n6. six',
  'code: with other signs':
    'says: ```py\ndef f(x):\n\n    # - [ ] todo\n    return x\n\n1. no list\n```\n\n- run `pip install`\n  ```sh\n  pip install a\n  - b\n  ```\n- then run',
  'formula: with other signs':
    'says: Let $x^2$ be small. It costs \\$5.\n\n$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$\n\n- with\n  $$\n  y=1\n  $$\n- the rest',
  'rule with stars':
    'says: # Cells\n\nA cell is small.\n\n## Parts\n\n- nucleus\n- membrane ==keep==\n\n---\n\n## To do\n\n- [x] read\n- [ ] draw\n- [ ]',
  'rule right under a line':
    'says: # Cells\n\n## A cell is small.\n\n## Parts\n\n- nucleus\n- membrane ==keep==\n\n---\n\n## To do\n\n- [x] read\n- [ ] draw\n- [ ]',
  'line break asked for': 'not as it was: A cell is small.',
  'Arabic: without the vowel signs': 'told at once',
  'letters put together otherwise': 'told at once',
  'straight signs for curly ones': 'told at once',
  'reference link': 'lost: 1',
  'rows sorted, one underlined': 'refused',
  'columns trade places, one underlined': 'refused',
  'break with spaces, plain': 'not as it was: A cell is small.',
  'break with a stroke, plain': 'not as it was: A cell is small.',
  'break with a stroke, underlined': 'not as it was: A cell is small.',
  'break after a sentence, underlined': 'not as it was: A cell is small. It has parts.',
  'list numbered 1. 1. 1.': 'says: 1. a\n2. b',
  'item that is a link':
    'says: - [one](https://a.org/a_(b)?c=1#d)\n- [https://b.org](https://b.org)\n- [https://c.org/x\\_y](https://c.org/x_y)',
  'code by indenting': 'refused',
  'fence not closed': 'refused',
  'history: a year more':
    'says: ## French Revolution\n\n1. 1789: Bastille [p. 31](fairuz-resource:res_1#page=31)\n2. 1791: the king flees\n3. 1793: king **executed**\n4. 1799: Napoleon\n   - coup in November\n\n> Let them eat cake\n>\n> (she never said that)\n\nWhy did it start?? bread prices, debt, ideas\n\n---\n\nask about Robespierre',
  'typed stars made bold, only that': 'not as it was: **Mitose** macht zwei Zellen',
  'pasted Markdown: format it, nothing else':
    'not as it was: # Cells | **Mitosis** makes two cells',
  'brackets as a formula': 'says: Fläche (r^2)\n\n$a+b$\n\nThe end',
  'typed box made one, and a word': 'not as it was: [ ] lesen | [x] schreiben',
  'code: its own backslash taken out': 'not as it was: ```md 1. x - y 21. Januar ```',
  'two spaces: the learner has no break there': 'not as it was: eins zwei',
  'find without backslashes: the line of two that is meant': 'says: 1\\. a\\_c\n\n1\\. a b',
  'typed heading made one, by changes': 'not as it was: # Cells',
  'typed stars made bold, by changes': 'not as it was: **Mitosis** makes two',
};

const asks = new Set<string>();
function ask(name: string, content: Json[], what: Ask): void {
  expect(asks.has(name), name).toBe(false);
  asks.add(name);
  expect.soft(outcomeOf(content, what), name).toBe(OTHERS[name] ?? 'ok');
}

describe('what learners ask of a note', () => {
  it('diagrams, citations, quotes, tables', () => {
    const mer = [
      P('How it goes:'),
      MER('flowchart LR\n  A[Light] --> B[ATP]'),
      P('End ', u('mine')),
    ];
    ask('diagram: a step more', mer, {
      changes: [['  A[Light] --> B[ATP]', '  A[Light] --> B[ATP]\n  B --> C[Sugar]']],
    });
    ask('diagram: all anew, words elsewhere', mer, {
      all: (m) => m.replace('How it goes', 'How it works'),
    });
    ask('diagram: in words instead', mer, {
      changes: [['```mermaid\nflowchart LR\n  A[Light] --> B[ATP]\n```', 'Light makes ATP.']],
    });
    ask('list as a diagram', [UL(LI(P('light')), LI(P('ATP')))], {
      all: '```mermaid\nflowchart LR\n  light --> ATP\n```',
    });
    const men = [
      P('See ', AT(), ' and ', u('page'), ' ', CITE({ label: 'Cells, p. 12' }), '.'),
      P('teh end'),
    ];
    ask('mention and citation: a word beside', men, { changes: [['See', 'Look at']] });
    ask('mention: all anew', men, { all: (m) => m.replace('teh', 'the') + '\n\nMore.' });
    ask('mention taken out', men, { all: (m) => m.replace(/\[My lab\]\([^)]*\) and /, '') });
    ask('citation: other page', men, {
      all: (m) => m.replace(/\[Cells, p\. 12\]\([^)]*\)/, '[p. 14](fairuz-resource:res_1#page=14)'),
    });
    ask('citation moved to another line', men, {
      all: (m) => {
        const c = /\[Cells, p\. 12\]\([^)]*\)/.exec(m)![0];
        return m.replace(' and page ' + c, ' and page').replace('teh end', 'the end ' + c);
      },
    });
    const pas = [
      P('Cells divide ', CITE({ passage: 'cells divide … by mitosis', cropId: null }), ' often.'),
    ];
    ask('citation with a passage: word', pas, { changes: [['often', 'very often']] });
    ask('citation with a passage: all anew', pas, { all: (m) => '# Cells\n\n' + m });
    const ln = [
      P(
        'Read ',
        T('the paper', link('https://a.org/x_(y)'), 'bold'),
        ' or ',
        T('this', link('https://b.org/a?b=1&c=2'), 'underline'),
        ' first.',
      ),
    ];
    ask('link: other address', ln, {
      all: (m) => m.replace('https://b.org/a?b=1&c=2', 'https://c.org/new'),
    });
    ask('link with brackets: a word', ln, { changes: [['first', 'before class']] });
    ask('link: words', ln, { changes: [['the paper', 'this paper']] });
    ask('link taken off', ln, { all: (m) => m.replace(/\[this\]\([^)]*\)/, 'this') });
    ask('link: all anew with a heading', ln, { all: (m) => '## To read\n\n' + m });
    const co = [
      CO('note', P('Do not mix ', u('acid'), ' and water.'), UL(LI(P('goggles')), LI(P('gloves')))),
      P('Then stir.'),
    ];
    ask('callout: another tone', co, { all: (m) => m.replace('**Note:**', '**Warning:**') });
    ask('callout: an item more', co, { changes: [['> - gloves', '> - gloves\n> - a coat']] });
    ask('callout: item more without the sign', co, {
      changes: [['- gloves', '- gloves\n- a coat']],
    });
    ask('callout as text', co, {
      all: 'Do not mix acid and water.\n\n- goggles\n- gloves\n\nThen stir.',
    });
    ask('text as a callout', co, {
      all: (m) => m.replace('Then stir.', '> **Tip:**\n> Then stir.'),
    });
    ask('callout as GitHub has it', co, {
      all: (m) => m.replace('Then stir.', '> [!TIP]\n> Then stir.'),
    });
    ask('callout with its words on one line', co, {
      all: (m) => m.replace('> **Note:**\n> Do not', '> **Note:** Do not'),
    });
    ask('callout in another language', co, {
      all: '> **ملاحظة:** لا تخلط الحمض والماء.\n>\n> - نظارات\n> - قفازات\n\nثم حرّك.',
    });
    const q = [
      Q(P('To be, or ', u('not'), ' to be'), TL(TK(true, P('read')), TK(false, P('learn')))),
      P('Mine.'),
    ];
    ask('box in a quote ticked', q, { changes: [['- [ ] learn', '- [x] learn']] });
    ask('quote as text', q, { all: 'To be, or not to be\n\n- [x] read\n- [ ] learn\n\nMine.' });
    ask('text as a quote', q, { all: (m) => m.replace('Mine.', '> Mine.') });
    ask('lazy quote: sign only on the first line', [Q(P('one'), P('two')), P('x')], {
      all: '> one two\n\nx and y',
    });
    const tb = [
      TAB(
        true,
        ['who', 'what', 'when'],
        ['Lina', [P(u('reads'))], 'Mon'],
        ['Omar', 'writes', 'Fri'],
      ),
    ];
    ask('table: column out', tb, {
      all: '| who | when |\n| --- | --- |\n| Lina | Mon |\n| Omar | Fri |',
    });
    ask('table: columns trade places', tb, {
      all: '| who | when | what |\n| --- | --- | --- |\n| Lina | Mon | reads |\n| Omar | Fri | writes |',
    });
    ask('table: rows sorted', tb, {
      all: '| who | what | when |\n| --- | --- | --- |\n| Omar | writes | Fri |\n| Lina | reads | Mon |',
    });
    ask('table as a list', tb, { all: '- Lina reads on Mon\n- Omar writes on Fri' });
    ask('table: cell emptied', tb, { changes: [['| Omar | writes | Fri |', '| Omar |  | Fri |']] });
    ask('table: aligned columns', tb, {
      all: '| who | what | when |\n|:---|:---:|---:|\n| Lina | reads | Mon |\n| Omar | writes | Sat |',
    });
    ask('table: line under it at once', tb, { all: (m) => m + '\nThat is all.' });
    ask('table: break in a cell as HTML', tb, { changes: [['writes', 'writes<br>and draws']] });
    const no = [TAB(false, ['a', 'b'], ['c', [P('d ', u('mine'))]])];
    ask('table without a head: word', no, { changes: [['| c |', '| see |']] });
    ask('table without a head: row more', no, { all: (m) => m + '\n| e | f |' });
    ask('table without a head: all anew with a line', no, { all: (m) => 'Look:\n\n' + m });
    const tl = [
      TAB(
        true,
        ['step', 'do'],
        ['1', [UL(LI(P('cut')), LI(P('glue')))]],
        ['2', [P('dry'), AREA()]],
      ),
    ];
    ask('table with a list and a picture: row more', tl, { all: (m) => m + '\n| 3 | paint |' });
    ask('table with a list and a picture: other cell', tl, { changes: [['| 1 |', '| one |']] });
    ask('table with a list: made a real list', tl, {
      all: '1. cut, glue\n2. dry\n\n![Biology, p. 5](fairuz-crop:crop_1)\n[p. 5]',
    });
  });

  it('pictures, numbers, signs, code, formulas', () => {
    const pic = [P('Before'), AREA({ caption: 'My cell' }), IMG(), SK(), P('After ', u('mine'))];
    ask('picture: other caption', pic, { all: (m) => m.replace('My cell', 'A plant cell') });
    ask('picture: caption by changes', pic, { changes: [['My cell', 'A plant cell']] });
    ask('picture: gets a caption', pic, {
      all: (m) => m.replace('(fairuz-drawing:drw_1)', '(fairuz-drawing:drw_1)\nFrom the lab'),
    });
    ask('picture: caption with bold', pic, {
      all: (m) => m.replace('My cell', 'My **plant** cell'),
    });
    ask('picture taken out', pic, { changes: [['![cell.png](fairuz-drawing:drw_1)', '']] });
    ask('pictures trade places', pic, {
      all: (m) => {
        const p = m.split('\n\n');
        return [p[0], p[2], p[1], p[3], p[4]].join('\n\n');
      },
    });
    ask('sketch: other caption', pic, { all: (m) => m.replace('[![A cell]', '[![A plant cell]') });
    ask('sketch: linked without its picture', pic, {
      all: (m) => m.replace(/\[!\[A cell\]\([^)]*\)\]/, '[A cell]'),
    });
    ask('sketch and its caption out', pic, {
      changes: [['[![A cell](fairuz-drawing:drw_9)](fairuz-item:whiteboards/whiteboard/pi_1)', '']],
    });
    ask('picture into a list', pic, {
      all: (m) =>
        m
          .replace('Before\n\n', '- Before\n')
          .replace(
            '![Biology, p. 5](fairuz-crop:crop_1)\nMy cell [p. 5]',
            '  ![Biology, p. 5](fairuz-crop:crop_1)\n  My cell [p. 5]',
          ),
    });
    ask(
      'the same picture twice: a word',
      [P('teh A'), IMG({ caption: 'one' }), P('B'), IMG({ caption: 'two' })],
      { all: (m) => m.replace('teh', 'the') },
    );
    ask(
      'the same picture twice: one out',
      [P('A'), IMG({ caption: 'one' }), P('B'), IMG({ caption: 'two' })],
      { all: (m) => m.slice(0, m.lastIndexOf('\n\n')) },
    );
    ask('picture in a line of text', pic, {
      all: (m) =>
        m
          .replace('After mine', 'After mine ![cell.png](fairuz-drawing:drw_1)')
          .replace('\n\n![cell.png](fairuz-drawing:drw_1)', ''),
    });
    const ol = [
      OL(3, LI(P('three ', u('mine'))), LI(P('four')), LI(P('five'))),
      P('Between'),
      OL(6, LI(P('six'))),
    ];
    ask('numbers: item out, renumbered', ol, {
      all: '3. three mine\n4. five\n\nBetween\n\n5. six',
    });
    ask('numbers: item out, not renumbered', ol, {
      all: '3. three mine\n5. five\n\nBetween\n\n6. six',
    });
    ask('numbers: from 1', ol, { all: '1. three mine\n2. four\n3. five\n\nBetween\n\n4. six' });
    ask('numbers: item in the middle', ol, { changes: [['4. four', '4. four\n5. and a half']] });
    ask('numbers as bullets', ol, { all: (m) => m.replace(/^\d+\. /gm, '- ') });
    ask(
      'numbers with what is under them by two spaces',
      [OL(1, LI(P('a'), UL(LI(P('b ', u('mine'))))), LI(P('c')))],
      { all: '1. a\n  - b mine\n2. c\n3. d' },
    );
    ask(
      'numbers with what is under them by four spaces',
      [OL(1, LI(P('a'), UL(LI(P('b ', u('mine'))))), LI(P('c')))],
      { all: '1. a\n    - b mine\n2. c\n3. d' },
    );
    ask(
      'bullets with what is under them by three',
      [UL(LI(P('a'), UL(LI(P('b ', u('mine'))))), LI(P('c')))],
      { all: '- a\n   - b mine\n- c\n- d' },
    );
    ask('bullets with tabs', [UL(LI(P('a'), UL(LI(P('b ', u('mine'))))), LI(P('c')))], {
      all: '- a\n\t- b mine\n- c\n- d',
    });
    ask(
      'boxes with what is under them by four',
      [TL(TK(true, P('a'), UL(LI(P('b ', u('mine'))))), TK(false, P('c')))],
      { all: '- [x] a\n    - b mine\n- [x] c' },
    );
    const lit = [
      P('1. not a list'),
      P('# no heading'),
      P('It costs $5 and $6, a_b_c * d, x < y > z, C:\\temp\\new, a | b, [x] no box, ==no==, ~5'),
      P('teh end'),
    ];
    ask('looks like Markdown: a word', lit, { changes: [['teh end', 'the end']] });
    ask('looks like Markdown: all anew', lit, { all: (m) => m.replace('teh', 'the') });
    ask('looks like Markdown: signs left out', lit, {
      all: (m) => m.replace(/\\(?=[^\w\s])/g, '').replace('teh', 'the'),
    });
    ask('looks like Markdown: word in that line', lit, { changes: [['It costs', 'This costs']] });
    ask('looks like Markdown: named as seen', lit, {
      changes: [['1. not a list', '1. still not a list']],
    });
    const code = [
      CODE('py', 'def f(x):\n\n    # - [ ] todo\n    return x\n\n1. no list'),
      UL(LI(P('run ', T('pip install', 'code')), CODE('sh', 'pip install a\n- b')), LI(P('then'))),
    ];
    ask('code: a line', code, { changes: [['    return x', '    return x + 1']] });
    ask('code: a line in a list', code, { changes: [['pip install a', 'pip install a b']] });
    ask('code: with other signs', code, {
      all: (m) =>
        m
          .replace('```py', '~~~py')
          .replace(/no list\n```/, 'no list\n~~~')
          .replace('then', 'then run'),
    });
    ask('code: other language', code, { all: (m) => m.replace('```py', '```python') });
    ask('code explained', code, { all: (m) => m.replace('```py', 'This gives x back:\n\n```py') });
    ask('code as text', code, {
      all: '`f` gives back what it gets.\n\n- run `pip install`\n  ```sh\n  pip install a\n  - b\n  ```\n- then',
    });
    ask('code in a line changed', code, { changes: [['`pip install`', '`uv add`']] });
    ask('text as code', [P('print(1)'), P('ok')], { all: '```py\nprint(1)\n```\n\nok' });
    const f = [
      P('Let ', M('x^2'), ' be ', u('small'), '. It costs $5.'),
      BM('\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}'),
      UL(LI(P('with'), BM('y=1')), LI(P('teh rest'))),
    ];
    ask('formula: a line', f, { changes: [['c &= d', 'c &= d + 1']] });
    ask('formula: in a line', f, { changes: [['$x^2$', '$x^3$']] });
    ask('formula: with other signs', f, {
      all: (m) =>
        m
          .replace('$x^2$', '\\(x^2\\)')
          .replace('$$\n\\begin', '\\[\n\\begin')
          .replace('\\end{aligned}\n$$', '\\end{aligned}\n\\]')
          .replace('teh', 'the'),
    });
    ask('formula: from a line to its own', f, {
      all: (m) => m.replace('Let $x^2$ be', 'Let\n\n$$\nx^2\n$$\n\nbe'),
    });
    ask('formula: in a list', f, { changes: [['y=1', 'y=2']] });
    ask('formula: word beside', f, { changes: [['teh rest', 'the rest']] });
    ask('formula with a price', f, { changes: [['It costs \\$5', 'It costs \\$6 or $n$']] });
  });

  it('asks for all of a note', () => {
    const s = [
      H(1, 'Cells'),
      P('A cell is ', u('small'), '.'),
      H(2, 'Parts'),
      UL(LI(P('nucleus')), LI(P('membrane ', T('keep', 'highlight')))),
      HR,
      H(2, 'To do'),
      TL(TK(true, P('read')), TK(false, P('draw')), TK(false, P())),
    ];
    ask('sections trade places', s, {
      all: '# Cells\n\nA cell is small.\n\n## To do\n\n- [x] read\n- [ ] draw\n- [ ] \n\n---\n\n## Parts\n\n- nucleus\n- membrane ==keep==',
    });
    ask('headings a level down', s, { all: (m) => m.replace(/^#/gm, '##') });
    ask('heading as bold text', s, { all: (m) => m.replace('## Parts', '**Parts**') });
    ask('heading of level 4', s, { all: (m) => m.replace('## Parts', '#### Parts') });
    ask('rule out', s, { changes: [['---', '']] });
    ask('rule with stars', s, { all: (m) => m.replace('\n---\n', '\n***\n') });
    ask('rule right under a line', s, {
      all: (m) => m.replace('A cell is small.\n', 'A cell is small.\n---\n'),
    });
    ask('summary on top', s, {
      all: (m) =>
        m.replace('# Cells\n', '# Cells\n\n> **Tip:**\n> Cells are small and have parts.\n'),
    });
    ask('done boxes out', s, { changes: [['- [x] read\n', '']] });
    ask('all boxes ticked', s, { all: (m) => m.replace(/\[ \]/g, '[x]') });
    ask('all boxes off', s, { all: (m) => m.replace(/\[x\]/g, '[ ]') });
    ask('boxes as bullets', s, { all: (m) => m.replace(/\[[x ]\] /g, '') });
    ask('bullets as boxes', s, {
      all: (m) => m.replace('- nucleus', '- [ ] nucleus').replace('- membrane', '- [ ] membrane'),
    });
    ask('empty box out', s, { all: (m) => m.replace(/\n- \[ \]\s*$/, '') });
    ask('table of contents', s, { all: (m) => '- Cells\n  - Parts\n  - To do\n\n' + m });
    ask('bold key words', s, {
      changes: [
        ['nucleus', '**nucleus**'],
        ['A cell', 'A **cell**'],
      ],
    });
    ask('highlight off', s, { all: (m) => m.replace(/==/g, '') });
    ask('underline asked for, as HTML', s, { changes: [['nucleus', '<u>nucleus</u>']] });
    ask('line break asked for', s, { changes: [['A cell is small.', 'A cell  \nis small.']] });
    ask(
      'broken by hand, a line begins with a number',
      [P('It was ', u('founded'), ' in 1995 by two people.')],
      { all: 'It was founded in\n1995. Two people did it.' },
    );
    ask(
      'broken by hand, a line begins with a dash',
      [P('It was ', u('founded'), ' in 1995 by two people.')],
      { all: 'It was founded in 1995\n- by two people\nand a dog.' },
    );
    ask(
      'broken by hand, long text',
      [
        P('One two three four five six seven eight ', u('nine'), ' ten.'),
        UL(LI(P('one two three four five'))),
      ],
      {
        all: 'One two three four five\nsix seven eight nine ten\neleven.\n\n- one two three\n  four five six',
      },
    );
    const w = [P('The cel is small. A cel has parts. Every ', T('cel', 'bold'), ' divides.')];
    ask('the same word everywhere', w, {
      changes: [
        ['The cel is', 'The cell is'],
        ['A cel has', 'A cell has'],
        ['**cel**', '**cell**'],
      ],
    });
    ask('several places in one line, all', w, { all: (m) => m.replace(/cel/g, 'cell') });
    ask('one change on top of another', w, {
      changes: [
        ['The cel is small', 'The cell is tiny'],
        ['cell is tiny', 'cell is very tiny'],
      ],
    });
    ask('letters in the middle of a word', [P('photosyn', T('thesis', 'bold'), ' ', u('works'))], {
      changes: [['photosyn', 'Photosyn']],
    });
    const ar = [P('الخلية ', u('صغيرة'), ' جدًا (cell) 3.'), UL(LI(P('نواة DNA')), LI(P('غشاء')))];
    ask('Arabic: a word', ar, { changes: [['جدًا', 'للغاية']] });
    ask('Arabic: item more', ar, { changes: [['- غشاء', '- غشاء\n- هيولى']] });
    ask('Arabic: into English', ar, {
      all: 'The cell is very small (cell) 3.\n\n- nucleus DNA\n- membrane',
    });
    ask('Arabic: without the vowel signs', ar, { changes: [['جدا', 'للغاية']] });
    const em = [P('👩‍🔬 mix 🧪 ', u('slowly 🐢'), ' é'), P('細胞は', T('小さい', 'bold'), 'です。')];
    ask('emoji: a word', em, { changes: [['mix', 'stir']] });
    ask('emoji: one other', em, { all: (m) => m.replace('🧪', '⚗️') });
    ask('Japanese: a word', em, { changes: [['です', 'である']] });
    ask('Japanese: bold off', em, { all: (m) => m.replace(/\*\*/g, '') });
    ask('letters put together otherwise', [P('caf\u0065\u0301 teh')], {
      changes: [['caf\u00e9 teh', 'café the']],
    });
    ask('straight signs for curly ones', [P('It’s “mine”')], {
      changes: [['It\'s "mine"', "It's ours"]],
    });
    ask('a space that does not break', [P('10\u00a0km ', u('far'))], {
      changes: [['10 km', '12 km']],
    });
    ask('no words left', [P('only this')], { changes: [['only this', '']] });
    ask('one sketch alone gets words', [SK()], { all: (m) => m + '\n\nA cell with its nucleus.' });
    ask(
      'deep: a box in a callout in a list',
      [
        UL(
          LI(P('one'), CO('tip', TL(TK(false, P('a ', u('mine'))), TK(true, P('b'))))),
          LI(P('two')),
        ),
      ],
      { changes: [['- [ ] a mine', '- [x] a mine']] },
    );
    ask(
      'deep: item more after it',
      [
        UL(
          LI(P('one'), CO('tip', TL(TK(false, P('a ', u('mine'))), TK(true, P('b'))))),
          LI(P('two')),
        ),
      ],
      { all: (m) => m + '\n- three' },
    );
    ask(
      'heading in an item: item more',
      [UL(LI(P('one'), H(3, 'in it ', u('mine'))), LI(P('two')))],
      { all: (m) => m + '\n- three' },
    );
    ask(
      'table in an item: item more',
      [UL(LI(P('one'), TAB(true, ['a', 'b'], ['c', [P(u('d'))]])), LI(P('two')))],
      { all: (m) => m + '\n- three' },
    );
    ask(
      'table in an item: a cell',
      [UL(LI(P('one'), TAB(true, ['a', 'b'], ['c', [P(u('d'))]])), LI(P('two')))],
      { changes: [['| c |', '| see |']] },
    );
    ask('rule in an item: item more', [UL(LI(P('one'), HR, P('more ', u('mine'))), LI(P('two')))], {
      all: (m) => m + '\n- three',
    });
    ask('footnote', [P('Cells divide ', u('often'), '.')], {
      all: 'Cells divide often.[^1]\n\n[^1]: Biology, p. 12',
    });
    ask('reference link', [P('Cells divide ', u('often'), '.')], {
      all: 'Cells divide often, see [here][1].\n\n[1]: https://a.org/x',
    });
    ask('HTML details', [P('Cells divide ', u('often'), '.')], {
      all: '<details>\n<summary>More</summary>\n\nCells divide often.\n\n</details>',
    });
    ask('lines with a break', [P('Roses are red', BR, 'violets are ', u('blue')), P('x')], {
      changes: [['violets are blue', 'violets are not blue']],
    });
    ask(
      'lines with a break, as bullets',
      [P('Roses are red', BR, 'violets are ', u('blue')), P('x')],
      { all: '- Roses are red\n- violets are blue\n\nx' },
    );
    ask('two lists joined', [UL(LI(P('a'))), P('and'), UL(LI(P('b ', u('mine'))))], {
      all: '- a\n- b mine',
    });
    ask('a list cut in two', [UL(LI(P('a')), LI(P('b ', u('mine'))), LI(P('c')))], {
      all: '- a\n\nThen:\n\n- b mine\n- c',
    });
    ask('two of the same line, one out', [UL(LI(P('a')), LI(P('b')), LI(P('a')))], {
      all: '- a\n- b',
    });
    ask('dates as a list sorted', [P('Fri: essay'), P('Mon: ', u('exam')), P('Wed: lab')], {
      all: '- Mon: exam\n- Wed: lab\n- Fri: essay',
    });
  });

  it('tables and breaks', () => {
    const t3 = (x: string | Json[]) => [
      TAB(true, ['who', 'what'], ['Lina', x], ['Omar', 'writes'], ['Adam', 'draws']),
    ];
    const sorted =
      '| who | what |\n| --- | --- |\n| Adam | draws |\n| Lina | reads |\n| Omar | writes |';
    ask('rows sorted, plain', t3('reads'), { all: sorted });
    ask('rows sorted, one underlined', t3([P(u('reads'))]), { all: sorted });
    ask('rows sorted, one bold', t3([P(T('reads', 'bold'))]), {
      all: sorted.replace('reads', '**reads**'),
    });
    ask(
      'two rows trade places, plain',
      [TAB(true, ['who', 'what'], ['Lina', 'reads'], ['Omar', 'writes'])],
      { all: '| who | what |\n| --- | --- |\n| Omar | writes |\n| Lina | reads |' },
    );
    ask('columns trade places, plain', t3('reads'), {
      all: '| what | who |\n| --- | --- |\n| reads | Lina |\n| writes | Omar |\n| draws | Adam |',
    });
    ask('columns trade places, one underlined', t3([P(u('reads'))]), {
      all: '| what | who |\n| --- | --- |\n| reads | Lina |\n| writes | Omar |\n| draws | Adam |',
    });
    ask('code language, plain', [CODE('py', 'x = 1')], { all: '```python\nx = 1\n```' });
    ask('code language by changes', [P('See'), CODE('py', 'x = 1')], {
      changes: [['```py', '```python']],
    });
    ask('code language given', [CODE(null, 'x = 1')], { all: '```python\nx = 1\n```' });
    ask('code language, list in it', [CODE('py', '1. no list')], {
      all: '```python\n1. no list\n```',
    });
    ask('break with spaces, plain', [P('A cell is small.')], {
      changes: [['A cell is small.', 'A cell  \nis small.']],
    });
    ask('break with a stroke, plain', [P('A cell is small.')], {
      changes: [['A cell is small.', 'A cell\\\nis small.']],
    });
    ask('break with a stroke, underlined', [P('A cell is ', u('small'), '.')], {
      changes: [['A cell is small.', 'A cell\\\nis small.']],
    });
    ask('break after a sentence, underlined', [P('A cell is ', u('small'), '. It has parts.')], {
      all: 'A cell is small.\\\nIt has parts.',
    });
    ask('a line under another, as a break', [P('Red'), P('Blue')], { all: 'Red\\\nBlue' });
    ask('caption with a formula', [IMG({ caption: 'force' })], {
      all: '![cell.png](fairuz-drawing:drw_1)\nforce $F$',
    });
    ask('list numbered 1. 1. 1.', [UL(LI(P('a')), LI(P('b')))], { all: '1. a\n1. b' });
    ask('a year at the start of an item', [UL(LI(P('born 1815')), LI(P('died')))], {
      all: '- 1815. Born\n- 1852. Died',
    });
    ask('a year at the start of a line', [P('born 1815'), P('died 1852')], {
      all: '1815. Born\n\n1852. Died',
    });
    ask('a dash at the start of a line of a verse', [P('Roses', BR, 'red')], {
      all: 'Roses\\\n- red',
    });
    ask('a dialogue with dashes', [P('Hello, he said.')], { all: '– Hello, he said.\n\n— Hi.' });
    ask('temperatures with a minus', [P('It is cold: 5 degrees below')], {
      all: 'It is cold:\n-5 degrees',
    });
    ask('a bracket at the start of an item', [UL(LI(P('one')), LI(P('two')))], {
      all: '- [a] one\n- [b] two',
    });
    ask('item with a formula first', [UL(LI(P('one')), LI(P('two')))], {
      all: '- $x$ is one\n- `y` is two\n- **three**',
    });
    ask('item that is a link', [UL(LI(P('one')))], {
      all: '- [one](https://a.org/a_(b)?c=1#d)\n- <https://b.org>\n- https://c.org/x_y',
    });
    ask('item with a citation with a passage', [UL(LI(P('one')))], {
      all: '- one [p. 3](fairuz-resource:res_1#page=3 "cells (small) … end")',
    });
    ask('item in two lines by hand', [UL(LI(P('one two three')))], {
      all: '- one\n  two three four\n- five',
    });
    ask('nested in one line', [UL(LI(P('one')))], { all: '- - one\n  - two' });
    ask('quote in an item', [UL(LI(P('one')))], { all: '- one\n  > - said\n  > - done' });
    ask('code with fences in it', [P('x')], { all: '````md\n```py\n- a\n```\n````\n\nx' });
    ask('code by indenting', [P('Run this')], { all: 'Run this:\n\n    pip install a\n\nand go.' });
    ask('fence not closed', [P('Run this')], { all: 'Run this:\n\n```sh\npip install a\n- b' });
    ask('fence in an item, further out', [UL(LI(P('run')), LI(P('go')))], {
      all: '- run\n```sh\npip install a\n```\n- go',
    });
    ask('formula in an item', [UL(LI(P('a')), LI(P('b')))], {
      all: '- a\n  $$\n  - x + 1\n  $$\n- b',
    });
    ask('formula in an item, one line', [UL(LI(P('a')), LI(P('b')))], {
      all: '- a: $$x = 1$$\n- b',
    });
    ask(
      'long numbers of a list',
      [OL(9, LI(P('nine')), LI(P('ten'), UL(LI(P('sub ', u('mine'))))))],
      { all: '9. nine\n10. ten\n    - sub mine\n11. eleven' },
    );
  });

  it('ordinary notes', () => {
    const voc = [
      H(1, 'Spanish, unit 4'),
      P('Learn by ', u('Thursday'), '!'),
      TAB(
        true,
        ['Spanish', 'English'],
        ['la llave', 'key'],
        ['el coche', 'car'],
        ['la ventana', [P(T('window', 'highlight'))]],
      ),
      P('ser = permanent, estar = for now'),
      UL(LI(P('soy alto')), LI(P('estoy canzado'))),
    ];
    const vt =
      '| Spanish | English |\n| --- | --- |\n| la llave | key |\n| el coche | car |\n| la ventana | ==window== |';
    ask('vocabulary: spelling', voc, { changes: [['estoy canzado', 'estoy cansado']] });
    ask('vocabulary: two words more', voc, {
      changes: [
        [
          '| la ventana | ==window== |',
          '| la ventana | ==window== |\n| la mesa | table |\n| la silla | chair |',
        ],
      ],
    });
    ask('vocabulary: sort by A–Z', voc, {
      changes: [
        [
          vt,
          '| Spanish | English |\n| --- | --- |\n| el coche | car |\n| la llave | key |\n| la ventana | ==window== |',
        ],
      ],
    });
    ask('vocabulary: a column of examples', voc, {
      changes: [
        [
          vt,
          '| Spanish | English | Example |\n| --- | --- | --- |\n| la llave | key | Busco la llave. |\n| el coche | car | El coche es rojo. |\n| la ventana | ==window== | Abre la ventana. |',
        ],
      ],
    });
    ask('vocabulary: as a list', voc, {
      changes: [[vt, '- la llave: key\n- el coche: car\n- la ventana: ==window==']],
    });
    ask('vocabulary: explain ser and estar', voc, {
      changes: [
        [
          'ser = permanent, estar = for now',
          'ser = permanent, estar = for now. *Soy alto* is about who you are, *estoy cansado* about today.',
        ],
      ],
    });
    ask('vocabulary: English first', voc, {
      changes: [
        [
          vt,
          '| English | Spanish |\n| --- | --- |\n| key | la llave |\n| car | el coche |\n| ==window== | la ventana |',
        ],
      ],
    });
    ask('vocabulary: shorter', voc, {
      all:
        '# Spanish, unit 4\n\nLearn by Thursday!\n\n' +
        vt +
        '\n\n- ser: permanent (soy alto)\n- estar: for now (estoy cansado)',
    });
    ask('vocabulary: in French', voc, {
      all: '# Espagnol, unité 4\n\nÀ apprendre pour jeudi !\n\n| Espagnol | Français |\n| --- | --- |\n| la llave | la clé |\n| el coche | la voiture |\n| la ventana | ==la fenêtre== |\n\nser = permanent, estar = pour le moment\n\n- soy alto\n- estoy cansado',
    });
    const his = [
      H(2, 'French Revolution'),
      OL(
        1,
        LI(P('1789: Bastille ', CITE({ pageNum: 31 }))),
        LI(P('1793: king ', T('executed', 'bold'))),
        LI(P('1799: Napoleon'), UL(LI(P('coup in ', u('November'))))),
      ),
      Q(P('Let them eat cake'), P('(she never said that)')),
      P('Why did it start?? bread prices, debt, ideas'),
      HR,
      P('ask about Robespierre'),
    ];
    const hi =
      '1. 1789: Bastille [p. 31](fairuz-resource:res_1#page=31)\n2. 1793: king **executed**\n3. 1799: Napoleon\n   - coup in November';
    ask('history: a year more', his, {
      changes: [
        ['2. 1793: king **executed**', '2. 1791: the king flees\n3. 1793: king **executed**'],
      ],
    });
    ask('history: as a table', his, {
      changes: [
        [
          hi,
          '| Year | What |\n| --- | --- |\n| 1789 | Bastille [p. 31](fairuz-resource:res_1#page=31) |\n| 1793 | king **executed** |\n| 1799 | Napoleon, coup in November |',
        ],
      ],
    });
    ask('history: full sentences', his, {
      all: '## French Revolution\n\n1. In 1789 people stormed the Bastille [p. 31](fairuz-resource:res_1#page=31).\n2. In 1793 the king was **executed**.\n3. In 1799 Napoleon took power.\n   - It was a coup in November.\n\n> Let them eat cake\n>\n> (she never said that)\n\nIt started because of bread prices, debt and new ideas.\n\n---\n\nask about Robespierre',
    });
    ask('history: causes as a list', his, {
      changes: [
        [
          'Why did it start?? bread prices, debt, ideas',
          'Why did it start?\n\n- bread prices\n- debt\n- ideas',
        ],
      ],
    });
    ask('history: the last question answered', his, {
      changes: [
        [
          'ask about Robespierre',
          '**Robespierre** led the Terror (1793–94) and was executed himself in July 1794.',
        ],
      ],
    });
    ask('history: quote out', his, {
      changes: [['> Let them eat cake\n>\n> (she never said that)', '']],
    });
    ask('history: in Arabic', his, {
      all: '## الثورة الفرنسية\n\n1. 1789: الباستيل [p. 31](fairuz-resource:res_1#page=31)\n2. 1793: **إعدام** الملك\n3. 1799: نابليون\n   - انقلاب في نوفمبر\n\n> دعهم يأكلون الكعك\n>\n> (لم تقل ذلك قط)\n\nلماذا بدأت؟ أسعار الخبز والديون والأفكار\n\n---\n\nاسأل عن روبسبيير',
    });
    ask('history: a summary on top', his, {
      changes: [
        [
          '## French Revolution',
          '## French Revolution\n\nIn ten years France went from a king to Napoleon.',
        ],
      ],
    });
    ask('history: questions to test me', his, {
      all: (m) =>
        m + '\n\n## Test yourself\n\n1. What happened in 1789?\n2. Who took power in 1799?',
    });
    const lab = [
      H(1, 'Titration'),
      P('Goal: find ', M('c_{HCl}'), '.'),
      TL(
        TK(true, P('rinse the burette')),
        TK(true, P('fill it with NaOH')),
        TK(false, P('add 3 drops of ', T('phenolphtalein', 'italic'))),
        TK(false, P('titrate until ', u('light'), ' pink')),
      ),
      BM('c_1 V_1 = c_2 V_2'),
      IMG({ caption: 'our setup' }),
      CO('warning', P('NaOH burns. Goggles!')),
      TAB(true, ['try', 'V (ml)'], ['1', '12.4'], ['2', '12.1']),
    ];
    ask('lab: spelling', lab, { changes: [['*phenolphtalein*', '*phenolphthalein*']] });
    ask('lab: tick the third', lab, { changes: [['- [ ] add 3 drops', '- [x] add 3 drops']] });
    ask('lab: tick all', lab, { all: (m) => m.replace(/\[ \]/g, '[x]') });
    ask('lab: a step more', lab, {
      changes: [
        ['- [ ] titrate until light pink', '- [ ] titrate until light pink\n- [ ] read the volume'],
      ],
    });
    ask('lab: a result more', lab, { changes: [['| 2 | 12.1 |', '| 2 | 12.1 |\n| 3 | 12.2 |']] });
    ask('lab: mean', lab, { all: (m) => m + '\n\nMean of both: $\\bar V = 12.25$ ml' });
    ask('lab: steps with numbers', lab, {
      all: (m) =>
        m
          .replace('- [x] rinse', '1. rinse')
          .replace('- [x] fill', '2. fill')
          .replace('- [ ] add', '3. add')
          .replace('- [ ] titrate', '4. titrate'),
    });
    ask('lab: explain the formula', lab, {
      changes: [
        [
          '$$\nc_1 V_1 = c_2 V_2\n$$',
          '$$\nc_1 V_1 = c_2 V_2\n$$\n\nThe amount of acid equals the amount of base.',
        ],
      ],
    });
    ask('lab: warning above', lab, {
      all: (m) => {
        const p = m.split('\n\n');
        const w = p.splice(5, 1);
        return [p[0], ...w, ...p.slice(1)].join('\n\n');
      },
    });
    ask('lab: caption', lab, { changes: [['our setup', 'our setup, burette on the left']] });
    ask('lab: unticked out', lab, {
      changes: [['- [ ] add 3 drops of *phenolphtalein*\n- [ ] titrate until light pink', '']],
    });
    const lec = [
      H(1, 'Lecture 7 – graphs'),
      P('A graph has ', T('vertices', 'bold'), ' and ', T('edges', 'bold'), '. See ', AT(), '.'),
      H(2, 'BFS'),
      CODE('py', 'q = [s]\nwhile q:\n    v = q.pop(0)\n    for w in g[v]:\n        q.append(w)'),
      P('runs in ', M('O(V+E)'), ', not sure why'),
      UL(
        LI(P('uses a queue')),
        LI(P('finds shortest paths ', u('without weights'))),
        LI(P('bug: visits twice!')),
      ),
      SK(),
      P('TODO dfs'),
    ];
    ask('lecture: fix the code', lec, {
      changes: [
        [
          'q = [s]\nwhile q:\n    v = q.pop(0)\n    for w in g[v]:\n        q.append(w)',
          'q, seen = [s], {s}\nwhile q:\n    v = q.pop(0)\n    for w in g[v]:\n        if w not in seen:\n            seen.add(w)\n            q.append(w)',
        ],
      ],
    });
    ask('lecture: one line of the code', lec, {
      changes: [['    v = q.pop(0)', '    v = q.popleft()']],
    });
    ask('lecture: why', lec, {
      changes: [
        [
          'runs in $O(V+E)$, not sure why',
          'runs in $O(V+E)$: each vertex is taken out once, and each edge looked at once or twice',
        ],
      ],
    });
    ask('lecture: dfs', lec, {
      changes: [
        [
          'TODO dfs',
          '## DFS\n\nThe same with a stack:\n\n```py\ndef dfs(v):\n    seen.add(v)\n    for w in g[v]:\n        if w not in seen:\n            dfs(w)\n```',
        ],
      ],
    });
    ask('lecture: bug line out', lec, { changes: [['- bug: visits twice!', '']] });
    ask('lecture: shorter', lec, {
      all: '# Lecture 7 – graphs\n\n**Vertices** and **edges**, see [My lab](fairuz-ref:note/np_1).\n\n## BFS\n\n```py\nq = [s]\nwhile q:\n    v = q.pop(0)\n    for w in g[v]:\n        q.append(w)\n```\n\n$O(V+E)$, with a queue. Shortest paths without weights.\n\n[![A cell](fairuz-drawing:drw_9)](fairuz-item:whiteboards/whiteboard/pi_1)\n\nTODO dfs',
    });
    ask('lecture: comments in the code', lec, { changes: [['q = [s]', 'q = [s]  # start']] });
    ask('lecture: Java', lec, {
      changes: [
        [
          '```py\nq = [s]\nwhile q:\n    v = q.pop(0)\n    for w in g[v]:\n        q.append(w)\n```',
          '```java\nQueue<Integer> q = new ArrayDeque<>(List.of(s));\nwhile (!q.isEmpty()) {\n    int v = q.poll();\n    q.addAll(g.get(v));\n}\n```',
        ],
      ],
    });
    ask('lecture: sketch above the code', lec, {
      all: (m) => {
        const p = m.split('\n\n');
        const i = p.findIndex((x) => x.startsWith('[!['));
        const s = p.splice(i, 1);
        p.splice(3, 0, ...s);
        return p.join('\n\n');
      },
    });
    ask('lecture: terms in Arabic beside', lec, {
      changes: [['**vertices** and **edges**', '**vertices** (رؤوس) and **edges** (أضلاع)']],
    });
  });

  it('dates and numbers', () => {
    const de = [
      H(1, 'Französische Revolution'),
      P('14. Juli 1789: Sturm auf die Bastille'),
      P('21. Januar 1793: König hingerichtet'),
      P('9. November 1799: ', u('Napoleon')),
      P('Teh end'),
    ];
    ask('German dates: spelling elsewhere, backslashes kept', de, {
      all: (m) => m.replace('Teh', 'The'),
    });
    ask('German dates: spelling elsewhere, backslashes left out', de, {
      all: (m) => m.replace('Teh', 'The').replace(/\\/g, ''),
    });
    ask('German dates: a line more', de, {
      changes: [
        ['9\\. November 1799: Napoleon', '9. November 1799: Napoleon\n\n2. Dezember 1804: Kaiser'],
      ],
    });
    ask('German dates: one line named, its backslash left out', de, {
      changes: [
        ['21\\. Januar 1793: König hingerichtet', '21. Januar 1793: Ludwig XVI. hingerichtet'],
      ],
    });
    ask('German dates: as bullets', de, {
      all: '# Französische Revolution\n\n- 14. Juli 1789: Sturm auf die Bastille\n- 21. Januar 1793: König hingerichtet\n- 9. November 1799: Napoleon\n\nThe end',
    });
    ask('German dates: lines right under each other', de, {
      all: '# Französische Revolution\n\n14. Juli 1789: Sturm auf die Bastille\n21. Januar 1793: König hingerichtet\n9. November 1799: Napoleon\n\nThe end',
    });
    const br = [P('14. Juli 1789: Bastille', BR, '21. Januar 1793: König'), P('Teh end')];
    ask('German dates with breaks, backslashes left out', br, {
      all: (m) => m.replace(/\\\./g, '.').replace('Teh', 'The'),
    });
    ask(
      'German dates in a list, backslashes left out',
      [UL(LI(P('14. Juli 1789')), LI(P('21. Januar 1793'))), P('Teh end')],
      { all: (m) => m.replace(/\\/g, '').replace('Teh', 'The') },
    );
    ask('years: written as a timeline', [P('born 1815'), P('programs 1843'), P('died 1852')], {
      all: '1815. Born\n1843. Programs\n1852. Died',
    });
    ask('years: the learner typed them so', [P('1815. born'), P('1852. died'), P('teh end')], {
      all: (m) => m.replace(/\\/g, '').replace('teh', 'the'),
    });
    ask('numbers of exercises', [P('3. done'), P('7. hard'), P('12. ask Omar'), P('teh end')], {
      all: (m) => m.replace(/\\/g, '').replace('teh', 'the'),
    });
    ask('numbers of exercises, one line more', [P('3. done'), P('7. hard'), P('12. ask Omar')], {
      all: '3. done\n7. hard\n12. ask Omar\n15. easy',
    });
    ask('list with gaps from the tutor', [UL(LI(P('ex 3 done')), LI(P('ex 7 hard')))], {
      all: '3. done\n7. hard',
    });
    ask(
      'other signs left out: a star, a dash, a hash',
      [
        P('* note this'),
        P('- 5 degrees'),
        P('#1 rule'),
        P('+ more'),
        P('> 5 people'),
        P('teh end'),
      ],
      { all: (m) => m.replace(/\\/g, '').replace('teh', 'the') },
    );
  });

  it('signs that they typed', () => {
    const end = P('Teh end');
    const fix = (m: string) => m.replace('Teh', 'The');
    const bareOf = (m: string) => fix(m).replace(/\\(?=[^\w\s])/g, '');
    ask('real and typed, the same words: rightly', [P('- 5 Grad'), UL(LI(P('5 Grad'))), end], {
      all: fix,
    });
    ask(
      'real and typed, the same words: backslashes left out',
      [P('- 5 Grad'), UL(LI(P('5 Grad'))), end],
      { all: bareOf },
    );
    ask('real and typed, trade places', [P('- 5 Grad'), P('x'), UL(LI(P('5 Grad'))), end], {
      all: '- 5 Grad\n\nx\n\n\\- 5 Grad\n\nThe end',
    });
    ask('typed stars made bold, and a word', [P('**Mitose** macht zwei Zellen'), end], {
      all: '**Mitose** macht zwei Zellen\n\nThe end',
    });
    ask('typed stars made bold, only that', [P('**Mitose** macht zwei Zellen'), end], {
      all: '**Mitose** macht zwei Zellen\n\nTeh end',
    });
    ask('typed formula made one, and a word', [P('Es gilt $x^2$.'), end], {
      all: 'Es gilt $x^2$.\n\nThe end',
    });
    const md = [
      P('# Cells'),
      P('**Mitosis** makes two cells'),
      P('- one'),
      P('- two'),
      P('1. first'),
      P('2. second'),
      end,
    ];
    ask('pasted Markdown: format it, nothing else', md, {
      all: '# Cells\n\n**Mitosis** makes two cells\n\n- one\n- two\n\n1. first\n2. second\n\nTeh end',
    });
    ask('pasted Markdown: format it, a word as well', md, {
      all: '# Cells\n\n**Mitosis** makes two cells\n\n- one\n- two\n\n1. first\n2. second\n\nThe end',
    });
    ask('brackets as a formula', [P('Fläche (r^2)'), P('(a+b)'), end], {
      all: 'Fläche (r^2)\n\n\\(a+b\\)\n\nThe end',
    });
    ask('typed box made one, and a word', [P('[ ] lesen'), P('[x] schreiben'), end], {
      all: '- [ ] lesen\n- [x] schreiben\n\nThe end',
    });
    ask('typed page made a citation', [P('siehe [p. 5]'), end], {
      all: 'siehe [p. 5](fairuz-resource:res_1#page=5)\n\nThe end',
    });
    ask('typed page left as it is', [P('siehe [p. 5]'), end], { all: 'siehe [p. 5]\n\nThe end' });
    const tb = [TAB(true, ['P', 'was'], ['P(A|B)', 'teh'], ['a_b', '$5']), end];
    ask('table: backslashes left out', tb, { all: bareOf });
    ask('table: backslashes left out, a cell changed in that row', tb, {
      all: (m) => bareOf(m).replace('| teh |', '| gegeben B |'),
    });
    ask('table: backslashes left out, a column more', tb, {
      all: '| P | was | neu |\n| --- | --- | --- |\n| P(A|B) | teh | 1 |\n| a_b | $5 | 2 |\n\nThe end',
    });
    ask('table: backslashes left out, rows sorted', tb, {
      all: '| P | was |\n| --- | --- |\n| a_b | $5 |\n| P(A|B) | teh |\n\nThe end',
    });
    const co = [CODE('md', '1. x\n\\* y\n21. Januar'), P('21. Januar'), P('* y'), end];
    ask('code with the same lines: backslashes left out', co, {
      all: (m) =>
        fix(m).replace('\n21\\. Januar', '\n21. Januar').replace('\n\\* y\n\nThe', '\n* y\n\nThe'),
    });
    ask('code: its own backslash taken out', co, {
      all: (m) => m.replace('\\* y\n21. Januar\n```', '* y\n21. Januar\n```'),
    });
    ask('code: lines changed that stand outside as well', co, {
      all: (m) => m.replace('1. x', '2. x').replace('21. Januar\n```', '22. Januar\n```'),
    });
    const f = [
      BM('a \\\\\nb \\{1\\}'),
      P('{1} * 2'),
      P('Es gilt ', M('\\{a\\}'), ' und {a} * b'),
      end,
    ];
    ask('formulas with backslashes', f, {
      all: (m) => fix(m).replace('\\{1} \\*', '{1} *').replace('{a} \\*', '{a} *'),
    });
    ask('formula: a sign with a backslash taken out', f, {
      all: (m) => m.replace('\\{1\\}', '\\left(1\\right)'),
    });
    const ar = [
      P('14. يوليو 1789: الباستيل'),
      P('21. يناير 1793: ', u('الملك')),
      P('٣. فصل'),
      P('- خمس درجات'),
      P('teh نهاية'),
    ];
    ask('Arabic dates: backslashes left out', ar, {
      all: (m) => m.replace(/\\/g, '').replace('teh', 'the'),
    });
    ask('Arabic dates: one changed', ar, {
      all: (m) => m.replace(/\\/g, '').replace('الباستيل', 'سقوط الباستيل'),
    });
    ask('Arabic dates: into German', ar, {
      all: '14. Juli 1789: Bastille\n\n21. Januar 1793: der König\n\n3. Kapitel\n\n- fünf Grad\n\ndas Ende',
    });
    ask('dates: one more in the middle', [P('14. Juli 1789'), P('9. November 1799'), end], {
      all: '14. Juli 1789\n\n21. Januar 1793\n\n9. November 1799\n\nThe end',
    });
    ask('dates: one gets another day', [P('14. Juli 1789'), P('20. Januar 1793'), end], {
      all: '14. Juli 1789\n\n21. Januar 1793\n\nThe end',
    });
    ask('dates: sorted', [P('9. November 1799'), P('14. Juli 1789'), P('21. Januar 1793'), end], {
      all: '14. Juli 1789\n\n21. Januar 1793\n\n9. November 1799\n\nThe end',
    });
    ask('dates: in a real list of the note', [OL(1, LI(P('14. Juli')), LI(P('21. Januar'))), end], {
      all: '1. 14. Juli\n2. 21. Januar\n3. 9. November\n\nThe end',
    });
    ask(
      'numbers of a real list, and typed ones',
      [OL(1, LI(P('lesen')), LI(P('rechnen'))), P('3. Akt'), P('5. Akt'), end],
      { all: '1. lesen\n2. schreiben\n3. rechnen\n\n3. Akt\n\n5. Akt\n\nThe end' },
    );
    ask(
      'exercises typed, one ticked off as a list',
      [P('3. done'), P('7. hard'), P('12. ask Omar')],
      { all: '- [x] 3. done\n- [ ] 7. hard\n- [ ] 12. ask Omar' },
    );
    ask('a list with a wrong number of the tutor', [P('Do'), end], {
      all: 'Do\n\n1. a\n2. b\n2. c\n3. d\n\nThe end',
    });
    ask('a list with a hole of the tutor', [P('Do'), end], {
      all: 'Do\n\n1. a\n2. b\n4. d\n\nThe end',
    });
    ask('a list that goes on after code', [P('Do'), end], {
      all: 'Do\n\n1. a\n\n```sh\nx\n```\n\n2. b\n\nThe end',
    });
    ask('a list with things under it', [P('Do'), end], {
      all: 'Do\n\n3. a\n   - x\n   - y\n7. b\n   1. z\n   2. q\n\nThe end',
    });
    ask('a list counted down', [P('Do'), end], {
      all: 'Do\n\n3. drei\n2. zwei\n1. eins\n\nThe end',
    });
    ask('two spaces: an address', [P('Do'), end], {
      all: 'Do\n\nOmar Said  \n5. Avenue  \nCasablanca\n\nThe end',
    });
    ask('two spaces: in an item', [UL(LI(P('eins'))), end], {
      all: '- eins  \n  und zwei\n- drei\n\nThe end',
    });
    ask('two spaces: before code in a line', [P('Do'), end], { all: 'Do  \n`x` now\n\nThe end' });
    ask('two spaces: the learner has no break there', [P('eins zwei'), end], {
      all: 'eins  \nzwei\n\nThe end',
    });
    ask('path with backslashes', [P('C:\\temp\\*.txt und \\\\server\\x'), end], { all: fix });
    ask('path with backslashes, one word in it', [P('C:\\temp\\*.txt löschen'), end], {
      all: (m) => fix(m).replace('löschen', 'leeren'),
    });
    ask('path, backslashes halved', [P('C:\\temp\\new löschen'), end], {
      all: 'C:\\temp\\new leeren\n\nThe end',
    });
    ask('words between stars, one star typed', [P('5 * 3 = 15 und 2 * 4 = 8'), end], {
      all: '5 * 3 = 15 und *2 * 4 = 8*\n\nThe end',
    });
    ask('money and a formula', [P('kostet $5 und $6'), end], {
      all: 'kostet $5 und $6, also $5+6$\n\nThe end',
    });
    ask('find without backslashes: the line of two that is meant', [P('1. a_b'), P('1. a b')], {
      changes: [['1. a_b', '1. a_c']],
    });
    ask('find without backslashes, twice there', [P('a*b'), CODE(null, 'a*b')], {
      changes: [['a*b', 'a*c']],
    });
    ask('find without backslashes in a formula', [P('x ', M('\\{a\\}'), ' {a}')], {
      changes: [['{a}', '{b}']],
    });
  });

  it('links and lists out of typed lines', () => {
    const end = P('Teh end');
    ask('[p. 5] becomes a citation, only that', [P('siehe [p. 5]'), P('x')], {
      changes: [['\\[p. 5]', '[p. 5](fairuz-resource:res_1#page=5)']],
    });
    ask('[p. 5] becomes a citation, line named', [P('siehe [p. 5] dort')], {
      changes: [['siehe \\[p. 5] dort', 'siehe [p. 5](fairuz-resource:res_1#page=5) dort']],
    });
    ask('[1] becomes a link', [P('Cells divide [1], see there'), end], {
      all: 'Cells divide [1](https://a.org/x), see there\n\nThe end',
    });
    ask('[Paper] becomes a link, line named', [P('read [Paper] first')], {
      changes: [['read \\[Paper] first', 'read [Paper](https://a.org/x) first']],
    });
    ask('[ ] and [x] typed, line gets a link', [P('[x] read the paper')], {
      changes: [['\\[x] read the paper', '[x] read [the paper](https://a.org)']],
    });
    ask('two brackets, one a link', [P('[a] and [b]'), end], {
      all: '[a] and [b](https://b.org)\n\nThe end',
    });
    ask('a link beside typed brackets', [P('array[0] is first'), end], {
      all: 'array[0] is [first](https://a.org)\n\nThe end',
    });
    ask('typed picture link', [P('Bild [Zelle]'), IMG()], {
      all: '![cell.png](fairuz-drawing:drw_1)\n\nBild [Zelle]',
    });
    const dash = [P('- milk'), P('- eggs'), P('- bread'), end];
    ask('typed dashes as a list, nothing else', dash, {
      all: '- milk\n- eggs\n- bread\n\nTeh end',
    });
    ask('typed dashes as a list, and a word', dash, { all: '- milk\n- eggs\n- bread\n\nThe end' });
    ask('typed dashes as a list, by changes', dash, {
      changes: [['\\- milk\n\n\\- eggs\n\n\\- bread', '- milk\n- eggs\n- bread']],
    });
    ask('typed dashes as a list, with one more', dash, {
      changes: [['\\- milk\n\n\\- eggs\n\n\\- bread', '- milk\n- eggs\n- bread\n- butter']],
    });
    ask('typed dashes with breaks as a list', [P('- milk', BR, '- eggs', BR, '- bread')], {
      all: '- milk\n- eggs\n- bread\n- butter',
    });
    ask('typed numbers as a list, with one more', [P('1. milk'), P('2. eggs')], {
      all: '1. milk\n2. eggs\n3. bread',
    });
    ask('typed heading made one, and a word', [P('# Cells'), end], { all: '# Cells\n\nThe end' });
    ask('typed heading made one, by changes', [P('# Cells'), end], {
      changes: [['\\# Cells', '# Cells']],
    });
    ask('typed stars made bold, by changes', [P('**Mitosis** makes two'), end], {
      changes: [
        ['\\*\\*Mitosis\\*\\*', '**Mitosis**'],
        ['Teh', 'The'],
      ],
    });
    ask('typed table made one', [P('| a | b |'), P('| 1 | 2 |')], {
      all: '| a | b |\n| --- | --- |\n| 1 | 2 |',
    });
    ask('typed line with stars all bold', [P('a * b * c'), end], {
      all: '**a \\* b \\* c**\n\nThe end',
    });
  });
});
