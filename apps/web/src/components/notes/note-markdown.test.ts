import { serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import { describe, expect, it, onTestFinished } from 'vite-plus/test';
import { activateLocale } from '../../i18n/i18n.ts';
import { replacePlugins } from '../../plugins/plugins.ts';
import { flashcards } from '../../plugins/testing/deck.tsx';
import { whiteboards } from '../../plugins/testing/ours.ts';
import { markdownToProseMirrorDoc, markdownToProseMirrorNodes } from './note-markdown.ts';

describe('note-markdown round-trip', () => {
  it('parses headings, inline marks, math, citations, and Arabic/RTL text', () => {
    const md = [
      '# Linear Algebra',
      '',
      'A **bold**, *italic*, ~~old~~, ==key==, `vec`, [link](https://example.com) with $\\lambda_1 + \\lambda_2$ and [p. 14].',
      '',
      'ملاحظة: المصفوفة المتماثلة قابلة للتقطير.',
    ].join('\n');

    const doc = markdownToProseMirrorDoc(md, { defaultResourceId: 'res_1' });
    expect(doc.type).toBe('doc');
    expect(doc.content?.[0]).toMatchObject({ type: 'heading', attrs: { level: 1 } });

    const serialized = serializeProseMirrorToMarkdown(doc);
    expect(serialized).toContain('# Linear Algebra');
    expect(serialized).toContain(
      'A **bold**, *italic*, ~~old~~, ==key==, `vec`, [link](https://example.com) with $\\lambda_1 + \\lambda_2$ and [p. 14](fairuz-resource:res_1#page=14).',
    );
    expect(serialized).toContain('ملاحظة: المصفوفة المتماثلة قابلة للتقطير.');
  });

  it('parses block math, mermaid, code, callouts, task lists, tables, and embedded images', () => {
    const md = [
      '$$',
      '\\det(A - \\lambda I) = 0',
      '$$',
      '',
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '```',
      '',
      '```python',
      'def f(x): return x * x',
      '```',
      '',
      '> **Tip:** Check eigenvalues first.',
      '',
      '- [x] Read theorem',
      '- [ ] Solve exercises',
      '',
      '| Name | Value |',
      '| --- | --- |',
      '| Det | 0 |',
      '',
      '![Sketch](fairuz-drawing:drw_9)',
    ].join('\n');

    const doc = markdownToProseMirrorDoc(md);
    const types = (doc.content ?? []).map((n) => n.type);
    expect(types).toEqual([
      'blockMath',
      'mermaidBlock',
      'codeBlock',
      'callout',
      'taskList',
      'table',
      'noteImage',
    ]);

    const back = serializeProseMirrorToMarkdown(doc);
    expect(back).toContain('$$\n\\det(A - \\lambda I) = 0\n$$');
    expect(back).toContain('```mermaid\nflowchart LR\n  A --> B\n```');
    expect(back).toContain('```python\ndef f(x): return x * x\n```');
    expect(back).toContain('> **Tip:**\n> Check eigenvalues first.');
    expect(back).toContain('- [x] Read theorem\n- [ ] Solve exercises');
    expect(back).toContain('| Name | Value |\n| --- | --- |\n| Det | 0 |');
    expect(back).toContain('![Sketch](fairuz-drawing:drw_9)');
  });

  it('returns an empty paragraph doc for blank markdown', () => {
    expect(markdownToProseMirrorDoc('   \n  ')).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph' }],
    });
  });

  it('normalizes LaTeX \\(...\\) and \\[...\\] delimiters without touching code spans', () => {
    const md = 'Inline \\(a + b\\) and code `\\(c\\)`.\n\n\\[\nx^2 = 1\n\\]';
    const doc = markdownToProseMirrorDoc(md);
    const back = serializeProseMirrorToMarkdown(doc);
    expect(back).toContain('Inline $a + b$ and code `\\(c\\)`.');
    expect(back).toContain('$$\nx^2 = 1\n$$');
  });
});

