import { addressOf, placeAt } from '@fairuz/contracts';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vite-plus/test';
import { readEpub } from './documents/epub.ts';
import { readMarkdown, readPlainText } from './documents/written-text.ts';
import { type Book, chapter, epub, NAV } from './test-epub.ts';

describe('reading an EPUB', () => {
  it('keeps the chapters as they are, with links that find their place in the whole book', () => {
    const book = readEpub(
      epub({
        files: {
          'text/one.xhtml': chapter(
            '<p><a href="two.xhtml#caf%C3%A9">café</a> <a href="#x">x</a> <a href="https://a.example/">out</a> <a href="gone.xhtml">gone</a></p><a id="x"/><p>after</p>',
          ),
          'text/two.xhtml': chapter('<h1 id="café">Café</h1>'),
          'css/book.css': '@charset "utf-8"; p { -epub-hyphens: auto }',
        },
      }),
    );
    expect(book.sources.map((source) => source.path)).toEqual([
      'OEBPS/text/one.xhtml',
      'OEBPS/text/two.xhtml',
    ]);
    const [one] = book.sources;
    expect(one?.html).toContain(`<a href="${addressOf({ source: 1, id: 'café' })}">café</a>`);
    expect(one?.html).toContain('<a href="https://a.example/">out</a>');
    expect(one?.html).toContain('<a>gone</a>');
    // Written short, as only XML can: in HTML everything after it would become a link.
    expect(one?.html).toContain('<a id="x"></a><p>after</p>');
    expect(one?.html).toContain('<body class="text">');
    expect(one?.html).toContain(`<a href="${addressOf({ source: 0, id: 'x' })}">x</a>`);
    const css = book.assets.get('OEBPS/css/book.css');
    expect(Buffer.from(css?.bytes ?? []).toString()).toBe(' p { hyphens: auto }');
  });

  it('takes out what a page cannot show, and what would be fetched from the internet', () => {
    const { sources } = readEpub(
      epub({
        files: {
          'text/one.xhtml': chapter(
            '<script>alert(1)</script><svg:script>alert(2)</svg:script><iframe src="x"/><video src="v.mp4">old player</video><img src="https://a.example/p.png" alt="A map"/><img src="../img/a.png" alt="here"/>',
            '<meta http-equiv="refresh" content="0;url=https://a.example"/>',
          ),
          'img/a.png': new Uint8Array([1]),
        },
      }),
    );
    const html = sources[0]?.html ?? '';
    expect(html).not.toMatch(/script|iframe|video|old player|refresh|p\.png/);
    expect(html).toContain('A map<img src="../img/a.png" alt="here">');
  });

  it('shows the pictures a book has as objects, and what it has instead of others', () => {
    const { sources } = readEpub(
      epub({
        files: {
          'text/one.xhtml': chapter(
            '<object data="../img/cell.svg" type="image/svg+xml" width="300"><p>A cell</p></object><object data="../img/leaf.png"/><object data="data:image/png;base64,AA==" aria-label="Dot"/><object data="../img/gone.svg" type="image/svg+xml"><p>No picture</p></object><object data="quiz.swf" type="application/x-shockwave-flash"><p>No quiz</p></object>',
          ),
          'img/cell.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
          'img/leaf.png': new Uint8Array([1]),
        },
      }),
    );
    const html = sources[0]?.html ?? '';
    expect(html).toContain(
      '<img type="image/svg+xml" width="300" src="../img/cell.svg" alt="A cell"><img src="../img/leaf.png" alt><img aria-label="Dot" src="data:image/png;base64,AA==" alt="Dot">',
    );
    expect(html).toContain('<p>No picture</p>');
    expect(html).toContain('<p>No quiz</p>');
    expect(html).not.toMatch(/<object|\.swf|gone/);
  });

  it('writes out brackets that browsers no longer draw', () => {
    const book = readEpub(
      epub({
        files: {
          'text/one.xhtml': chapter(
            '<m:math xmlns:m="x"><m:mfenced open="["><m:mi>a</m:mi><m:mi>b</m:mi></m:mfenced></m:math>',
          ),
        },
      }),
    );
    expect(book.sources[0]?.html).toContain(
      '<math xmlns:m="x"><mrow><mo>[</mo><mi>a</mi><mo>,</mo><mi>b</mi><mo>)</mo></mrow></math>',
    );
  });

  it('reads the contents and the printed page numbers of an EPUB 3', () => {
    const book = readEpub(
      epub({
        manifest: NAV,
        files: {
          'nav.xhtml': `<html xmlns:epub="x"><body>
<nav epub:type="toc"><ol><li><a href="text/one.xhtml">One &amp; <i>only</i></a><ol><li><a href="text/one.xhtml#b">Part</a></li></ol></li><li><span>Later</span></li></ol></nav>
<nav epub:type="page-list"><ol><li><a href="text/one.xhtml#p1">xi</a></li></ol></nav></body></html>`,
          'text/one.xhtml': chapter('<p id="p1">a</p><p id="b">b</p>'),
        },
      }),
    );
    expect(book.outline).toEqual([
      { title: 'One & only', level: 1, place: { source: 0, id: null } },
      { title: 'Part', level: 2, place: { source: 0, id: 'b' } },
      { title: 'Later', level: 1, place: null },
    ]);
    expect(book.printedPages).toEqual([{ label: 'xi', place: { source: 0, id: 'p1' } }]);
  });

  it('reads the contents of an EPUB 2, and page numbers left in the text', () => {
    const book = readEpub(
      epub({
        manifest: '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
        files: {
          'toc.ncx':
            '<ncx><navMap><navPoint><navLabel><text>One</text></navLabel><content src="text/one.xhtml"/><navPoint><navLabel><text>Part</text></navLabel><content src="text/one.xhtml#b"/></navPoint></navPoint></navMap></ncx>',
          'text/one.xhtml': chapter(
            '<span epub:type="pagebreak" id="p7" title="7"/><p id="b">b</p><ul><li>c</li><li role="doc-pagebreak" id="p8" aria-label="8"/></ul>',
          ),
        },
      }),
    );
    expect(book.outline.map(({ title, level, place }) => [title, level, place?.id])).toEqual([
      ['One', 1, null],
      ['Part', 2, 'b'],
    ]);
    expect(book.printedPages).toEqual([
      { label: '7', place: { source: 0, id: 'p7' } },
      { label: '8', place: { source: 0, id: 'p8' } },
    ]);
  });

  it('puts notes that are not part of the text at the end', () => {
    const { sources } = readEpub(
      epub({
        files: { 'text/notes.xhtml': chapter('n'), 'text/one.xhtml': chapter('1') },
        spine: '<itemref idref="c0" linear="no"/><itemref idref="c1"/>',
      }),
    );
    expect(sources.map((source) => source.path)).toEqual([
      'OEBPS/text/one.xhtml',
      'OEBPS/text/notes.xhtml',
    ]);
  });

  it('writes from right to left in languages that do, unless the book says otherwise', () => {
    const files = { 'text/one.xhtml': chapter('نص') };
    expect(readEpub(epub({ language: 'ar', files })).sources[0]?.html).toContain('dir="rtl"');
    expect(readEpub(epub({ language: 'en', files })).sources[0]?.html).not.toContain('dir=');
  });

  it('knows the size of a page that has one, and that others have none', () => {
    const viewport = '<meta name="viewport" content="width=800, height=600"/>';
    const { sources } = readEpub(
      epub({
        files: {
          'text/one.xhtml': chapter('a', viewport),
          'text/two.xhtml': chapter('b', viewport),
        },
        spine:
          '<itemref idref="c0" properties="rendition:layout-pre-paginated"/><itemref idref="c1"/>',
      }),
    );
    expect(sources.map(({ page }) => page)).toEqual([{ width: 800, height: 600 }, null]);
  });

  it('leaves out a style that is only there to be chosen', () => {
    const night = '<link rel="alternate stylesheet" href="../css/night.css" title="night"/>';
    const { sources } = readEpub(epub({ files: { 'text/one.xhtml': chapter('a', night) } }));
    expect(sources[0]?.html).toContain('css/book.css');
    expect(sources[0]?.html).not.toContain('night');
  });

  describe('with a lock', () => {
    const AES = 'http://www.w3.org/2001/04/xmlenc#aes256-cbc';
    const FONTS = 'http://www.idpf.org/2008/embedding';
    const noise = (length: number) =>
      Uint8Array.from({ length }, (_, i) => (i * 167 + (i >> 3) * 59 + 41) % 256);
    const encrypted = (files: Record<string, string>) => ({
      'META-INF/encryption.xml': `<encryption xmlns:e="x">${Object.entries(files)
        .map(
          ([path, algorithm]) =>
            `<e:EncryptedData><e:EncryptionMethod Algorithm="${algorithm}"/><e:CipherData><e:CipherReference URI="OEBPS/${path}"/></e:CipherData></e:EncryptedData>`,
        )
        .join('')}</encryption>`,
    });
    const refusal = (book: Book) => {
      try {
        readEpub(epub(book));
        return null;
      } catch (err) {
        return (err as { notice?: { code: string } }).notice?.code ?? String(err);
      }
    };

    it('refuses a book with a chapter that is locked', () => {
      const locked = { 'text/one.xhtml': noise(4000) };
      expect(refusal({ files: locked, meta: encrypted({ 'text/one.xhtml': AES }) })).toBe(
        'file_protected',
      );
      for (const sign of ['META-INF/license.lcpl', 'META-INF/sinf.xml']) {
        expect(refusal({ files: locked, meta: { [sign]: '{}' } })).toBe('file_protected');
      }
      // The contents of a locked book are left open, and can be its first chapter.
      expect(
        refusal({
          files: { 'text/contents.xhtml': chapter('a'), ...locked },
          meta: encrypted({ 'text/one.xhtml': AES }),
        }),
      ).toBe('file_protected');
    });

    it('refuses a book whose pages are locked pictures', () => {
      const pages = {
        files: { 'one.jpg': noise(4000) },
        manifest: '<item id="p" href="one.jpg" media-type="image/jpeg"/>',
        spine: '<itemref idref="p"/>',
      };
      expect(refusal({ ...pages, meta: encrypted({ 'one.jpg': AES }) })).toBe('file_protected');
      expect(refusal({ ...pages, meta: encrypted({ 'other.jpg': AES }) })).toBeNull();
    });

    it('reads a book that is only locked elsewhere than in its chapters', () => {
      const files = {
        'text/one.xhtml': chapter('Readable'),
        'text/two.xhtml': '',
        'figure.jpg': noise(100),
      };
      const meta = {
        ...encrypted({ 'figure.jpg': AES }),
        'META-INF/license.lcpl': '{}',
        'META-INF/sinf.xml': '<sinf/>',
      };
      expect(refusal({ files, meta })).toBeNull();
      expect(readEpub(epub({ files, meta })).sources[0]?.html).toContain('Readable');
      // Listed as locked, yet it is not.
      expect(refusal({ files, meta: encrypted({ 'text/one.xhtml': AES }) })).toBeNull();
    });

    it('leaves out the fonts that are only scrambled', () => {
      const book = epub({
        files: { 'text/one.xhtml': chapter('a'), 'a.otf': 'x', 'b.otf': 'x' },
        meta: encrypted({ 'a.otf': FONTS }),
      });
      expect([...readEpub(book).assets.keys()]).toEqual(['OEBPS/b.otf']);
    });
  });

  it('says when there is nothing in it that can be read', () => {
    expect(() => readEpub(strToU8('not a zip'))).toThrow('EPUB not opened');
    expect(() => readEpub(epub({ files: {} }))).toThrow('nothing to read');
    expect(() => readEpub(zipSync({ 'a.txt': strToU8('a') }))).toThrow('without a package file');
  });
});

