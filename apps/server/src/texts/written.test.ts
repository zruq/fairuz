import { type Element, isTag } from 'domhandler';
import { parseDocument } from 'htmlparser2';
import { describe, expect, it } from 'vite-plus/test';
import type { Stretch } from '@fairuz/contracts';
import { cutPart } from './cuts.ts';
import { piece, writePart } from './written.ts';

const bodyOf = (html: string) =>
  parseDocument(`<body>${html}</body>`).children.find((node): node is Element => isTag(node))!;
const written = (html: string, unseen?: Stretch[]) => writePart(bodyOf(html), unseen);
const markdown = (html: string, unseen?: Stretch[]) => written(html, unseen).markdown.trim();
const pagesOf = (
  html: string,
  printed: Array<{ at: number; picture?: number; label: string }> = [],
  label = '',
) => {
  const part = written(html);
  const marks = printed.map((mark) => ({ picture: 0, ...mark }));
  return cutPart(part, { printed: marks, label }).map((cut) => ({
    ...cut,
    text: piece(part, cut.from, cut.to),
  }));
};

describe('a text as the tutor gets it', () => {
  it('keeps headings, emphasis, lists and quotations', () => {
    expect(
      markdown(
        '<h2>On  method</h2><p>A <em>very</em> <b>short</b>\n text.</p><ol start="3"><li>One<ul><li>deep</li></ul></li><li>Two</li></ol><blockquote><p>Said</p><p>so</p></blockquote>',
      ),
    ).toBe(
      '## On method\n\nA *very* **short** text.\n\n3. One\n  - deep\n4. Two\n\n> Said\n> \n> so',
    );
  });

  it('writes tables and code so that they can still be read', () => {
    expect(
      markdown(
        '<table><thead><tr><th>x</th><th>y</th></tr></thead><tbody><tr><td><p>1</p></td><td>2<br>3</td></tr></tbody></table><pre>if a:\n  b()</pre>',
      ),
    ).toBe('| x | y |\n| --- | --- |\n| 1 | 2 3 |\n\n```\nif a:\n  b()\n```');
  });

  it('keeps the lines of code, also when each is an element', () => {
    const code = '```\nif a:\n    b()\n```';
    expect(markdown('<pre>\nif a:\n    b()\n\n</pre>')).toBe(code);
    expect(markdown('<pre><code>if a:<br>    b()</code></pre>')).toBe(code);
    expect(markdown('<pre><div>if a:</div><div>    b()</div></pre>')).toBe(code);
    expect(markdown('<pre><b>if</b> a:\n    <i>b</i>()\n</pre><p>c</p>')).toBe(`${code}\n\nc`);
  });

  it('writes formulas in LaTeX, indexes as such, and signs of notes', () => {
    expect(
      markdown(
        '<p>So <math><msup><mi>x</mi><mn>2</mn></msup></math> is 10<sup>6</sup>, H<sub>2</sub>O.<sup><a href="#n">1</a></sup></p><math display="block"><mi>y</mi></math>',
      ),
    ).toBe('So $x^2$ is 10^6, H_2O.[^1]\n\n$$y$$');
  });

  it('does not take money for a formula, but in code leaves it', () => {
    expect(markdown('<p>$5 or $6</p><pre>$HOME</pre>')).toBe('\\$5 or \\$6\n\n```\n$HOME\n```');
  });

  it('reads the words in a drawing, after the drawing', () => {
    const part = written(
      '<p>See</p><svg><title>A cell</title><text>Wall</text><g><text x="1">Core <tspan>of it</tspan></text></g></svg><p>end</p>',
    );
    expect(part.markdown).toBe('See\n\n![A cell](picture:1)\nWall\nCore of it\n\nend');
    const at = part.markdown.indexOf('Wall');
    // After “See” and the title, which count.
    expect([part.at[at], part.pictures[0]!.at]).toEqual([8, 3]);
    expect(part.length).toBe(23);
  });

  it('knows for each character where it is in the text', () => {
    const part = written('<h1>Ab c</h1><p>d <math><mi>x</mi><mi>y</mi></math> é.</p>');
    const at = (text: string) => {
      const index = part.markdown.indexOf(text);
      return [part.at[index], part.to[index + text.length - 1]];
    };
    expect(at('Ab')).toEqual([0, 2]);
    expect(at('c')).toEqual([2, 3]);
    expect(at('$xy$')).toEqual([4, 6]);
    expect(at('é')).toEqual([6, 7]);
    expect(part.length).toBe(8);
    expect(part.at).toHaveLength(part.markdown.length);
    expect(part.to).toHaveLength(part.markdown.length);
  });

  it('leaves out what nobody can see, and still counts it', () => {
    // “Seen”, “secret”, “end”.
    const html = '<p>Seen <span>secret</span> end</p>';
    expect(markdown(html, [[4, 10]])).toBe('Seen end');
    expect(written(html, [[4, 10]]).length).toBe(13);
    expect(markdown('<h2>No</h2><p>Yes</p>', [[0, 2]])).toBe('Yes');
    expect(markdown('<p>a<math><mi>b</mi></math>c</p>', [[1, 2]])).toBe('ac');
  });

  it('keeps a picture and a formula that only have something hidden beside or in them', () => {
    expect(markdown('<p>One <img src="a.png" alt="A cell"> two</p>', [[3, 6]])).toBe(
      'One ![A cell](picture:1)',
    );
    expect(markdown('<p>One <img src="a.png"> two</p>', [[2, 5]])).toBe('On o');
    const formula = '<math><mphantom><mi>b</mi></mphantom><mi>a</mi></math>';
    expect(markdown(`<p>${formula}</p>`, [[0, 1]])).toContain('a$');
  });

  it('counts a drawing within a drawing as part of it', () => {
    const { pictures } = written('<svg><svg><text>a</text></svg></svg><p>b</p><img src="c.png">');
    expect(pictures.map(({ at }) => at)).toEqual([0, 2]);
  });

  it('numbers a long list, and stops at some point to go deeper', { timeout: 5_000 }, () => {
    const list = markdown(`<ol start="3">${'<li>a</li>'.repeat(60_000)}</ol>`);
    expect(list).toMatch(/^3\. a\n4\. a\n/);
    expect(list).toMatch(/\n60002\. a$/);
    const deep = `${'<blockquote>'.repeat(300)}${'<p>a</p>'.repeat(5_000)}${'</blockquote>'.repeat(300)}`;
    expect(markdown(deep).length).toBeLessThan(300_000);
  });

  it('names pictures by their number on the page', () => {
    const text = 'word '.repeat(300);
    const image = (alt: string) => `<p>${text} <img src="a.png" alt="${alt}"></p>`;
    const pages = pagesOf(`${image('one')}${image('two')}${image('three')}`);
    const named = pages.map((page) => page.text.match(/!\[.*?\)/g));
    expect(named).toEqual([['![one](picture:1)'], ['![two](picture:1)'], ['![three](picture:1)']]);
    expect(pages.map(({ start }) => start.picture)).toEqual([0, 1, 2]);
  });
});