describe('note-markdown edge cases', () => {
  it('converts soft line breaks to single spaces while preserving hard breaks and code/math/mermaid newlines', () => {
    const doc = markdownToProseMirrorDoc('line one\nline two');
    expect(doc.content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'line one line two' }] },
    ]);

    const backslashBr = markdownToProseMirrorDoc('a\\\nb');
    expect(backslashBr.content).toEqual([
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }],
      },
    ]);

    const twoSpaceBr = markdownToProseMirrorDoc('a  \nb');
    expect(twoSpaceBr.content).toEqual([
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }],
      },
    ]);

    const wrappedMarks = markdownToProseMirrorDoc(
      '**bold one\ntwo** *em one\ntwo* ~~del one\ntwo~~ [link one\ntwo](https://example.com)',
    );
    expect(wrappedMarks.content?.[0]?.content).toEqual([
      { type: 'text', text: 'bold one two', marks: [{ type: 'bold' }] },
      { type: 'text', text: ' ' },
      { type: 'text', text: 'em one two', marks: [{ type: 'italic' }] },
      { type: 'text', text: ' ' },
      { type: 'text', text: 'del one two', marks: [{ type: 'strike' }] },
      { type: 'text', text: ' ' },
      {
        type: 'text',
        text: 'link one two',
        marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
      },
    ]);

    const wrappedHeadingAndList = markdownToProseMirrorDoc(
      'Heading line 1\nHeading line 2\n===\n\n- item line 1\n  item line 2\n\n| Col |\n| --- |\n| cell |',
    );
    expect(wrappedHeadingAndList.content?.[0]).toEqual({
      type: 'heading',
      attrs: { level: 1 },
      content: [{ type: 'text', text: 'Heading line 1 Heading line 2' }],
    });
    expect(wrappedHeadingAndList.content?.[1]).toEqual({
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'item line 1 item line 2' }] },
          ],
        },
      ],
    });
    expect(wrappedHeadingAndList.content?.[2]?.type).toBe('table');

    const preserved = markdownToProseMirrorDoc(
      [
        '```python',
        'x = 1',
        'y = 2',
        '```',
        '',
        '```mermaid',
        'flowchart LR',
        '  A --> B',
        '```',
        '',
        '$$',
        'a = 1',
        'b = 2',
        '$$',
      ].join('\n'),
    );
    expect(preserved.content).toEqual([
      {
        type: 'codeBlock',
        attrs: { language: 'python' },
        content: [{ type: 'text', text: 'x = 1\ny = 2' }],
      },
      { type: 'mermaidBlock', attrs: { source: 'flowchart LR\n  A --> B' } },
      { type: 'blockMath', attrs: { latex: 'a = 1\nb = 2' } },
    ]);
  });

  it('strips leading newline, hardBreak, and whitespace after callout labels', () => {
    const tip = markdownToProseMirrorDoc('> **Tip:**\n> Check eigenvalues first.');
    expect(tip.content).toEqual([
      {
        type: 'callout',
        attrs: { tone: 'tip' },
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Check eigenvalues first.' }] },
        ],
      },
    ]);

    const multiPara = markdownToProseMirrorDoc('> **Note:**\n> First para.\n>\n> Second para.');
    expect(multiPara.content).toEqual([
      {
        type: 'callout',
        attrs: { tone: 'note' },
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'First para.' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Second para.' }] },
        ],
      },
    ]);

    const withHardBreak = markdownToProseMirrorDoc('> **Warning:** \\\n> Be careful.');
    expect(withHardBreak.content).toEqual([
      {
        type: 'callout',
        attrs: { tone: 'warning' },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Be careful.' }] }],
      },
    ]);

    const emptyBody = markdownToProseMirrorDoc('> **Note:**   ');
    expect(emptyBody.content).toEqual([
      {
        type: 'callout',
        attrs: { tone: 'note' },
        content: [{ type: 'paragraph' }],
      },
    ]);
  });

  it('parses explicit fairuz-resource citation links and rejects invalid ones as plain text', () => {
    const doc = markdownToProseMirrorDoc(
      [
        'See [p. 12](fairuz-resource:res_1#page=12),',
        '[Theorem 2](fairuz-resource:res%202#page=5),',
        '[pp. 7](fairuz-resource:res_3),',
        '[p. 9](fairuz-resource:res_4#page=bad),',
        '[No page](fairuz-resource:res_5#page=0),',
        'and bare [p. 3].',
      ].join(' '),
      { defaultResourceId: 'res_default' },
    );

    const content = doc.content?.[0]?.content ?? [];
    expect(content).toEqual([
      { type: 'text', text: 'See ' },
      {
        type: 'pdfCitation',
        attrs: { resourceId: 'res_1', pageNum: 12, cropId: null, label: null },
      },
      { type: 'text', text: ', ' },
      {
        type: 'pdfCitation',
        attrs: { resourceId: 'res 2', pageNum: 5, cropId: null, label: 'Theorem 2' },
      },
      { type: 'text', text: ', ' },
      {
        type: 'pdfCitation',
        attrs: { resourceId: 'res_3', pageNum: 7, cropId: null, label: null },
      },
      { type: 'text', text: ', ' },
      {
        type: 'pdfCitation',
        attrs: { resourceId: 'res_4', pageNum: 9, cropId: null, label: null },
      },
      { type: 'text', text: ', No page, and bare ' },
      {
        type: 'pdfCitation',
        attrs: { resourceId: 'res_default', pageNum: 3, cropId: null, label: null },
      },
      { type: 'text', text: '.' },
    ]);
  });

  it('keeps the name of a link whose formula has half of a pair of brackets', () => {
    const markdown =
      'See [Lemma 2 on $[0,1)$ in `__init__`, p. 5](fairuz-resource:r1#page=5) for $]a,b]$ and [a].';
    const doc = markdownToProseMirrorDoc(markdown);
    expect(doc.content?.[0]?.content).toEqual([
      expect.objectContaining({ text: 'See ' }),
      expect.objectContaining({
        type: 'pdfCitation',
        attrs: expect.objectContaining({ label: 'Lemma 2 on $[0,1)$ in __init__, p. 5' }),
      }),
      expect.objectContaining({ text: ' for ' }),
      { type: 'inlineMath', attrs: { latex: ']a,b]' } },
      expect.objectContaining({ text: ' and [a].' }),
    ]);
    // And once more, from the Markdown that the tutor and a copy get.
    const again = serializeProseMirrorToMarkdown(doc);
    expect(again).toContain(
      '[Lemma 2 on $[0,1)$ in \\_\\_init\\_\\_, p. 5](fairuz-resource:r1#page=5)',
    );
    expect(markdownToProseMirrorDoc(again)).toEqual(doc);
  });

  it('keeps a name with a pair of brackets and a half, and a link between two prices', () => {
    const markdown = 'See [On \\[0, 1) and [0, 1], p. 5](fairuz-resource:r1#page=5) now.';
    const doc = markdownToProseMirrorDoc(markdown);
    expect(doc.content?.[0]?.content?.[1]?.attrs?.label).toBe('On [0, 1) and [0, 1], p. 5');
    expect(serializeProseMirrorToMarkdown(doc).trim()).toBe(markdown);

    const prices = markdownToProseMirrorDoc('It is $5, see [list](https://a.b), or 6$.');
    expect(serializeProseMirrorToMarkdown(prices)).toContain('[list](https://a.b)');
  });

  it('keeps the passage a citation names', () => {
    const markdown =
      'See [p. 12](fairuz-resource:res_1#page=12 "the \\"least\\" $x$ … in [p. 3]").';
    const doc = markdownToProseMirrorDoc(markdown);
    expect(doc.content?.[0]?.content?.[1]).toEqual({
      type: 'pdfCitation',
      attrs: {
        resourceId: 'res_1',
        pageNum: 12,
        cropId: null,
        label: null,
        passage: 'the "least" $x$ … in [p. 3]',
      },
    });
    expect(serializeProseMirrorToMarkdown(doc)).toBe(markdown);
    // The page is the link's, also when its words cannot be told from what follows.
    const wrong = markdownToProseMirrorDoc('[p. 12](fairuz-resource:res_1#page=30 "a (list).');
    expect(wrong.content?.[0]?.content?.[0]?.attrs).toMatchObject({ pageNum: 30 });
    expect(JSON.stringify(wrong)).toContain('a (list)');
  });

  it('keeps backslash-escaped punctuation literal without triggering marks, math, or citations', () => {
    expect(markdownToProseMirrorDoc('\\*not\\*').content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: '*not*' }] },
    ]);

    // The serializer escapes only `[`, so literal brackets never form a `\[…\]` math pair.
    expect(markdownToProseMirrorDoc('\\[p. 12]').content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: '[p. 12]' }] },
    ]);

    expect(markdownToProseMirrorDoc('see \\[p. 12] and \\[note] here').content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'see [p. 12] and [note] here' }] },
    ]);

    // A tutor's LaTeX `\[…\]` inside a sentence is still math.
    const latex = markdownToProseMirrorDoc('so \\[e^{i\\pi} = -1\\] holds');
    expect(JSON.stringify(latex)).toContain('e^{i\\\\pi} = -1');
    expect(JSON.stringify(latex)).toMatch(/"type":"(inline|block)Math"/);

    expect(markdownToProseMirrorDoc('\\=\\=x\\=\\=').content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: '==x==' }] },
    ]);

    expect(markdownToProseMirrorDoc('cost \\$5 and \\$6').content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'cost $5 and $6' }] },
    ]);

    // Real inline math after escaped dollar still parses.
    expect(markdownToProseMirrorDoc('cost \\$5 and $x + 1$').content).toEqual([
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'cost $5 and ' },
          { type: 'inlineMath', attrs: { latex: 'x + 1' } },
        ],
      },
    ]);
  });

  it('keeps formulas whole whose LaTeX looks like Markdown', () => {
    const md = 'Unlike $\\{3, 5\\}$, **so $\\|v\\|$**, and $a * b * c$ for \\$5 or \\*this\\*.';
    const doc = markdownToProseMirrorDoc(md);
    expect(
      doc.content?.[0]?.content?.flatMap((node) =>
        node.type === 'inlineMath' ? [node.attrs?.latex] : [],
      ),
    ).toEqual(['\\{3, 5\\}', '\\|v\\|', 'a * b * c']);
    expect(doc.content?.[0]?.content?.at(-1)?.text).toBe(' for $5 or *this*.');
  });

  it('does not treat paragraphs with multiple $$ pairs as a single blockMath node', () => {
    const doc = markdownToProseMirrorDoc('$$a$$ and $$b$$');
    expect(doc.content?.some((n) => n.type === 'blockMath')).toBe(false);
    expect(doc.content?.[0]?.type).toBe('paragraph');

    const blockquoteDoc = markdownToProseMirrorDoc('> $$a$$ and $$b$$');
    expect(blockquoteDoc.content?.[0]?.type).toBe('blockquote');
    expect(blockquoteDoc.content?.[0]?.content?.some((n) => n.type === 'blockMath')).toBe(false);

    // A single display math line still becomes blockMath.
    expect(markdownToProseMirrorDoc('$$x^2 + 1$$').content).toEqual([
      { type: 'blockMath', attrs: { latex: 'x^2 + 1' } },
    ]);
  });

  it('parses the blocks of items, with and without a picture, into pluginItem and round-trips them', () => {
    onTestFinished(replacePlugins([whiteboards]));
    const md = [
      '[![Free-body diagram](fairuz-drawing:drw_1)](fairuz-item:whiteboards/board/pi_111111111111)',
      '',
      '[![Sketch](fairuz-drawing:drw_2)](fairuz-item:whiteboards/board/pi_222222222222)',
      '',
      '[![Case 1](fairuz-drawing:drw_3)](fairuz-item:whiteboards/board/pi_333333333333)\nCase [1]',
      '',
      '[Tutor sketch](fairuz-item:whiteboards/board/pi_444444444444)',
      '',
      '![Plain image](fairuz-drawing:drw_9)',
    ].join('\n');

    const doc = markdownToProseMirrorDoc(md);
    expect(doc.content).toEqual([
      {
        type: 'pluginItem',
        attrs: {
          pluginId: 'whiteboards',
          kind: 'board',
          itemId: 'pi_111111111111',
          drawingId: 'drw_1',
          title: 'Sketch',
          caption: 'Free-body diagram',
        },
      },
      {
        type: 'pluginItem',
        attrs: {
          pluginId: 'whiteboards',
          kind: 'board',
          itemId: 'pi_222222222222',
          drawingId: 'drw_2',
          title: 'Sketch',
          caption: '',
        },
      },
      {
        type: 'pluginItem',
        attrs: {
          pluginId: 'whiteboards',
          kind: 'board',
          itemId: 'pi_333333333333',
          drawingId: 'drw_3',
          title: 'Sketch',
          caption: 'Case [1]',
        },
      },
      {
        type: 'pluginItem',
        attrs: {
          pluginId: 'whiteboards',
          kind: 'board',
          itemId: 'pi_444444444444',
          drawingId: null,
          title: 'Sketch',
          caption: 'Tutor sketch',
        },
      },
      {
        type: 'noteImage',
        attrs: {
          drawingId: 'drw_9',
          cropId: null,
          alt: 'Plain image',
          caption: '',
          resourceId: null,
          pageNum: null,
        },
      },
    ]);

    expect(serializeProseMirrorToMarkdown(doc)).toBe(md);
  });

  it('keeps what a plugin calls its items apart from their captions', () => {
    const { inNote } = whiteboards.items!.board!;
    const putBack = replacePlugins([
      {
        ...flashcards,
        items: {
          deck: { ...flashcards.items!.deck!, inNote: { ...inNote!, defaultTitle: 'Cards' } },
        },
      },
    ]);
    onTestFinished(putBack);
    const attrsOf = (md: string) => markdownToProseMirrorDoc(md).content?.[0]?.attrs;
    const cards = '[Cards](fairuz-item:flashcards/deck/pi_1)';
    expect(attrsOf(cards)).toMatchObject({ title: 'Cards', caption: '' });
    expect(serializeProseMirrorToMarkdown(markdownToProseMirrorDoc(cards))).toBe(cards);
    expect(attrsOf('[Sketch](fairuz-item:flashcards/deck/pi_1)')).toMatchObject({
      title: 'Cards',
      caption: 'Sketch',
    });
    // From a plugin that is not in this version: nothing says that this is not a caption.
    const unknown = '[Sketch](fairuz-item:whiteboards/board/pi_1)';
    expect(attrsOf(unknown)).toMatchObject({ title: null, caption: 'Sketch' });
    expect(serializeProseMirrorToMarkdown(markdownToProseMirrorDoc(unknown))).toBe(unknown);
  });

  it('parses fairuz-ref mention links into mention chips that serialize back unchanged', () => {
    const md =
      'Use [Kernel board](fairuz-ref:plugin_item/pi1) and [Algèbre](fairuz-ref:pdf/r%201).';
    const doc = markdownToProseMirrorDoc(md);
    expect(doc.content?.[0]?.content).toEqual([
      { type: 'text', text: 'Use ' },
      {
        type: 'resourceMention',
        attrs: { kind: 'plugin_item', id: 'pi1', label: 'Kernel board' },
      },
      { type: 'text', text: ' and ' },
      { type: 'resourceMention', attrs: { kind: 'pdf', id: 'r 1', label: 'Algèbre' } },
      { type: 'text', text: '.' },
    ]);
    expect(serializeProseMirrorToMarkdown(doc)).toBe(md);
  });

  it('keeps the attachments of a message in place, and only names them elsewhere', () => {
    const md = 'Why does [p. 4](fairuz-attachment:capture/crop_1) hold?';
    const doc = markdownToProseMirrorDoc(md, { attachments: true });
    expect(doc.content?.[0]?.content?.[1]).toMatchObject({
      type: 'attachment',
      attrs: { kind: 'capture', id: 'crop_1', label: 'p. 4' },
    });
    expect(serializeProseMirrorToMarkdown(doc).trim()).toBe(md);

    const note = serializeProseMirrorToMarkdown(markdownToProseMirrorDoc(md));
    expect(note).not.toContain('fairuz-attachment:');
    expect(note).toContain('p. 4');
  });
});