describe('reading text files', () => {
  const html = (document: { sources: Array<{ html: string }> }) =>
    /<body[^>]*>([\s\S]*)<\/body>/.exec(document.sources[0]?.html ?? '')?.[1];

  it('joins the lines of a paragraph that was only broken to fit a screen', () => {
    const long = 'x'.repeat(60);
    expect(html(readPlainText(Buffer.from(`${long}\n${long}\nend\n\nshort\n<lines>\n`)))).toBe(
      `<p>${long} ${long} end</p>\n<p class="lines">short\n&lt;lines&gt;</p>`,
    );
  });

  it('reads text from before Unicode, and refuses an empty file', () => {
    expect(html(readPlainText(Buffer.from('d\xe9j\xe0', 'latin1')))).toContain('déjà');
    expect(html(readPlainText(Buffer.from('\ufeffنص', 'utf16le')))).toContain('نص');
    expect(() => readPlainText(Buffer.from(' \n'))).toThrow('Nothing in the text file');
  });

  it('takes a few letters from Windows for French, also beside a euro sign', () => {
    const bytes = Buffer.from('Article;Prix (\x80)\nCaf\xe9;2,50\nCr\xe8me;4,00\n', 'latin1');
    expect(html(readPlainText(bytes))).toContain('Prix (€)\nCafé;2,50\nCrème');
  });

  it('tells the encoding of old text by its letters', () => {
    const oneByte = (text: string, byteOf: (letter: string) => number) =>
      Uint8Array.from(text, (letter) => (letter < '\x80' ? letter.charCodeAt(0) : byteOf(letter)));
    const WINDOWS_1256 = 'ءآأؤإئابةتثجحخدذرزسشصض×طظعغـفقك';
    const arabic = 'الخلية هي الوحدة الأساسية للحياة في علم الأحياء';
    const arabicBytes = oneByte(arabic, (letter) => {
      const at = WINDOWS_1256.indexOf(letter);
      const rest: Record<string, number> = { ل: 0xe1, م: 0xe3, ن: 0xe4, ه: 0xe5, و: 0xe6, ي: 0xed };
      return at === -1 ? rest[letter]! : 0xc1 + at;
    });
    expect(html(readPlainText(arabicBytes))).toContain(arabic);
    const russian = 'Клетка является основной единицей жизни';
    const russianBytes = oneByte(russian, (letter) => letter.charCodeAt(0) - 0x410 + 0xc0);
    expect(html(readPlainText(russianBytes))).toContain(russian);
  });

  it.each([
    ['windows-1250', 'Praha je hlavní město České republiky.'],
    ['windows-1250', 'Babička peče koláče každou neděli.'],
    ['windows-1254', 'Yarın sabah erken kalkmamız gerekiyor çünkü yolumuz uzun.'],
    ['windows-1254', 'Kitap masanın üstünde duruyor.'],
  ])('takes a sentence in %s for no French: %s', (encoding, text) => {
    const letters = new TextDecoder(encoding).decode(Uint8Array.from({ length: 256 }, (_, i) => i));
    const bytes = Buffer.from(Array.from(text, (letter) => letters.indexOf(letter)));
    expect(html(readPlainText(bytes))).toContain(text);
  });

  it('tells it also by a few words', () => {
    const french = 'Élève;Âge\nZoé;12\nFrançois;13';
    expect(html(readPlainText(Buffer.from(french, 'latin1')))).toContain(french);
    // Names and cities in Windows-1251, which have hardly a letter pair that says so.
    const russian = Buffer.from(
      'c8ecff3bc3eef0eee40ac8e2e0ed3bcceef1eae2e00aceebfce3e03bcae0e7e0edfc',
      'hex',
    );
    expect(html(readPlainText(russian))).toContain('Иван;Москва\nОльга;Казань');
    // What it goes by can end in the middle of a letter.
    const word = Buffer.from('93fa967b8cea', 'hex');
    const japanese = Buffer.concat([
      Buffer.from('a'),
      ...Array.from({ length: 20_000 }, () =>
        Buffer.concat([word, Buffer.from('82cc95b68fcd8142', 'hex')]),
      ),
    ]);
    expect(html(readPlainText(japanese))).toContain('日本語の文章。');
  });

  it('keeps UTF-8 text that is damaged in one place', () => {
    const damaged = Buffer.concat([Buffer.from('كتاب '), Buffer.from([0xff]), Buffer.from(' نص')]);
    expect(html(readPlainText(damaged))).toContain('كتاب \uFFFD نص');
  });

  it('gives Markdown its headings as contents, its links and its formulas', () => {
    const document = readMarkdown(
      Buffer.from(
        '---\ntags: x\n---\n# Osmosis\n\nCosts $5 and $6. See [below](#the-law), [other](b.md).\n\n## The law\n\n$$\\Pi = cRT$$\n\nand $x_1$ or \\(y\\).\n\n## The law\n',
      ),
    );
    expect(document.outline.map(({ title, level, place }) => [title, level, place?.id])).toEqual([
      ['Osmosis', 1, 'osmosis'],
      ['The law', 2, 'the-law'],
      ['The law', 2, 'the-law-1'],
    ]);
    const body = html(document) ?? '';
    expect(body.match(/<math/g)).toHaveLength(3);
    expect(body).toContain('Costs $5 and $6.');
    expect(body).toContain(
      `<a href="${addressOf({ source: 0, id: 'the-law' })}">below</a>, other.`,
    );
    expect(body).toContain('display="block"');
    expect(body).not.toContain('tags:');
  });

  it('finds the heading a link is about, as GitHub names it or as others do', () => {
    const links = (text: string) =>
      Array.from(
        (html(readMarkdown(Buffer.from(text))) ?? '').matchAll(/ href="(https:\/\/place[^"]*)"/g),
        ([, address]) => placeAt(address!.replaceAll('&amp;', '&'))?.id,
      );
    const headings =
      '\n\n## Install & setup\n\n## 🚀 Start\n\n## snake_case, and a-b\n\n## مُقَدِّمَة\n\n<a name="own"></a>\n\n## Own!\n';
    const document = readMarkdown(Buffer.from(headings));
    expect(document.outline.map(({ place }) => place?.id)).toEqual([
      'install--setup',
      '-start',
      'snake_case-and-a-b',
      'مُقَدِّمَة',
      'own',
    ]);
    const all =
      '[1](#install--setup) [2](#install-setup) [3](#Install%20&%20setup) [4](#-start) [5](#start) [6](#مُقَدِّمَة) [7](#nowhere)';
    expect(links(all + headings)).toEqual([
      'install--setup',
      'install--setup',
      'install--setup',
      '-start',
      '-start',
      'مُقَدِّمَة',
      'nowhere',
    ]);
    const body = html(readMarkdown(Buffer.from(`[2](#install-setup)${headings}`))) ?? '';
    expect(body).toContain(`<a href="${addressOf({ source: 0, id: 'install--setup' })}">2</a>`);
    // A place that the text names itself comes before a heading that sounds like it.
    expect(links('[a](#b-c)\n\n<a id="b-c"></a>\n\n## B & c\n')).toEqual(['b-c']);
  });

  it('tells formulas from money, and draws them within a sentence too', () => {
    const texOf = (text: string) => {
      const body = html(readMarkdown(Buffer.from(text))) ?? '';
      return [
        ...body.matchAll(/<math[^>]*?( display="block")?>[\s\S]*?<annotation[^>]*>([^<]*)</g),
      ].map(([, block, tex]) => (block ? `[${tex}]` : tex));
    };
    expect(texOf('Let $$x$$ be and $$ y $$\nnext')).toEqual(['[x]', '[y]']);
    expect(texOf('Let\n$$\nx \\text{ if $a$}\n$$\nbe')).toEqual(['[x \\text{ if $a$}]']);
    expect(texOf('$2 \\text{ cells}$, $2 xy$, $3x$')).toEqual(['2 \\text{ cells}', '2 xy', '3x']);
    expect(texOf('It costs $5 and $10 today, or 5$ and 6$. \\$5 and \\$6.')).toEqual([]);
    const [paragraph] = html(readMarkdown(Buffer.from('Let $$x$$ be')))!.split('\n');
    expect(paragraph).toMatch(/^<p>Let <span.*<\/span> be<\/p>$/);
  });

  it('leaves out what a notes app says about a note, and nothing else', () => {
    const bodyOf = (text: string) => html(readMarkdown(Buffer.from(text))) ?? '';
    expect(bodyOf('---\n# note\ntags:\n- a\n  - b\n\nDue date: 1\n...\nRest')).toBe(
      '<p>Rest</p>\n',
    );
    for (const text of [
      '---\n\nIntro kept?\n\n---\n\nRest',
      '---\nIntro kept?\n\n---\n\nRest',
      '---\nNote: this\n\nIntro kept?\n\n---\n\nRest',
    ]) {
      expect(bodyOf(text)).toContain('Intro kept?');
    }
  });

  it('takes a link with a stray percent sign', () => {
    const text = html(readMarkdown(Buffer.from('See [half](#50%) and [café](#caf%C3%A9)')));
    expect(text).toContain(`href="${addressOf({ source: 0, id: '50%' })}"`);
    expect(text).toContain(`href="${addressOf({ source: 0, id: 'café' })}"`);
  });
});

describe('places', () => {
  it('come back from the address they were written as', () => {
    for (const place of [
      { source: 3, id: null },
      { source: 0, id: 'a b#%é' },
    ]) {
      expect(placeAt(addressOf(place))).toEqual(place);
    }
    expect(placeAt('https://a.example/1')).toBeNull();
    expect(placeAt('https://place.invalid/ruler')).toBeNull();
  });
});
