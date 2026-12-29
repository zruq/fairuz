import { describe, expect, it } from 'vite-plus/test';
import {
  type CitationNamer,
  linksAsWords,
  normalizeMathDelimiters,
  renderCitedPlace,
  renderRichBlock,
  renderRichInline,
  splitMarkdownBlocks,
} from './rich-text.ts';

describe('rich-text delimiter normalization, block splitting, and Bidi/LaTeX rendering', () => {
  it('normalizes \\(...\\) and \\[...\\] while preserving escaped \\$, fenced code, inline code, and unclosed streaming fences', () => {
    const input = [
      String.raw`Cost is \$5 to \$10 while \(A v = \lambda v\) holds.`,
      'Inline code `\\(not_math\\)` and ``$5`` remain untouched.',
      '```python',
      '# raw LaTeX inside code fence: \\(x + y\\) and \\[z\\]',
      'price = "$15"',
      '```',
      String.raw`\[ \det(A - \lambda I) = 0 \]`,
    ].join('\n\n');

    const normalized = normalizeMathDelimiters(input);
    expect(normalized).toContain(String.raw`\$5`);
    expect(normalized).toContain(String.raw`\$10`);
    expect(normalized).toContain(String.raw`$A v = \lambda v$`);
    expect(normalized).toContain('`\\(not_math\\)`');
    expect(normalized).toContain('# raw LaTeX inside code fence: \\(x + y\\) and \\[z\\]');
    expect(normalized).toContain('$$\n\\det(A - \\lambda I) = 0\n$$');

    const tildes = '~~~ a ~ b\n\\(c\\)\n~~~\n';
    expect(normalizeMathDelimiters(tildes)).toBe(tildes);

    // Unclosed streaming code fence stays protected
    const streamingFence = '```tex\n\\(a + b\\)\n';
    expect(normalizeMathDelimiters(streamingFence)).toBe(streamingFence);
  });

  it('splits completed blocks vs active streaming tail and defers incomplete Mermaid fences', () => {
    const streamingDoc = [
      'First Arabic paragraph: في الجبر الخطي نتحقق من \\(\\det(A - \\lambda I) = 0\\).',
      '```mermaid\nflowchart LR\n  A --> B',
    ].join('\n\n');

    const blocks = splitMarkdownBlocks(streamingDoc, true);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.complete).toBe(true);
    expect(blocks[1]?.kind).toBe('mermaid');
    expect(blocks[1]?.complete).toBe(false);

    const pendingMermaid = renderRichBlock(blocks[1]!);
    expect(pendingMermaid.mermaidSource).toBeNull();
    expect(pendingMermaid.html).toContain('Streaming Mermaid');

    const closedDoc = `${streamingDoc}\n\`\`\``;
    const closedBlocks = splitMarkdownBlocks(closedDoc, false);
    const renderedMermaid = renderRichBlock(closedBlocks[1]!);
    expect(renderedMermaid.mermaidSource).toContain('flowchart LR');
  });

  it('renders Bidi dir="auto", LTR-isolated KaTeX math, clickable [p. N] citations, and escapes raw HTML XSS', () => {
    const blocks = splitMarkdownBlocks(
      String.raw`مثال عربي مع \(\lambda_1\) و [p. 2] و <script>alert(1)</script> بتكلفة \$15.`,
      false,
    );
    expect(blocks).toHaveLength(1);
    const rendered = renderRichBlock(blocks[0]!);
    expect(rendered.html).toContain('dir="auto"');
    expect(rendered.html).toContain('class="fairuz-math-inline" dir="ltr"');
    expect(rendered.html).toContain('katex');
    expect(rendered.html).toContain('data-fairuz-page="2"');
    expect(rendered.html).toContain('$15');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;');
  });

  it('blocks javascript:/data: links and remote image pixels while allowing https links safely', () => {
    const blocks = splitMarkdownBlocks(
      'See [safe](https://example.com/math) and [xss](javascript:alert(1)) and ![tracker](https://evil.example/pixel.png).',
      false,
    );
    expect(blocks).toHaveLength(1);
    const rendered = renderRichBlock(blocks[0]!);
    expect(rendered.html).toContain(
      '<a href="https://example.com/math" target="_blank" rel="noopener noreferrer">safe</a>',
    );
    expect(rendered.html).not.toContain('javascript:');
    expect(rendered.html).toContain('<span>xss</span>');
    expect(rendered.html).not.toContain('<img');
    expect(rendered.html).toContain('[image: <bdi>tracker</bdi>]');
  });

  it('does not let a stray backtick disable math normalization for the rest of the message', () => {
    const input =
      String.raw`Watch out for a stray ` +
      '`' +
      String.raw` backtick before \(a^2 + b^2 = c^2\) and \[E = mc^2\].`;
    const normalized = normalizeMathDelimiters(input);
    expect(normalized).toContain('$a^2 + b^2 = c^2$');
    expect(normalized).toContain('$$\nE = mc^2\n$$');
    expect(normalizeMathDelimiters('A ` here.\n\n\\(x\\) and a ` there.')).toContain('$x$');

    // Matched double-backtick inline code containing a single backtick still stays protected.
    const matched = 'Inline ``code with ` tick and \\(raw\\)`` then \\(x + 1\\).';
    const normalizedMatched = normalizeMathDelimiters(matched);
    expect(normalizedMatched).toContain('``code with ` tick and \\(raw\\)``');
    expect(normalizedMatched).toContain('$x + 1$');
  });

  it('does not render currency prices as KaTeX math while preserving inline math', () => {
    const blocks = splitMarkdownBlocks(
      'The paperback is $15 and the hardcover is $30 (range $15-$30), while $x = 2$ and $\\lambda$ are math.',
      false,
    );
    expect(blocks).toHaveLength(1);
    const rendered = renderRichBlock(blocks[0]!);
    expect(rendered.html).toContain('$15 and the hardcover is $30 (range $15-$30)');
    expect(rendered.html).toContain('class="fairuz-math-inline" dir="ltr"');
    // Only the two real math expressions ($x = 2$ and $\lambda$) should render with KaTeX.
    const mathCount = rendered.html.match(/class="fairuz-math-inline"/g)?.length ?? 0;
    expect(mathCount).toBe(2);
  });

  it('leaves dollar signs and quotes in a formula as LaTeX', () => {
    for (const tex of ['\\text{for \\$5}', "\\text{``a'' or ``b''}"]) {
      const [block] = splitMarkdownBlocks(`Say $${tex}$ and \`code\`.`);
      const html = renderRichBlock(block!).html.replaceAll('&#x27;', "'");
      expect(html).toContain(`<annotation encoding="application/x-tex">${tex}</annotation>`);
      expect(html).toContain('<code>code</code>');
      expect(html).not.toContain('FAIRUZ');
    }
  });

  it('takes each formula for itself, whatever is before and after it', () => {
    const formulas = (markdown: string) => {
      const html = splitMarkdownBlocks(markdown).map((block) => renderRichBlock(block).html);
      expect(html.join('')).not.toContain('FAIRUZ');
      const sources = html.join('').matchAll(/<annotation[^>]*>([^<]*)</g);
      return Array.from(sources, ([, tex]) =>
        tex!.replaceAll('&#x27;', "'").replaceAll('&quot;', '"'),
      );
    };
    expect(formulas('\\(a\\)\\(b\\)\\(c\\) and $d$$e$$f$')).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(formulas('It is sold (for $10) with $$p=10$$ ($q$ falls)')).toEqual(['p=10', 'q']);
    expect(formulas('A ticket is $5 (or \\(x\\) each)')).toEqual(['x']);
    for (const text of [
      'It costs $5. The number of tickets ($n$) is open.',
      'Each costs $5, so **$n$** is open.',
      'It costs $5 a day, or c=$n$ in all.',
      '价格是$5，其中$n$是数量',
      'It costs $5. **$n$ tickets** are left.',
      'It costs $5, and "$n$" or [$n$] is open.',
      'السعر $5، والعدد «$n$»',
      'It costs 5$. The number of tickets ($n$) is open.',
      'It costs $5 ($n$) or 5$/kg ($n$)',
      'It costs 5$/kg ($$n$$)',
      '价格是5$，其中$n$是数量',
      'Cela coûte 5$, voir [p. 3], ou 10$. Il y en a $n$.',
    ]) {
      expect(new Set(formulas(text)), text).toEqual(new Set(['n']));
    }
    expect(formulas('$2n$th, $17 mod 5$, $2^*$ and 设$AB$是')).toEqual([
      '2n',
      '17 mod 5',
      '2^*',
      'AB',
    ]);
    // Typed as `\\(x\\)` and `\\[x\\]`, where only dollar signs make a formula.
    expect(formulas('Why is \\\\(x^2\\\\) so, or \\\\\\[a+b\\\\]? \\\\`a$b$`')).toEqual([]);
    expect(formulas('A \\`tick\\` with \\`$x$\\` in it')).toEqual(['x']);
    expect(formulas('\\[a \\\\[2pt] b\\]')).toEqual(['a \\\\[2pt] b']);
    // Quotes in two formulas are not code from the one to the other, but code is still code.
    expect(formulas("$\\text{``a''}$ and \\(\\text{`b'}\\) in `$c$`")).toEqual([
      "\\text{``a''}",
      "\\text{`b'}",
    ]);
    expect(formulas('For $5, set `$HOME` and `$PATH`, or $5: `$x`')).toEqual([]);
    expect(formulas('It costs $5$$x$$')).toEqual(['x']);
    expect(formulas('A $($ opens $[0, 1)$')).toEqual(['(', '[0, 1)']);
    expect(formulas('From $5–\\(x\\)–$y$')).toEqual(['x', 'y']);
    for (const price of ['$5, so', '$5/day, so', '(at $5) and', '$5، و']) {
      expect(formulas(`It costs ${price} ($-x$) is less`), price).toEqual(['-x']);
    }
    for (const tex of ['y', '\\pi', '{y}']) {
      expect(formulas(`It costs $5, or c=$${tex}$`)).toEqual([tex]);
    }
    // But nothing is lost that only looks a little like a price.
    expect(formulas('The $a, bc$th and the $1, 2, 3$rd')).toEqual(['a, bc', '1, 2, 3']);
    for (const tex of ['L = ab^*', 'F = ma', '17 mod 5', '1, 2, 3', '3 = ab', '1, "a"', '2, ab*']) {
      for (const text of [`$${tex}$ is`, `|a|$${tex}$|`, `$${tex}$[p. 3]`, `$${tex}$(see)`]) {
        expect(formulas(text), text).toEqual([tex]);
      }
    }
    expect(formulas('$$\na\n\n\\text{\\(b\\)}\n$$\n\n\\[c\\]')).toEqual([
      'a\n\n\\text{\\(b\\)}',
      'c',
    ]);
  });

  it('renders fairuz-ref mentions as links of the app, which have no address', () => {
    const blocks = splitMarkdownBlocks(
      'Look at [Groups <b>](fairuz-ref:plugin_item/pi%22x) and [bad](fairuz-ref:thread/t1).',
      false,
    );
    const rendered = renderRichBlock(blocks[0]!);
    expect(rendered.html).toContain(
      '<span role="link" tabindex="0" class="fairuz-link" dir="auto" data-fairuz-ref-kind="plugin_item" data-fairuz-ref-id="pi&quot;x">Groups &lt;b&gt;</span>',
    );
    expect(rendered.html).not.toContain('href="fairuz-ref');
    expect(rendered.html).toContain('<span>bad</span>');
  });

  it('draws the pictures of Fairuz where a text can have some, and only words elsewhere', () => {
    const render = (text: string, url: string | null = 'http://a/1?t=1&u="', isButton = false) => {
      const [block] = splitMarkdownBlocks(text);
      const drawn = { urlOf: () => url, isButton };
      return renderRichBlock(block!, undefined, undefined, false, drawn).html;
    };
    const picture = '![A "graph" of $x_1$ <b>](fairuz-drawing:drw_1)';
    const html = render(picture);
    expect(html).toContain('src="http://a/1?t=1&amp;u=&quot;"');
    expect(html).toContain('alt="A &quot;graph&quot; of x_1 &lt;b&gt;"');
    expect(html).not.toContain('<button');
    expect(render(picture, null, true)).toContain('[image: ');
    expect(render(picture, undefined, true)).toContain('<button type="button"');
    // Nothing from the web, and nothing in code.
    expect(render('![A cat](https://a.b/cat.png)')).not.toContain('<img');
    expect(render('`![A](fairuz-drawing:drw_1)`')).not.toContain('<img');
    // Nor any that the search for pictures in a text doesn't find: nobody would know of them.
    for (const unknown of [
      '![A][r]\n\n[r]: fairuz-drawing:drw_1',
      '![A](fairuz-drawing:drw_1 (b))',
      // A formula or a page is one word by the time that Markdown is read.
      '![A [b $[c]$]](fairuz-drawing:drw_1)',
      '![A [b [p. 2]]](fairuz-drawing:drw_1)',
    ]) {
      expect(render(unknown)).toContain('A');
      expect(render(unknown)).not.toContain('<img');
    }
    // Several by themselves stand side by side.
    expect(render('![A](fairuz-drawing:a)\n![B](fairuz-drawing:b)')).toContain('fairuz-drawings');
    expect(render('![A](fairuz-drawing:a) or ![B](fairuz-drawing:b)')).not.toContain(
      'fairuz-drawings',
    );
    const [block] = splitMarkdownBlocks(picture);
    expect(renderRichBlock(block!).html).not.toContain('<img');
  });

  describe('citation links', () => {
    // PDF page 63 is printed 47, and PDF page 81 is printed 63.
    const namer: CitationNamer = (page, pdf) =>
      pdf === 'gone' ? null : { page: { 63: '47', 81: '63' }[page] ?? String(page) };
    const render = (md: string, streaming = false) =>
      splitMarkdownBlocks(md, streaming)
        .map((block) => renderRichBlock(block, namer).html)
        .join('');
    const text = (html: string) => html.replace(/<[^>]*>/g, '').trim();
    const LINK = '[p. 63](fairuz-resource:res_245c89ea8716#page=81)';
    const page = (name: string) =>
      `<bdi dir="ltr" class="whitespace-nowrap">p. ${name}</bdi></span>`;
    const SHOWN = `<span role="link" tabindex="0" class="fairuz-link" data-fairuz-page="81" data-fairuz-pdf="res_245c89ea8716">${page('63')}`;

    it('take the PDF and page from the link, never from its text', () => {
      const html = render(`stated on ${LINK}:`);
      expect(html).toContain(`stated on ${SHOWN}:`);
      expect(html).not.toContain('fairuz-resource');
      expect(render('[p. 5](fairuz-resource:res_245c89ea8716#page=81)')).toContain(SHOWN);
      expect(render('[[p. 63]](fairuz-resource:res_245c89ea8716#page=81)')).toContain(SHOWN);
      // Without a page in the link there is none to open.
      expect(render('see [p. 63](fairuz-resource:res_1)')).toBe(
        '<p dir="auto">see <span>p. 63</span></p>\n',
      );
    });

    it('leave bare citations as they were', () => {
      const html = render(`[p. 63] and ${LINK}`);
      expect(html).toContain(`data-fairuz-page="63">${page('47')}`);
      expect(html).toContain(SHOWN);
    });

    it('have the name of the place in them, before the page', () => {
      const cite = (label: string) => text(render(`[${label}](fairuz-resource:res_1#page=81)`));
      expect(render('see [§13 *Bases*, p. 63](fairuz-resource:res_1#page=81).')).toContain(
        `data-fairuz-pdf="res_1">§13 <em>Bases</em>, ${page('63')}.`,
      );
      expect(cite('Theorem 2, p. 81')).toBe('Theorem 2, p. 63');
      expect(cite('**Artin**, p. 63')).toBe('Artin, p. 63');
      expect(cite('**p. 63**')).toBe('p. 63');
      expect(cite('Lemma 4 (page 63)')).toBe('Lemma 4 (p. 63)');
      expect(cite('What is a “group”? p. 63')).toBe('What is a “group”? p. 63');
      expect(cite('pp. 63–64')).toBe('p. 63');
      expect(cite('ص. 63')).toBe('p. 63');
      expect(cite('63')).toBe('p. 63');
    });

    it('stay the words of a sentence that they are on, with the page on hover', () => {
      const html = render('He must not be [hated](fairuz-resource:res_1#page=81), he says.');
      expect(text(html)).toBe('He must not be hated, he says.');
      expect(html).toContain('data-fairuz-pdf="res_1" title="p. 63">hated</span>');
      expect(text(render('[p groups](fairuz-resource:res_1#page=81)'))).toBe('p groups');
      const { html: printed } = renderRichBlock(
        splitMarkdownBlocks('[hated](fairuz-resource:res_1#page=81)')[0]!,
        () => ({ page: '63', title: 'PDF page 81' }),
      );
      expect(printed).toContain('title="p. 63 · PDF page 81"');
    });

    it('are called the same in a note, with the page they have now', () => {
      const called = (label: string) => text(renderCitedPlace(label, '63'));
      expect(called('Artin, p. 42')).toBe('Artin, p. 63');
      expect(called('Theorem 2')).toBe('Theorem 2');
      // They are kept as plain text.
      expect(called('__init__, p. 5')).toBe('__init__, p. 63');
      expect(called('2*3*4, p. 5')).toBe('2*3*4, p. 63');
      expect(called('path C:\\')).toBe('path C:\\');
      expect(called('p. 5')).toBe('p. 63');
      expect(called('On [0, 1) and C*-algebras, p. 5')).toBe('On [0, 1) and C*-algebras, p. 63');
      expect(renderCitedPlace('On $B$', '63')).toContain('class="katex"');
      expect(renderCitedPlace('A', '63')).not.toContain('role=');
    });

    it('keep what the tutor wrote around the page', () => {
      const cite = (label: string) => text(render(`[${label}](fairuz-resource:res_1#page=81)`));
      expect(cite('Chapter 3 – p. 5')).toBe('Chapter 3 – p. 63');
      expect(cite('Theorem 2 on p. 5')).toBe('Theorem 2 on p. 63');
      expect(cite('the proof (see p. 5)')).toBe('the proof (see p. 63)');
      expect(cite('المبرهنة 2، ص 5')).toBe('المبرهنة 2، p. 63');
      expect(cite('1984, p. 5')).toBe('1984, p. 63');
      expect(cite('“Sets, p. 5”')).toBe('“Sets, p. 63”');
      expect(cite('"Sets, p. 5".')).toBe('&quot;Sets, p. 63&quot;.');
      expect(cite('Preface, p. xii')).toBe('Preface, p. 63');
      expect(cite('Preface, page xii')).toBe('Preface, p. 63');
      for (const words of ['ideal of a PID', 'the number pi', 'a PC', 'at 5 p.m.', '3 pm']) {
        expect(cite(words)).toBe(words);
      }
      expect(render('[**§13, p. 5**](fairuz-resource:res_1#page=81)')).toContain(
        '<strong>§13, <bdi dir="ltr" class="whitespace-nowrap">p. 63</bdi></strong></span>',
      );
    });

    it('are only words where nothing opens them', () => {
      const [block] = splitMarkdownBlocks(
        `[Lemma 4, p. 63](fairuz-resource:res_1#page=81), [p. 63] and [My note](fairuz-ref:note/n1)`,
      );
      const { html } = renderRichBlock(block!, namer, { pages: false, items: false });
      expect(text(html)).toBe('Lemma 4, p. 63, p. 47 and My note');
      expect(html).not.toMatch(/role=|tabindex|data-fairuz/);
    });

    it('stay plain text when the PDF is not in the project', () => {
      const html = render('see [p. 63](fairuz-resource:gone#page=81)');
      expect(html).toBe('<p dir="auto">see <span>p. 63</span></p>\n');
    });

    it('stay as written in code', () => {
      for (const md of [`Write \`${LINK}\`.`, `\`\`\`\n${LINK}\n\`\`\``, `    ${LINK}`]) {
        const html = renderRichBlock(
          { index: 0, text: md, complete: true, kind: md.startsWith('```') ? 'code' : 'prose' },
          namer,
        ).html;
        expect(html).toContain(LINK);
        expect(html).not.toContain('role="link"');
      }
    });

    it('are found in no time while they stream in', () => {
      const nested = `[the call ${'f(first argument, '.repeat(30)}${')'.repeat(30)} gives `.repeat(
        20,
      );
      const dollars = `[prices ${'$5 or '.repeat(300)}(`;
      const brackets = `[a ${'[$('.repeat(300)}`;
      // The time of the processor. On a busy computer, the clock goes on without it.
      const began = process.threadCpuUsage();
      for (const hostile of [nested, dollars, brackets]) render(hostile, true);
      expect(process.threadCpuUsage(began).user).toBeLessThan(1_000_000);
    });

    it('cannot be faked with HTML', () => {
      const html = render('<fairuz-cite pdf="x" page="1">hi</fairuz-cite>');
      expect(html).not.toContain('role="link"');
      expect(render('<fairuz-item kind="note" id="x">hi</fairuz-item>')).not.toContain('role=');
      expect(render('[a](fairuz-resource:%22onclick=%22x#page=1)')).toContain(
        'data-fairuz-pdf="&quot;onclick=&quot;x"',
      );
    });

    it('never show raw or wrong text while streaming in', () => {
      const full = `It is stated on ${LINK}: next`;
      for (let end = 1; end <= full.length; end++) {
        const shown = text(render(full.slice(0, end), true));
        expect('It is stated on p. 63: next'.startsWith(shown), shown).toBe(true);
      }
      for (const words of [
        String.raw`"f(x) is \"so\" … \"a\""`,
        '"the "so" list"',
        String.raw`"see \[12\] and \(x\) in $y$"`,
        '“A list”',
        '"A list”',
        '"A\nlist"',
      ]) {
        const titled = `By [p. 63](fairuz-resource:res_1#page=81 ${words}): next (1), "as [p. 63](fairuz-resource:res_1#page=81 "b") says").`;
        const read = 'By p. 63: next (1), "as p. 63 says").';
        for (let end = 1; end <= titled.length; end++) {
          const shown = text(render(titled.slice(0, end), true));
          expect(read.startsWith(shown.replaceAll('&quot;', '"')), shown).toBe(true);
        }
        expect(text(render(titled)).replaceAll('&quot;', '"')).toBe(read);
      }
      const named =
        'Read [§13 Bases (of a topology), p. 63](fairuz-resource:res_1#page=81 "a b"). Next';
      for (let end = 1; end <= named.length; end++) {
        const shown = text(render(named.slice(0, end), true));
        expect('Read §13 Bases (of a topology), p. 63. Next'.startsWith(shown), shown).toBe(true);
      }
      expect(text(render('by [Theorem 2](fairuz-res', true))).toBe('by Theorem 2');
      for (const link of [
        '[§13 Basis [draft], p. 63](fairuz-resource:res_1#page=81)',
        '[1.2 Sets, p. 63](fairuz-resource:res_1#page=81)',
        '[“Sets”, p. 63](fairuz-resource:res_1#page=81)',
        '[Group theory](https://en.wikipedia.org/wiki/Group_(mathematics))',
        '[The $5 rule, p. 63](fairuz-resource:res_1#page=81) is known for $9 too',
        '[The $5 rule](https://example.org/rule) is known',
      ]) {
        const read = text(render(`See ${link}. Next`));
        // Until the first letter, a number can also begin an interval.
        for (let end = link.search(/\p{L}/u) + 5; end <= link.length; end++) {
          const shown = text(render(`See ${link}`.slice(0, end), true));
          expect(read.startsWith(shown), `${shown} in ${read}`).toBe(true);
        }
      }
      expect(render('on [Lemma on $[0,1)$, p. 63](fairuz-res', true)).toMatch(/on Lemma on <span/);
      for (const said of ['on [a, b) we', 'In `list[index', 'It [reads $HOME first] and then']) {
        expect(text(render(said, true))).toBe(said);
      }
      expect(text(render('on [0, 1', true))).toBe('on [0, 1');
      const aside = `[Note: ${'this goes on '.repeat(12)}`;
      expect(text(render(aside, true))).toBe(aside.trim());
      expect(text(render('on [0, 1[ we', true))).toBe('on [0, 1[ we');
      expect(render('see [p. 63] and', true)).toContain(page('47'));
      expect(render('see [p. 63]')).toContain(page('47'));
    });
  });

  it('lets each item of a list run its own way, as each makes the room for its sign', () => {
    const render = (md: string) => renderRichBlock(splitMarkdownBlocks(md, false)[0]!).html;
    const list = render('1. أولاً\n2. two');
    expect(list.match(/<li dir="auto">/g)).toHaveLength(2);
    // Its own would be left to right whatever is in it, as it only looks at words of its own.
    expect(list).toContain('<ol>');
  });

  it('lets the columns of a table begin where its language does', () => {
    const [table] = splitMarkdownBlocks('| الكلمة | المعنى |\n| --- | --- |\n| وكر | عش |', false);
    expect(renderRichBlock(table!).html).toContain('<table dir="auto">');
  });

  it('reads a link as its words in a text that is cut to a length', () => {
    const text =
      'See [p. 63](fairuz-resource:r#page=81 "a set (or \\"list\\")"), `[p](q)`, \\[0, 1](x).';
    expect(linksAsWords(text)).toBe('See p. 63, `[p](q)`, \\[0, 1](x).');
    // The bracket of a half-open interval is no part of a link, before one or in its words.
    expect(linksAsWords('On $[0, 1)$ or [0, 1), see [p. 63](fairuz-resource:r#page=81).')).toBe(
      'On $[0, 1)$ or [0, 1), see p. 63.',
    );
    expect(linksAsWords('By [this on $[0, 1)$, p. 63](x) and [the set [a, b]](y)')).toBe(
      'By this on $[0, 1)$, p. 63 and the set [a, b]',
    );
  });

  it('lets a paragraph without letters run as what it stands in', () => {
    const directions = (markdown: string) =>
      splitMarkdownBlocks(markdown)
        .map((block) => renderRichBlock(block).html)
        .join('')
        .match(/<p[^>]*>/g);
    // Such as the choices of a question. A letter in a formula says nothing of the language.
    expect(directions('4\n\n$x^2 = 5$\n\n3,5 % < 7')).toEqual(['<p>', '<p>', '<p>']);
    const auto = '<p dir="auto">';
    expect(directions('4 cells\n\n٤ خلايا\n\n**So** $x = 5$')).toEqual([auto, auto, auto]);
  });

  it('renders words inside a line as they stand there', () => {
    expect(renderRichInline(' a *new* word ')).toBe(' a <em>new</em> word ');
    expect(renderRichInline('1. Not a list')).toBe('1. Not a list');
    expect(renderRichInline('<img src=x onerror=alert(1)>')).not.toContain('<img');
    expect(renderRichInline('It costs $5 or $6')).toBe('It costs $5 or $6');
    // What is typed is saved with its signs escaped.
    expect(renderRichInline('As typed: \\\\$5 or \\[p. 3]')).toBe('As typed: \\$5 or [p. 3]');
    const formulas = renderRichInline('With \\(x\\), and $$y$$.');
    expect(formulas).not.toContain('fairuz-math-display');
    // A comma stays with its formula, and never starts a line.
    expect(formulas).toMatch(/^With <span class="whitespace-nowrap"><span class="fairuz-math-inl/);
    expect(formulas).toContain('</span>,</span> and ');
    expect(formulas).toMatch(/\.<\/span>$/);
    // Nor does the end of a word that is written on to one.
    expect(renderRichInline('its $k$th coordinate')).toContain('</span>th</span> coordinate');
    expect(renderRichInline('an $n$-tuple')).toContain('</span>-</span>tuple');
    expect(renderRichInline('$a$$b$ or $n$words')).not.toContain('nowrap');
  });

  it('leaves the name of an attachment alone when it looks like a page citation', () => {
    const { html } = renderRichBlock(
      splitMarkdownBlocks('Why [p. 4](fairuz-attachment:capture/crop_1) and [p. 5]?')[0]!,
    );
    expect(html).toContain('data-fairuz-attachment="capture" data-fairuz-attachment-id="crop_1"');
    expect(html).toContain('>p. 4</span>');
    expect(html).not.toContain('fairuz-attachment:');
    expect(html.match(/role="link"/g)).toHaveLength(1);
  });
});
