import { addressOf, pointOf } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { readEpub } from './documents/epub.ts';
import { TextFinder } from './documents/find-in-text.ts';
import { cleanAgain, readingParts, withoutWindowHeights } from './documents/reading-text.ts';
import { readSavedPage, savePage } from './documents/saved-page.ts';
import { readMarkdown } from './documents/written-text.ts';
import { chapter, epub } from './test-epub.ts';

const bodyOf = (body: string, head = ''): string => {
  const files = {
    'text/one.xhtml': chapter(body, head),
    'text/two.xhtml': chapter('x'),
    'img/a.png': new Uint8Array([1]),
  };
  return readingParts(readEpub(epub({ files })))[0]!.body;
};

describe('the text of a book for the window', () => {
  it('keeps text, pictures and formulas, and nothing that could run or reach out', () => {
    const body = bodyOf(
      `<p onclick="x()" class="a" data-fairuz-x="1">one</p>
<svg:script>a()</svg:script><svg xmlns="http://www.w3.org/2000/svg" onload="b()"><set attributeName="href" to="javascript:c()"/><a href="javascript:d()"><text>two</text></a><use href="https://a.example/#x"/><use href="#own"/></svg>
<form action="https://a.example"><input name="q"/><button formaction="javascript:e()">three</button></form>
<a href="java&#x0A;script:f()" ping="https://a.example" target="_top">four</a>
<a name="old">five</a>
<img src="../img/a.png" srcset="https://a.example/b.png 2x" name="body" onerror="g()" alt="six"/>
<unknown autofocus="" contenteditable="" popover="">seven</unknown>
<math xmlns="http://www.w3.org/1998/Math/MathML"><mi href="javascript:h()">x</mi><semantics><mi>y</mi><annotation>x^2</annotation></semantics></math>`,
    );
    expect(body).not.toMatch(
      /script|onclick|onload|onerror|formaction|<form|<input|<button|<set|a\.example|srcset|name=|target|ping|autofocus|contenteditable|popover|data-fairuz|annotation|x\^2/,
    );
    expect(body).toContain('<p class="a">one</p>');
    expect(body).toContain('<use></use><use href="#own"></use>');
    expect(body).toContain('<a id="old">five</a>');
    expect(body).toContain('<img src="../img/a.png" alt="six">');
    for (const word of ['two', 'three', 'four', 'seven']) expect(body).toContain(word);
  });

  it('takes the paper out of the styles, and the height of the window', () => {
    const [part] = readingParts(
      readEpub(
        epub({
          files: {
            'text/one.xhtml': chapter(
              '<p style="height: 50vh">a</p>',
              '<style>img { max-height: 95vh; width: 90vw }</style><link rel="stylesheet" href="https://a.example/x.css"/>',
            ),
          },
        }),
      ),
    )!;
    expect(part?.head).not.toMatch(/a\.example/);
    expect(part?.head).toContain('<link rel="stylesheet" href="../css/book.css">');
    expect(part?.head).toMatch(/max-height: calc\(95 \* var\(--fairuz-window-height.*width: 90vw/);
    expect(part?.body).toMatch(/height: calc\(50 \* var/);
  });

  it('counts the characters before each place without the spaces', () => {
    const part = readingParts(readMarkdown(Buffer.from('# One two\n\nab `c d`\n\n## End\n')))![0]!;
    expect(part.ids).toEqual({
      'one-two': { at: 0, picture: 0 },
      end: { at: 10, picture: 0 },
    });
    expect(part.root).toEqual({});
  });

  it('counts them as a browser will, whatever the file has', () => {
    const count = (html: string) => {
      const [part] = readingParts({ sources: [{ path: 'a', html, page: null }] });
      return { ...part!, letters: part!.text.replace(/\s+/g, ' ').trim() };
    };
    // A browser moves what is loose in a table above it.
    const table = count(
      '<body><table>one<tr>two<td>three</td><p>four</p></tr><tbody><p>five</p></tbody></table>',
    );
    expect(table.letters).toBe('one two three four five');
    expect(table.body).toBe(
      '<body><table><tr><td>one</td></tr><tr><td>two</td><td>three</td><td><p>four</p></td></tr>' +
        '<tbody><tr><td><p>five</p></td></tr></tbody></table></body>',
    );
    // Nor does it take a cell for one outside of a table, or text for a part of a drawing.
    expect(count('<body><p><td>a</td></p></body>').body).toBe('<body><p>a</p></body>');
    expect(count('<body><svg><text>H<sub>2</sub></text></svg></body>').body).toBe(
      '<body><svg><text>H2</text></svg></body>',
    );
    const cols = '<table><colgroup> <col> </colgroup><tr><td>a</td></tr></table>';
    expect(count(`<body>${cols}</body>`).body).toBe(`<body>${cols}</body>`);
    // It drops this character, and takes the tags in a title for its text.
    expect(count('<body>a\0b</body>').letters).toBe('ab');
    expect(count('<body><title>a</title></body>').body).toBe('<body>a</body>');
    const pictures = '<img src="a.png" id="a"><svg id="b"><svg id="c"></svg></svg><i id="d"></i>';
    const { ids } = count(`<body>${pictures}</body>`);
    expect(Object.values(ids).map(({ picture }) => picture)).toEqual([0, 1, 2, 2]);
  });

  it('keeps the rows and cells of a table, whatever stands around them', () => {
    const rows = (table: string) => {
      const [part] = readingParts({
        sources: [{ path: 'a', html: `<body><table>${table}</table></body>`, page: null }],
      });
      return part!.body.replace(/^<body><table>|<\/table><\/body>$/g, '');
    };
    const usual = '<tr><td>Iron</td><td>1538</td></tr><tr><td>Tin</td><td>232</td></tr>';
    expect(rows(usual)).toBe(usual);
    expect(rows(`<div>${usual}</div>`)).toBe(usual);
    expect(
      rows(usual.replaceAll('<tr>', '<tr><a href="#x">').replaceAll('</tr>', '</a></tr>')),
    ).toBe(usual);
    // Without their end tags, as HTML allows.
    expect(rows('<tr><td><p>Iron<td><p>1538<tr><td><p>Tin<td><p>232')).toBe(
      usual.replaceAll('<td>', '<td><p>').replaceAll('</td>', '</p></td>'),
    );
    // The anchor of a page makes no column of its own.
    expect(rows('<tr><a id="p7"></a><td>Iron</td><td>1538</td></tr>')).toBe(
      '<tr><td><a id="p7"></a>Iron</td><td>1538</td></tr>',
    );
    const within = `<tbody><tr><td><table>${usual}</table></td></tr></tbody>`;
    expect(rows(within)).toBe(within);
  });

  it('is not confused by names that every object has', () => {
    const [part] = readingParts(readMarkdown(Buffer.from('# \\_\\_proto\\_\\_\n\n# constructor')));
    expect(pointOf(part!.ids, 'constructor')).toEqual({ at: 9, picture: 0 });
    expect(pointOf(part!.ids, '__proto__')).toEqual({ at: 0, picture: 0 });
    expect(pointOf({}, 'constructor')).toEqual({ at: 0, picture: 0 });
  });

  it('takes no longer than it should for what is odd', { timeout: 5_000 }, () => {
    const css = `a { width: ${'1'.repeat(50_000)}`;
    expect(withoutWindowHeights(css)).toBe(css);
    expect(withoutWindowHeights('a { height: 10.5vh; top: -.5dvh }')).toMatch(
      /height: calc\(10\.5 \* .*top: calc\(-\.5 \* /,
    );
    const [part] = readingParts({
      sources: [
        { path: 'a', html: `<body>${'<!--x--><script></script>'.repeat(100_000)}b`, page: null },
      ],
    });
    expect(part!.body).toBe('<body>b</body>');
  });

  it('reads UTF-16 that does not say so', () => {
    for (const text of [
      'One two',
      'الخلية هي أصغر وحدة في الكائن الحي',
      '吾輩は猫である。\n名前はまだ無い。',
    ]) {
      const bytes = Buffer.from(text, 'utf16le');
      for (const one of [bytes, Buffer.from(bytes).swap16()]) {
        const [part] = readingParts(readMarkdown(one));
        expect(part!.text.trim()).toBe(text);
      }
    }
    const [part] = readingParts(readMarkdown(Buffer.from('One \0two and three and four')));
    expect(part!.text.trim()).toBe('One two and three and four');
  });

  it('makes several parts of one long text, and its links find their place', () => {
    const paragraphs = Array.from({ length: 3000 }, () => 'word '.repeat(20)).join('\n\n');
    const parts = readingParts(
      readMarkdown(Buffer.from(`# Top\n\n[down](#end)\n\n${paragraphs}\n\n## End\n`)),
    );
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.at(-1)!.ids).toHaveProperty('end');
    expect(parts[0]!.body).toContain(
      `href="${addressOf({ source: parts.length - 1, id: 'end' })}"`,
    );
    expect(parts.map(({ text }) => text.trim()).join('')).toContain('down');
  });

  it('is cleaned once more before it is shown, and no letter of it moves', () => {
    const [part] = readingParts(
      readMarkdown(Buffer.from('# One\n\n<b onclick="x()">two</b> and $x^2$ and <!-- a --> three')),
    );
    expect(cleanAgain(part!)).toEqual({ head: part!.head, body: part!.body });
    const later = { ...part!, body: '<body><p onclick="x()">a<script>b</script>c</p></body>' };
    expect(cleanAgain(later).body).toBe('<body><p>ac</p></body>');
  });
});

describe('finding words in the text of a book', () => {
  const parts = readingParts(
    readEpub(
      epub({
        files: {
          'text/0.xhtml': chapter('<h1>Énergie</h1><p>L’énergie <b>ciné</b>tique, e = mc²</p>'),
          'text/1.xhtml': chapter('<p>une e\u0301nergie finie, ﬁnie</p><p>كِتَابٌ</p>'),
        },
      }),
    ),
  )!;
  const finder = new TextFinder(parts);
  const found = (query: string) =>
    finder.find(query).places.map(({ part, start, end }) => {
      const text = parts[part]!.text.replace(/\s/g, '');
      return `${part}:${text.slice(start, end)}`;
    });

  it('finds them whatever their accents, capitals and tags, and tells exactly where', () => {
    expect(found('ENERGIE')).toEqual(['0:Énergie', '0:énergie', '1:e\u0301nergie']);
    expect(found('énergie cinétique')).toEqual(['0:énergiecinétique']);
    expect(found('nerg')).toEqual(['0:nerg', '0:nerg', '1:nerg']);
    expect(found('fini')).toEqual(['1:fini', '1:ﬁni']);
    expect(found('e=mc2')).toEqual(['0:e=mc²']);
    expect(found('كتاب')).toEqual(['1:كِتَابٌ']);
    expect(found('')).toEqual([]);
  });

  it('does not run the end of one block into the next', () => {
    expect(found('energiel')).toEqual([]);
  });

  it('finds every match in a paragraph without spaces, however long', () => {
    const text = '一二的ﬁe\u0301三𠀀的'.repeat(4000);
    const started = performance.now();
    const { places } = new TextFinder([{ text }]).find('的');
    expect(performance.now() - started).toBeLessThan(2000);
    expect(places).toHaveLength(5000);
    expect(places.every(({ start, end }) => text.slice(start, end) === '的')).toBe(true);
  });

  it('knows where a hyphen that does not count is, and one that does', () => {
    const at = (text: string, query: string) => {
      const [place] = new TextFinder([{ text }]).find(query).places;
      return place && text.slice(place.start, place.end);
    };
    expect(at('a-bien-être-b', 'bienetre')).toBe('bien-être');
    expect(at('x-7-ﬁn', '7-fi')).toBe('7-ﬁn'.slice(0, 3));
  });

  it('stops at more than anyone looks through', () => {
    const { places, more } = new TextFinder([{ text: 'a '.repeat(6000) }]).find('a');
    expect([places.length, more]).toEqual([5000, true]);
  });
});

it('keeps a web page as it was seen', () => {
  const page = {
    address: 'https://a.example/x',
    title: 'X',
    html: '<p>é</p>',
    pictures: new Map([
      ['https://a.example/p', { bytes: new Uint8Array([1, 2]), type: 'image/png' }],
    ]),
    savedAt: new Date('2026-05-04T10:00:00Z'),
  };
  expect(readSavedPage(savePage(page))).toEqual(page);
  expect(savePage(page)).toEqual(savePage(page));
});