describe('what the editor can hold', () => {
  const textsIn = (markdown: string) =>
    markdownToProseMirrorNodes(markdown, {}).flatMap(({ content }) => content ?? []);

  it('keeps the address of code in a link, and no other mark on code', () => {
    expect(textsIn('[`Array.map`](https://a.b/c)')).toEqual([
      {
        type: 'text',
        text: 'Array.map',
        marks: [{ type: 'link', attrs: { href: 'https://a.b/c' } }],
      },
    ]);
    expect(textsIn('**`map`**')).toEqual([
      { type: 'text', text: 'map', marks: [{ type: 'code' }] },
    ]);
  });

  it('reads a picture with its caption, and other text under it as text', () => {
    const area = '![a](fairuz-crop:crop_1)';
    const read = (markdown: string) =>
      markdownToProseMirrorNodes(markdown, {}).map(({ type, attrs }) => [
        type,
        ...(attrs?.cropId ? [attrs.caption, attrs.pageNum] : []),
      ]);
    expect(read(`${area}\nMy cell [p. 5]`)).toEqual([['noteImage', 'My cell', 5]]);
    expect(read(`${area}\n[p. 5]`)).toEqual([['noteImage', '', 5]]);
    expect(read(`${area}\nThe **wall** is $x$ thick.`)).toEqual([
      ['noteImage', '', null],
      ['paragraph'],
    ]);
    expect(read(`${area}\n${area}`)).toEqual([
      ['noteImage', '', null],
      ['noteImage', '', null],
    ]);
  });

  it('says in the language of the app that there was a picture it can’t hold', () => {
    onTestFinished(() => activateLocale('en'));
    const read = (markdown: string) => markdownToProseMirrorDoc(markdown).content?.[0]?.content;
    const text = (words: string) => [{ type: 'text', text: words }];
    expect(read('![A cell](https://evil.example/cell.png)')).toEqual(text('[image: A cell]'));
    activateLocale('ar');
    expect(read('![A cell](https://evil.example/cell.png)')).toEqual(text('[صورة: A cell]'));
    expect(read('![](https://evil.example/cell.png)')).toEqual(text('[صورة]'));
  });

  it('reads a box with nothing after it as one, as people leave them at the end of a list', () => {
    const boxes = (markdown: string) => {
      const [list, ...others] = markdownToProseMirrorNodes(markdown);
      expect(others).toEqual([]);
      return [list!.type, list!.content!.map(({ attrs }) => attrs?.checked as unknown)];
    };
    expect(boxes('- [x] milk\n- [ ]')).toEqual(['taskList', [true, false]]);
    expect(boxes('- [ ]\n- [x]\n- [ ] milk')).toEqual(['taskList', [false, true, false]]);
    expect(boxes('- [ ] milk\n\n- [X]\n\n- [ ] eggs')).toEqual(['taskList', [false, true, false]]);
    expect(boxes('- [ ]\n  - milk')).toEqual(['taskList', [false]]);
    // Brackets that they typed.
    expect(boxes('- \\[ ]\n- \\[x]')[0]).toBe('bulletList');
    const list = { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph' }] };
    expect(markdownToProseMirrorNodes('- [ ]')).toEqual([{ type: 'taskList', content: [list] }]);
  });

  it('reads a list with and without boxes as lists in a row, and no box as words', () => {
    const read = (markdown: string) =>
      markdownToProseMirrorNodes(markdown).map(({ type, attrs, content }) => [
        type,
        ...(attrs ? [attrs.start as number] : []),
        ...content!.map(({ attrs: own, content: inside }) => [
          own?.checked as unknown,
          inside![0]!.content?.[0]?.text,
        ]),
      ]);
    expect(read('- [x] milk\n- [ ] eggs\n- bread\n- [x] call mum\n- [ ]')).toEqual([
      ['taskList', [true, 'milk'], [false, 'eggs']],
      ['bulletList', [undefined, 'bread']],
      ['taskList', [true, 'call mum'], [false, undefined]],
    ]);
    expect(read('1. one\n2. [x] two\n3. three\n4. four')).toEqual([
      ['orderedList', 1, [undefined, 'one']],
      ['taskList', [true, 'two']],
      ['orderedList', 3, [undefined, 'three'], [undefined, 'four']],
    ]);
  });

  it('reads two lists in a row as two, and what stands under a box as under it', () => {
    const task = (words: string, ...more: object[]) => ({
      type: 'taskItem',
      attrs: { checked: false },
      content: [{ type: 'paragraph', content: [{ type: 'text', text: words }] }, ...more],
    });
    const item = (words: string) => ({ ...task(words), type: 'listItem', attrs: undefined });
    const lists = [
      { type: 'bulletList', content: [item('milk')] },
      {
        type: 'taskList',
        content: [task('write', { type: 'bulletList', content: [item('to Omar')] })],
      },
    ];
    const markdown = serializeProseMirrorToMarkdown({ type: 'doc', content: lists });
    expect(markdown).toBe('- milk\n\n* [ ] write\n  - to Omar');
    // Within an item as well, and two paragraphs in it are two.
    const inItem = [{ type: 'bulletList', content: [item('shop'), item('home')] }];
    inItem[0]!.content[1]!.content.push(...lists, item('And rest.').content[0]!);
    const inside = serializeProseMirrorToMarkdown({ type: 'doc', content: inItem });
    expect(inside).toBe('- shop\n- home\n  - milk\n\n  * [ ] write\n    - to Omar\n\n  And rest.');
    expect(markdownToProseMirrorNodes(inside, {})).toMatchObject(
      JSON.parse(JSON.stringify(inItem)),
    );
    expect(markdownToProseMirrorNodes(markdown, {})).toMatchObject(
      JSON.parse(JSON.stringify(lists)),
    );
  });
});
