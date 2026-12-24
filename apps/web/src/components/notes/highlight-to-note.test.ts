import type { Crop } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import {
  appendNodesToStoredNote,
  buildHighlightNoteNodes,
  extractNoteNodes,
} from './highlight-to-note.ts';
import { markdownToProseMirrorNodes } from './note-markdown.ts';

function makeCrop(overrides: Partial<Crop> = {}): Crop {
  return {
    id: 'crop_1',
    projectId: 'proj_1',
    resourceId: 'res_1',
    threadId: null,
    pageNum: 12,
    spot: { in: 'page', bbox: { x: 0.1, y: 0.2, width: 0.5, height: 0.1 }, boxes: [] },
    written: null,
    dpi: 216,
    captureKind: 'text_highlight',
    imagePath: null,
    extractedText: 'Every symmetric real matrix is orthogonally diagonalizable.',
    byTutor: false,
    onlyAsked: false,
    marginNote: null,
    createdAt: '2026-12-20T00:00:00Z',
    ...overrides,
  };
}

describe('highlight-to-note', () => {
  it('turns a text highlight into a blockquote with a crop-linked citation chip', () => {
    const nodes = buildHighlightNoteNodes({
      crop: makeCrop(),
      resource: { id: 'res_1', title: 'Linear Algebra Done Right' },
    });

    expect(nodes).toEqual([
      {
        type: 'blockquote',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Every symmetric real matrix is orthogonally diagonalizable. ',
              },
              {
                type: 'pdfCitation',
                attrs: {
                  resourceId: 'res_1',
                  pageNum: 12,
                  cropId: 'crop_1',
                  label: 'p. 12',
                },
              },
            ],
          },
        ],
      },
    ]);
  });

  it('keeps the formulas of a passage from a text', () => {
    const nodes = buildHighlightNoteNodes({
      crop: makeCrop({
        extractedText: 'So x2 grows.',
        written: 'So $x^2$ grows.',
        spot: { in: 'text', part: 0, start: 4, end: 14 },
      }),
      resource: { id: 'res_1', title: 'Calculus' },
    });
    const [quote] = nodes;
    expect(quote).toMatchObject({ type: 'blockquote' });
    expect(JSON.stringify(quote)).toContain('x^2');
    expect(quote!.content!.at(-1)!.content!.at(-1)).toMatchObject({ type: 'pdfCitation' });
  });

  it('includes a shortened PDF title in the citation when a project has multiple PDFs', () => {
    const nodes = buildHighlightNoteNodes({
      crop: makeCrop(),
      resource: {
        id: 'res_1',
        title: 'A Very Long Textbook Title About Spectral Theory',
      },
      includeResourceTitle: true,
    });

    const citation = nodes[0]?.content?.[0]?.content?.[1];
    expect(citation).toMatchObject({
      type: 'pdfCitation',
      attrs: {
        resourceId: 'res_1',
        pageNum: 12,
        cropId: 'crop_1',
        label: 'A Very Long Textbook Title…, p. 12',
      },
    });
  });

  it('turns an area crop with an image into a noteImage linked to the crop and page', () => {
    const nodes = buildHighlightNoteNodes({
      crop: makeCrop({
        captureKind: 'crop',
        imagePath: 'crops/crop_1.png',
        extractedText: 'Figure 3.2',
      }),
      resource: { id: 'res_1', title: 'Linear Algebra' },
    });

    expect(nodes).toEqual([
      {
        type: 'noteImage',
        attrs: {
          drawingId: null,
          cropId: 'crop_1',
          alt: 'Figure 3.2',
          caption: 'Figure 3.2',
          resourceId: 'res_1',
          pageNum: 12,
        },
      },
    ]);
  });

  it('appends copied note nodes (including prose, math, and callouts) after the highlight block', () => {
    const userNoteNodes = markdownToProseMirrorNodes('Remember $A = Q \\Lambda Q^T$.');
    const userNodes = buildHighlightNoteNodes({
      crop: makeCrop(),
      noteNodes: userNoteNodes,
      resource: { id: 'res_1', title: 'Linear Algebra' },
    });
    expect(userNodes).toHaveLength(2);
    expect(userNodes[1]?.type).toBe('paragraph');

    const tutorNoteNodes = markdownToProseMirrorNodes(
      '> **Note:**\n> Eigenvalues of $A$ are all real.',
    );
    const tutorNodes = buildHighlightNoteNodes({
      crop: makeCrop(),
      noteNodes: tutorNoteNodes,
      resource: { id: 'res_1', title: 'Linear Algebra' },
    });
    expect(tutorNodes).toHaveLength(2);
    expect(tutorNodes[1]).toMatchObject({
      type: 'callout',
      attrs: { tone: 'note' },
    });
  });

  it('extracts note nodes from content_json, skips empty starter docs, and falls back to markdown', () => {
    const contentDoc = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'From JSON' }] },
        { type: 'callout', attrs: { tone: 'note' }, content: [{ type: 'paragraph' }] },
      ],
    });
    expect(extractNoteNodes({ content: contentDoc, markdown: 'Ignored' })).toHaveLength(2);
    expect(
      extractNoteNodes({
        content: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
        markdown: 'Also ignored',
      }),
    ).toEqual([]);

    const fromMd = extractNoteNodes(
      { content: null, markdown: '> **Note:**\n> Migrated tutor callout.' },
      'res_1',
    );
    expect(fromMd[0]).toMatchObject({ type: 'callout', attrs: { tone: 'note' } });

    const brokenJson = extractNoteNodes({ content: '{bad', markdown: 'Fallback text' });
    expect(brokenJson[0]).toMatchObject({ type: 'paragraph' });
    expect(extractNoteNodes({ content: null, markdown: '   ' })).toEqual([]);
  });

  it('replaces an empty starter doc cleanly and appends to an existing stored note', () => {
    const noteNodes = extractNoteNodes({
      content: null,
      markdown: 'Key theorem for spectral decomposition.',
    });
    const nodes = buildHighlightNoteNodes({
      crop: makeCrop(),
      noteNodes,
      resource: { id: 'res_1', title: 'Linear Algebra' },
    });

    const fresh = appendNodesToStoredNote(
      JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
      '',
      nodes,
    );
    const freshDoc = JSON.parse(fresh.content) as { type: string; content: { type: string }[] };
    expect(freshDoc.content.map((n) => n.type)).toEqual(['blockquote', 'paragraph']);
    expect(fresh.markdown).toContain(
      '> Every symmetric real matrix is orthogonally diagonalizable. [p. 12]',
    );
    expect(fresh.markdown).toContain('Key theorem for spectral decomposition.');

    const appended = appendNodesToStoredNote(
      JSON.stringify({
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Ch. 7' }] },
        ],
      }),
      '# Ch. 7',
      nodes,
    );
    expect(appended.markdown).toContain('# Ch. 7');
    expect(appended.markdown).toContain(
      '> Every symmetric real matrix is orthogonally diagonalizable. [p. 12]',
    );
  });
});
