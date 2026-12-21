import { describe, expect, it } from 'vite-plus/test';
import {
  AppendToNoteToolInputSchema,
  ApplyNoteAdditionsInputSchema,
  collectMarkdownMediaRefs,
  collectNoteImageRefs,
  collectNoteItemRefs,
  collectNoteItemRefsFromJson,
  EnsureNotePageForCropResultSchema,
  highlightNoteTitle,
  isStandaloneNotePage,
  NotePageContentSchema,
  NotePageSchema,
  NotePageTitleSchema,
  NOTE_PAGE_CONTENT_MAX_CHARS,
  ReadNoteToolInputSchema,
  SuggestNoteForCropResultSchema,
  serializeNoteContentJsonToMarkdown,
  serializeProseMirrorToMarkdown,
  withItemPictures,
} from './index.ts';

describe('note-pages contracts', () => {
  it('validates note page titles', () => {
    expect(NotePageTitleSchema.parse('  Chapter 3 Notes  ')).toBe('Chapter 3 Notes');
    expect(() => NotePageTitleSchema.parse('   ')).toThrow();
    expect(() => NotePageTitleSchema.parse('a'.repeat(161))).toThrow();
  });

  it('requires ProseMirror doc JSON objects within the size limit', () => {
    const valid = JSON.stringify({ type: 'doc', content: [] });
    expect(NotePageContentSchema.parse(valid)).toBe(valid);
    expect(() => NotePageContentSchema.parse('not json')).toThrow();
    expect(() => NotePageContentSchema.parse('[]')).toThrow();
    expect(() => NotePageContentSchema.parse(JSON.stringify({ type: 'paragraph' }))).toThrow();
    expect(() =>
      NotePageContentSchema.parse('x'.repeat(NOTE_PAGE_CONTENT_MAX_CHARS + 1)),
    ).toThrow();
  });

  it('validates tutor note tool inputs and apply additions', () => {
    expect(ReadNoteToolInputSchema.parse({ noteTitle: 'Lecture 1' })).toEqual({
      noteTitle: 'Lecture 1',
    });
    expect(ReadNoteToolInputSchema.parse({ cropId: 'crop_1' })).toEqual({ cropId: 'crop_1' });
    expect(
      AppendToNoteToolInputSchema.parse({
        notePageId: 'n1',
        caption: 'Key formula',
        markdown: '  $$E = mc^2$$  ',
      }),
    ).toEqual({
      notePageId: 'n1',
      caption: 'Key formula',
      markdown: '$$E = mc^2$$',
    });
    expect(
      AppendToNoteToolInputSchema.parse({
        cropId: 'crop_1',
        markdown: 'Key takeaway',
      }),
    ).toEqual({
      cropId: 'crop_1',
      markdown: 'Key takeaway',
    });
    expect(() => AppendToNoteToolInputSchema.parse({ markdown: '   ' })).toThrow();
    expect(
      ApplyNoteAdditionsInputSchema.parse({
        notePageId: 'n1',
        applied: ['a1'],
      }),
    ).toMatchObject({ notePageId: 'n1', applied: ['a1'], failed: [] });
  });

  it('validates anchor/excerpt, isStandaloneNotePage, highlightNoteTitle, and crop RPC results', () => {
    const standalone = NotePageSchema.parse({
      id: 'np_1',
      projectId: 'p1',
      title: 'Standalone',
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
    });
    expect(isStandaloneNotePage(standalone)).toBe(true);
    expect(standalone.excerpt).toBe('');

    const attached = NotePageSchema.parse({
      ...standalone,
      id: 'np_2',
      anchor: { cropId: 'c1', resourceId: 'r1', pageNum: 4, detached: true },
      excerpt: 'Short preview',
    });
    expect(isStandaloneNotePage(attached)).toBe(false);
    expect(
      EnsureNotePageForCropResultSchema.parse({
        notePage: attached,
        created: true,
        isSaved: true,
      }),
    ).toMatchObject({ created: true, notePage: { id: 'np_2' } });
    expect(SuggestNoteForCropResultSchema.parse({ markdown: 'Brief note.' })).toEqual({
      markdown: 'Brief note.',
    });

    expect(
      highlightNoteTitle({ extractedText: '•  BOLZANO THEOREM', pageNum: 12 }, 'Analysis'),
    ).toBe('Bolzano theorem');
    expect(highlightNoteTitle({ extractedText: '   ', pageNum: 12 }, 'Analysis')).toBe(
      'Analysis, p. 12',
    );
    expect(highlightNoteTitle({ extractedText: '', pageNum: 7 }, 'A'.repeat(200)).length).toBe(160);
  });
});

