// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { renderRichInline } from './rich-text.ts';
import { fragmentToQuoteText } from './side-chat.ts';
import { findQuoted, placeInReply } from './text-matches.ts';

function element(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
}
const found = (root: Element, quote: string) =>
  findQuoted(root, quote)?.toString().replace(/\s+/g, ' ').trim() ?? null;

describe('findQuoted', () => {
  const reply = element(`
    <p>It <strong>looks</strong> simple because the work was done earlier.</p>
    <ul><li>Kernel of a map<ul><li>what goes to zero</li></ul></li><li>Its image.</li></ul>
    <h3>Kernel</h3><table><tr><td>f</td><td>1</td></tr></table>
    <p>Informally, n is large.</p><p>The Kernel of f is a subgroup, by step 1.</p>`);

  it('finds the words themselves, also over marks and parts of a word', () => {
    expect(found(reply, 'looks simple')).toBe('looks simple');
    expect(found(reply, 'ooks simple because the wor')).toBe('ooks simple because the wor');
    expect(found(reply, 'So it is')).toBeNull();
    expect(found(reply, '…')).toBeNull();
  });

  it('finds them in an entry with entries of its own, and over several', () => {
    expect(found(reply, '- Kernel of a map')).toBe('Kernel of a map');
    expect(found(reply, '- Kernel of a map\n\n- what goes to zero\n\n- Its image.')).toBe(
      'Kernel of a mapwhat goes to zeroIts image',
    );
  });

  it('is not misled by a heading, a cell or a letter in another word', () => {
    expect(found(reply, 'The Kernel of f is a subgroup, by step 1.')).toBe(
      'The Kernel of f is a subgroup, by step 1',
    );
    expect(found(reply, 'n')).toBe('n');
    expect(findQuoted(reply, 'n')?.startContainer.textContent).toContain('Informally');
    expect(found(reply, '\n| f | 1 |\n')).toBe('f1');
  });

  it('goes to the place that was quoted when the words are there more than once', () => {
    const river = element(
      '<p>It carries sand along.</p><p>A sandy bank.</p><p>So it carries sand, too.</p>',
    );
    const select = (at: number, words: string) => {
      const text = river.children[at]!.firstChild as Text;
      const range = document.createRange();
      range.setStart(text, text.data.indexOf(words));
      range.setEnd(text, text.data.indexOf(words) + words.length);
      return range;
    };
    const goesTo = (at: number, words: string) => {
      const place = placeInReply(river, words, select(at, words));
      const range = findQuoted(river, words, place);
      return [place, [...river.children].findIndex((p) => p.contains(range!.startContainer))];
    };
    expect(goesTo(0, 'carries sand')).toEqual([undefined, 0]);
    expect(goesTo(2, 'carries sand')).toEqual(['2', 2]);
    // Part of a word, with the whole word somewhere else.
    expect(goesTo(1, 'sand')).toEqual(['2', 1]);
    expect(goesTo(2, 'sand')).toEqual(['3', 2]);
    // The reply was written anew, with fewer of them.
    expect(findQuoted(river, 'carries sand', '7')?.toString()).toBe('carries sand');
  });

  it('finds what was cut to its length', () => {
    expect(found(reply, 'It looks simple because…')).toBe('It looks simple because');
  });

  it('goes through formulas, links and scripts without spaces', () => {
    const tex = (source: string) =>
      `<span class="katex"><annotation encoding="application/x-tex">${source}</annotation></span>`;
    const other = element(`<p>Let ${tex('x^2')} be even.</p><p>群是一个集合。</p><p>كل زمرة</p>
      <p>See <span data-fairuz-pdf="r" data-fairuz-page="8">p. 6</span> first.</p>`);
    expect(findQuoted(other, 'Let $x^2$ be')?.toString()).toContain('be');
    expect(findQuoted(other, '$x^2$')).not.toBeNull();
    expect(found(other, '一个集合')).toBe('一个集合');
    expect(found(other, 'زمرة')).toBe('زمرة');
    expect(found(other, 'See [p. 6](fairuz-resource:r#page=8) first')).toBe('See p. 6 first');
    expect(found(other, 'See [p. 6](fairuz-resource:r#page=8 "a set (here)") first')).toBe(
      'See p. 6 first',
    );
  });
});

describe('words of a reply', () => {
  const words = element(
    'On [0, 1] use snake_case, see <span data-fairuz-pdf="res_1" data-fairuz-page="81">p. 63</span>',
  );

  it('keep their brackets as Markdown, and do not become a formula', () => {
    const quote = fragmentToQuoteText(words);
    expect(quote).toBe('On \\[0, 1] use snake\\_case, see [p. 63](fairuz-resource:res_1#page=81)');
    expect(renderRichInline(quote)).not.toContain('katex');
    const named = element(
      '<i data-fairuz-ref-kind="pdf" data-fairuz-ref-id="r">Part 1 [draft]</i>',
    );
    expect(fragmentToQuoteText(named)).toBe('[Part 1 [draft]](fairuz-ref:pdf/r)');
    const place = element(
      '<span data-fairuz-pdf="r" data-fairuz-page="8">On [0, 1] and snake_case, p. 6</span>',
    );
    expect(fragmentToQuoteText(place)).toBe(
      '[On [0, 1] and snake\\_case, p. 6](fairuz-resource:r#page=8)',
    );
  });

  it('are copied as they read', () => {
    expect(fragmentToQuoteText(words, { plain: true })).toBe('On [0, 1] use snake_case, see p. 63');
  });
});
