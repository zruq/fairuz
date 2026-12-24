import { afterEach, describe, expect, it } from 'vite-plus/test';
import { threadDisplayTitle } from './default-titles.ts';
import {
  citationLabel,
  findPage,
  pageName,
  pageSpan,
  printedPage,
  shortPageName,
  usePageLabels,
} from './page-names.ts';
import { renderRichBlock, splitMarkdownBlocks } from './rich-text.ts';
import { describeToolCall } from './tool-labels.ts';

// Three roman pages, the book from 1, then a second part from 1 again.
const LABELS = ['i', 'ii', 'iii', '1', '2', '3', '4', '1', '2'];

function load(labels: string[]) {
  usePageLabels.getState().set([['book', labels]]);
}

afterEach(() => usePageLabels.getState().set([]));

describe('page names', () => {
  it('names pages as printed in the book, else by their place in the PDF', () => {
    load(LABELS);
    expect(pageName('book', 3)).toBe('iii');
    expect(pageName('book', 5)).toBe('2');
    expect(pageName('other', 5)).toBe('5');
    expect(pageName(null, 5)).toBe('5');
    load(['i', '2', '']);
    expect(printedPage('book', 2)).toBeNull();
    expect(pageName('book', 3)).toBe('3');
  });

  it('reads a typed number as printed first, then as a PDF page', () => {
    expect(findPage(LABELS, 'II', 9)).toBe(2);
    expect(findPage(LABELS, ' 3 ', 1)).toBe(6);
    expect(findPage(LABELS, '٣', 1)).toBe(6);
    expect(findPage(LABELS, '8', 1)).toBe(8);
    expect(findPage([], '٤٢', 1)).toBe(42);
    expect(findPage(LABELS, 'v', 1)).toBeNull();
    expect(findPage(LABELS, '0', 1)).toBeNull();
    expect(findPage(LABELS, '', 1)).toBeNull();
  });

  it('picks the nearest page when the book restarts its numbering', () => {
    expect(findPage(LABELS, '1', 5)).toBe(4);
    expect(findPage(LABELS, '1', 9)).toBe(8);
    expect(findPage(LABELS, '2', 9)).toBe(9);
  });

  it('renames only the page a stored label ends with', () => {
    load(LABELS);
    expect(citationLabel('Artin, p. 5', 'book', 5)).toBe('Artin, p. 2');
    expect(citationLabel('p. 5', 'book', 5)).toBe('p. 2');
    expect(citationLabel('Theorem 5', 'book', 5)).toBe('Theorem 5');
    expect(citationLabel('Artin, p. 2', 'book', 5)).toBe('Artin, p. 2');
    expect(citationLabel('Artin, p. 5', 'other', 5)).toBe('Artin, p. 5');
  });

  it('says out of how many a page is when Fairuz made the pages', () => {
    usePageLabels.getState().set(
      [['paged', ['', '7', '8–9']]],
      ['plain', 'paged'],
      [
        ['plain', 430],
        ['paged', 3],
      ],
    );
    expect(pageName('plain', 42)).toBe('42/430');
    expect(shortPageName('plain', 42)).toBe('42');
    expect(pageSpan('plain', 3, 5)).toBe('3–5/430');
    expect(citationLabel('Artin, p. 42', 'plain', 42)).toBe('Artin, p. 42/430');
    // The book says where its printed pages start.
    expect(pageName('paged', 2)).toBe('7');
    expect(pageName('paged', 1)).toBe('1/3');
    expect(describeToolCall('read_pdf_page', { resourceId: 'plain', pageNum: 3, toPage: 5 })).toBe(
      'Read pages 3–5/430',
    );
  });

  it('uses them in chat names and in what the tutor did', () => {
    load(LABELS);
    const chat = { title: 'Artin, p. 5', scope: 'anchor', resourceId: 'book', pageNum: 5 } as const;
    expect(threadDisplayTitle(chat)).toBe('Artin, p. 2');
    expect(describeToolCall('read_pdf_page', { resourceId: 'book', pageNum: 5 })).toBe(
      'Read page 2',
    );
  });

  it('shows them on citations, which still open the PDF page', () => {
    const [block] = splitMarkdownBlocks('See [p. 5].', false);
    const html = (page: string) =>
      renderRichBlock(block!, () => ({ page, title: 'PDF page 5' })).html;
    expect(html('2')).toMatch(/data-fairuz-page="5" title="PDF page 5"><bdi [^>]*>p\. 2</);
    expect(html('<b>')).toContain('p. &lt;b&gt;</bdi>');
  });
});