describe('serializeProseMirrorToMarkdown', () => {
  it('serializes headings, marks, math, citations, and RTL text', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Overview' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'A ' },
            { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
            { type: 'text', text: ', ' },
            { type: 'text', text: 'italic', marks: [{ type: 'italic' }] },
            { type: 'text', text: ', ' },
            { type: 'text', text: 'struck', marks: [{ type: 'strike' }] },
            { type: 'text', text: ', ' },
            { type: 'text', text: 'marked', marks: [{ type: 'highlight' }] },
            { type: 'text', text: ', ' },
            { type: 'text', text: 'code', marks: [{ type: 'code' }] },
            { type: 'text', text: ', ' },
            {
              type: 'text',
              text: 'safe',
              marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
            },
            { type: 'text', text: ', ' },
            {
              type: 'text',
              text: 'unsafe',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
            { type: 'text', text: ' ' },
            { type: 'inlineMath', attrs: { latex: 'x^2 + 1' } },
            { type: 'text', text: ' ' },
            { type: 'pdfCitation', attrs: { resourceId: 'r1', pageNum: 12, label: null } },
          ],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'ملاحظات عربية في الرياضيات' }],
        },
      ],
    };

    const md = serializeProseMirrorToMarkdown(doc);
    expect(md).toContain('## Overview');
    expect(md).toContain(
      'A **bold**, *italic*, ~~struck~~, ==marked==, `code`, [safe](https://example.com), unsafe $x^2 + 1$ [p. 12](fairuz-resource:r1#page=12)',
    );
    expect(md).toContain('ملاحظات عربية في الرياضيات');
  });

  it('emits CommonMark hard breaks in body text and spaces in headings and table cells', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [
            { type: 'text', text: 'Line 1' },
            { type: 'hardBreak' },
            { type: 'text', text: 'Line 2' },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'First line' },
            { type: 'hardBreak' },
            { type: 'text', text: 'Second line' },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Bold A', marks: [{ type: 'bold' }] },
            { type: 'hardBreak' },
            { type: 'text', text: 'Bold B', marks: [{ type: 'bold' }] },
          ],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  content: [
                    {
                      type: 'paragraph',
                      content: [
                        { type: 'text', text: 'A' },
                        { type: 'hardBreak' },
                        { type: 'text', text: 'B' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    expect(serializeProseMirrorToMarkdown(doc)).toBe(
      '## Line 1 Line 2\n\nFirst line\\\nSecond line\n\n**Bold A**\\\n**Bold B**\n\n| A B |\n| --- |',
    );
  });

  it('moves leading and trailing whitespace outside mark delimiters and skips whitespace-only marks', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'this ', marks: [{ type: 'bold' }] },
            { type: 'text', text: 'word' },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: ' leading and trailing ', marks: [{ type: 'italic' }] },
            { type: 'text', text: '  ', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' struck ', marks: [{ type: 'strike' }] },
            { type: 'text', text: ' marked ', marks: [{ type: 'highlight' }] },
            {
              type: 'text',
              text: ' link ',
              marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
            },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: ' padded ', marks: [{ type: 'code' }] },
            {
              type: 'text',
              text: '   ',
              marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
            },
            { type: 'text', text: 'end' },
          ],
        },
      ],
    };

    expect(serializeProseMirrorToMarkdown(doc)).toBe(
      '**this** word\n\n *leading and trailing*    ~~struck~~  ==marked==  [link](https://example.com) \n\n`  padded  `   end',
    );
  });

  it('keeps mark spans open across adjacent text nodes and closes/reopens around inline non-text nodes', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'foo', marks: [{ type: 'bold' }] },
            { type: 'text', text: 'bar', marks: [{ type: 'bold' }, { type: 'italic' }] },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'a', marks: [{ type: 'bold' }, { type: 'italic' }] },
            { type: 'text', text: 'b', marks: [{ type: 'italic' }] },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'this ', marks: [{ type: 'bold' }] },
            { type: 'text', text: 'word', marks: [{ type: 'bold' }] },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'a', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' ', marks: [{ type: 'bold' }, { type: 'italic' }] },
            { type: 'text', text: 'b', marks: [{ type: 'bold' }, { type: 'italic' }] },
          ],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'click ',
              marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
            },
            {
              type: 'text',
              text: 'here',
              marks: [{ type: 'link', attrs: { href: 'https://example.com' } }, { type: 'bold' }],
            },
            {
              type: 'text',
              text: ' now',
              marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
            },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'See ', marks: [{ type: 'bold' }] },
            { type: 'pdfCitation', attrs: { resourceId: 'r1', pageNum: 5, label: null } },
            { type: 'text', text: ' and ', marks: [{ type: 'bold' }] },
            { type: 'inlineMath', attrs: { latex: 'x' } },
            { type: 'text', text: ' here', marks: [{ type: 'bold' }] },
          ],
        },
      ],
    };

    expect(serializeProseMirrorToMarkdown(doc)).toBe(
      [
        '**foo*bar***',
        '***a**b*',
        '**this word**',
        '**a *b***',
        '[click **here** now](https://example.com)',
        '**See** [p. 5](fairuz-resource:r1#page=5) **and** $x$ **here**',
      ].join('\n\n'),
    );
  });

  it('escapes literal Markdown and custom note syntax in plain text without escaping code or math', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: '*not* _em_ `raw` ~~no~~ ~one~ ==hl== x = 1 [p. 12] $5 \\ path',
            },
          ],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '# not heading' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '> not quote' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '- not item' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '+ not plus' }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '1. not list' },
            { type: 'hardBreak' },
            { type: 'text', text: '2) not paren' },
            { type: 'hardBreak' },
            { type: 'text', text: '3.14 stays plain' },
          ],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'code: ' },
            { type: 'text', text: '*a_b* [p. 1] $x$', marks: [{ type: 'code' }] },
            { type: 'text', text: ' math: ' },
            { type: 'inlineMath', attrs: { latex: 'a_b + c\\,d' } },
          ],
        },
      ],
    };

    expect(serializeProseMirrorToMarkdown(doc)).toBe(
      [
        '\\*not\\* \\_em\\_ \\`raw\\` \\~\\~no\\~\\~ \\~one\\~ \\=\\=hl\\=\\= x = 1 \\[p. 12] \\$5 \\\\ path',
        '\\# not heading',
        '\\> not quote',
        '\\- not item',
        '\\+ not plus',
        '1\\. not list\\\n2\\) not paren\\\n3.14 stays plain',
        'code: `*a_b* [p. 1] $x$` math: $a_b + c\\,d$',
      ].join('\n\n'),
    );
  });

  it('serializes pdfCitation with resourceId links and falls back cleanly without resourceId', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'pdfCitation', attrs: { resourceId: 'r1', pageNum: 12, label: null } },
            { type: 'text', text: ' ' },
            {
              type: 'pdfCitation',
              attrs: { resourceId: 'r2', pageNum: 4, label: 'Theorem [1]' },
            },
            { type: 'text', text: ' ' },
            { type: 'pdfCitation', attrs: { resourceId: null, pageNum: 7, label: null } },
            { type: 'text', text: ' ' },
            { type: 'pdfCitation', attrs: { resourceId: null, pageNum: 9, label: 'Lemma A' } },
          ],
        },
      ],
    };

    expect(serializeProseMirrorToMarkdown(doc)).toBe(
      '[p. 12](fairuz-resource:r1#page=12) [Theorem [1]](fairuz-resource:r2#page=4) [p. 7] [p. 9]',
    );
  });

  it('serializes lists, task lists, blockquotes, callouts, code, mermaid, math, tables, and images', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }],
            },
          ],
        },
        {
          type: 'orderedList',
          attrs: { start: 3 },
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Third' }] }],
            },
          ],
        },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: true },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Done' }] }],
            },
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Todo' }] }],
            },
          ],
        },
        {
          type: 'callout',
          attrs: { tone: 'warning' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Watch the sign.' }] }],
        },
        {
          type: 'codeBlock',
          attrs: { language: 'python' },
          content: [{ type: 'text', text: 'print(42)' }],
        },
        {
          type: 'mermaidBlock',
          attrs: { source: 'flowchart LR\n  A --> B' },
        },
        {
          type: 'blockMath',
          attrs: { latex: '\\int_0^1 x\\,dx = \\frac{1}{2}' },
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Term' }] }],
                },
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A|B' }] }],
                },
              ],
            },
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Group' }] }],
                },
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Closure' }] }],
                },
              ],
            },
          ],
        },
        {
          type: 'noteImage',
          attrs: {
            drawingId: 'd1',
            cropId: null,
            alt: 'Diagram',
            caption: 'Fig 1',
            resourceId: 'r1',
            pageNum: 4,
          },
        },
        { type: 'horizontalRule' },
      ],
    };

    const md = serializeProseMirrorToMarkdown(doc);
    expect(md).toContain('- First');
    expect(md).toContain('3. Third');
    expect(md).toContain('- [x] Done\n- [ ] Todo');
    expect(md).toContain('> **Warning:**\n> Watch the sign.');
    expect(md).toContain('```python\nprint(42)\n```');
    expect(md).toContain('```mermaid\nflowchart LR\n  A --> B\n```');
    expect(md).toContain('$$\n\\int_0^1 x\\,dx = \\frac{1}{2}\n$$');
    expect(md).toContain('| Term | A\\|B |\n| --- | --- |\n| Group | Closure |');
    expect(md).toContain('![Diagram](fairuz-drawing:d1)\nFig 1 [p. 4]');
    expect(md).toContain('---');
  });

  it('serializes the items of plugins as a link with their picture, and never what is in them', () => {
    const board = { pluginId: 'whiteboards', kind: 'board' };
    const saved = '{"type":"excalidraw","elements":[{"id":"secret-scene-marker"}]}';
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
        {
          type: 'pluginItem',
          attrs: { ...board, itemId: 'wb_1', drawingId: 'd1', caption: 'Free-body diagram' },
        },
        {
          type: 'pluginItem',
          attrs: { ...board, itemId: 'wb_2', drawingId: 'd2', caption: 'Case [1]' },
        },
        {
          type: 'pluginItem',
          attrs: { ...board, itemId: 'wb_3', drawingId: 'd3', title: 'Sketch', caption: '' },
        },
        {
          type: 'pluginItem',
          attrs: { ...board, itemId: 'wb_4', title: 'Sketch', caption: 'Tutor diagram' },
        },
        {
          type: 'pluginItem',
          attrs: { pluginId: 'mind-maps', kind: 'map', itemId: 'pi_5', data: saved },
        },
        { type: 'pluginItem', attrs: { ...board, itemId: null, caption: 'No item' } },
        { type: 'paragraph', content: [{ type: 'text', text: 'After' }] },
      ],
    };

    const md = serializeProseMirrorToMarkdown(doc);
    expect(md).toBe(
      [
        'Before',
        '[![Free-body diagram](fairuz-drawing:d1)](fairuz-item:whiteboards/board/wb_1)',
        '[![Case 1](fairuz-drawing:d2)](fairuz-item:whiteboards/board/wb_2)\nCase [1]',
        '[![Sketch](fairuz-drawing:d3)](fairuz-item:whiteboards/board/wb_3)',
        '[Tutor diagram](fairuz-item:whiteboards/board/wb_4)',
        '[map](fairuz-item:mind-maps/map/pi_5)',
        'After',
      ].join('\n\n'),
    );
    expect(md).not.toContain('secret-scene-marker');
    expect(md).not.toContain('excalidraw');
  });

  it('collects the items of plugins and refreshes their pictures immutably', () => {
    const board = { pluginId: 'whiteboards', kind: 'board' };
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'pluginItem',
          attrs: { ...board, itemId: 'wb_1', drawingId: 'd_old', caption: 'Diagram' },
        },
        {
          type: 'blockquote',
          content: [
            {
              type: 'pluginItem',
              attrs: { ...board, itemId: 'wb_2', drawingId: null, title: 'Sketch', caption: '' },
            },
          ],
        },
        { type: 'pluginItem', attrs: { ...board, drawingId: 'd_3', caption: 'No item' } },
      ],
    };

    expect(collectNoteItemRefs(doc)).toEqual([
      { ...board, itemId: 'wb_1', drawingId: 'd_old', title: '', caption: 'Diagram' },
      { ...board, itemId: 'wb_2', drawingId: null, title: 'Sketch', caption: '' },
    ]);
    expect(collectNoteItemRefsFromJson(JSON.stringify(doc))).toEqual(collectNoteItemRefs(doc));
    expect(collectNoteItemRefsFromJson('{"pluginItem"')).toEqual([]);
    expect(collectNoteItemRefsFromJson(null)).toEqual([]);

    const withPictures = (first: string | null, second: string | null, imageStale = false) =>
      withItemPictures(
        doc,
        new Map([
          ['wb_1', { imageDrawingId: first, imageStale }],
          ['wb_2', { imageDrawingId: second, imageStale }],
        ]),
      ) as {
        content: Array<{
          attrs?: { drawingId?: string };
          content?: Array<{ attrs?: { drawingId?: string } }>;
        }>;
      };
    const updated = withPictures('d_new', 'd_2');
    expect(updated.content[0]?.attrs?.drawingId).toBe('d_new');
    expect(updated.content[1]?.content?.[0]?.attrs?.drawingId).toBe('d_2');
    // Original doc is unchanged.
    expect((doc.content[0] as { attrs: { drawingId: string } }).attrs.drawingId).toBe('d_old');
    expect(withPictures('d_old', null)).toBe(doc);
    expect(withItemPictures(doc, new Map())).toBe(doc);
    // One with nothing in it has no picture, unlike one whose picture is still to be made.
    expect(withPictures(null, null).content[0]?.attrs?.drawingId).toBeNull();
    expect(withPictures(null, null, true)).toBe(doc);
  });

  it('collects noteImage refs from ProseMirror JSON and Markdown', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'noteImage',
          attrs: { drawingId: 'drw_1', alt: 'Photo', caption: 'Board photo', pageNum: null },
        },
        {
          type: 'blockquote',
          content: [
            {
              type: 'noteImage',
              attrs: { cropId: 'crop_2', alt: 'Figure 3', caption: '', pageNum: 12 },
            },
          ],
        },
        {
          type: 'pluginItem',
          attrs: {
            pluginId: 'whiteboards',
            kind: 'board',
            itemId: 'wb_1',
            drawingId: 'drw_wb',
            caption: 'Linked sketch',
          },
        },
      ],
    };

    expect(collectNoteImageRefs(doc)).toEqual([
      { kind: 'drawing', drawingId: 'drw_1', label: 'Board photo', pageNum: null },
      { kind: 'crop', cropId: 'crop_2', label: 'Figure 3', pageNum: 12 },
    ]);

    expect(
      collectMarkdownMediaRefs(
        'Intro\n\n![Proof photo](fairuz-drawing:drw_9)\n\n![](fairuz-crop:crop_7)',
      ),
    ).toEqual([
      { kind: 'drawing', drawingId: 'drw_9', label: 'Proof photo', pageNum: null },
      { kind: 'crop', cropId: 'crop_7', label: 'Crop', pageNum: null },
    ]);
  });

  it('handles null or invalid JSON safely', () => {
    expect(serializeNoteContentJsonToMarkdown(null)).toBe('');
    expect(serializeNoteContentJsonToMarkdown('broken')).toBe('');
    expect(serializeProseMirrorToMarkdown(null)).toBe('');
  });
});