describe('the pages of a text', () => {
  const words = (count: number, word = 'word') =>
    Array.from({ length: count }, () => word).join(' ');
  const paragraphs = (count: number, length = 80) => `<p>${words(length)}.</p>`.repeat(count);

  it('are about as long as those of a book, and leave nothing out', () => {
    const html = paragraphs(40);
    const pages = pagesOf(html);
    for (const { text } of pages.slice(0, -1)) {
      expect(text.length).toBeGreaterThan(1100);
      expect(text.length).toBeLessThan(3000);
    }
    expect(pages.map(({ text }) => text).join('\n\n')).toBe(markdown(html));
    expect(pages[0]!.start).toEqual({ at: 0, picture: 0 });
  });

  it('begin with a heading when there is one near', () => {
    const pages = pagesOf(`${paragraphs(5)}<h2>Next</h2>${paragraphs(5)}`);
    expect(pages[1]!.text).toMatch(/^## Next/);
  });

  it('cut a paragraph longer than a page after a sentence, never in a formula', () => {
    const formula = '<math><mi>a</mi><mo>+</mo><mi>b</mi></math>';
    const pages = pagesOf(`<p>${`${words(30)} ${formula}. `.repeat(60)}</p>`);
    expect(pages.length).toBeGreaterThan(3);
    for (const { text } of pages) {
      expect(text).toMatch(/\.$/);
      expect((text.match(/\$/g) ?? []).length % 2).toBe(0);
    }
  });

  it('are those of the printed book where it says so', () => {
    const page = `${words(100)}.`;
    const count = page.replace(/\s/g, '').length;
    const pages = pagesOf(
      `<p>${page} ${page} ${page}</p>`,
      [
        { at: count, label: '12' },
        { at: count * 2, label: '13' },
      ],
      '11',
    );
    expect(pages.map(({ label }) => label)).toEqual(['11', '12', '13']);
    expect(pages.map(({ start }) => start.at)).toEqual([0, count, count * 2]);
  });

  it('are not cut at pictures in a line, such as formulas that are pictures', () => {
    const line = `<p>So <img src="x.svg" alt="x"> is <img src="y.svg" alt="y">.</p>`;
    expect(pagesOf(line.repeat(200)).length).toBeLessThan(8);
  });

  it('are as many as its pictures for a chapter of scans', () => {
    const pages = pagesOf('<div><img src="1.jpg" alt="A page"></div><p>7</p>'.repeat(40));
    expect(pages).toHaveLength(40);
    expect(pages.map(({ start }) => start.picture)).toEqual(pages.map((_, i) => i));
    expect(pages[22]!.text).toBe('![A page](picture:1)\n\n7');
  });

  it('have the numbers of printed ones also when those are pictures', () => {
    const plates = '<p><img src="1.jpg" alt="A plate"></p>'.repeat(4);
    const pages = pagesOf(
      plates,
      [0, 1, 2, 3].map((picture) => ({ at: 0, picture, label: `p${picture + 1}` })),
    );
    expect(pages.map(({ label }) => label)).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it('are never two at one place, however many empty rows there are', () => {
    for (const empty of ['<tr><td></td></tr>', '<hr>', '<li></li>']) {
      const html = `<p>Before.</p>${empty.startsWith('<tr') ? `<table>${empty.repeat(2000)}</table>` : empty.repeat(3000)}<p>After.</p>`;
      const pages = pagesOf(html);
      const starts = pages.map(({ start }) => `${start.at} ${start.picture}`);
      expect(new Set(starts).size).toBe(starts.length);
      expect(pages.at(-1)!.text).toContain('After.');
    }
  });

  it('are one for a part with nothing in it', () => {
    expect(pagesOf('')).toHaveLength(1);
  });
});
