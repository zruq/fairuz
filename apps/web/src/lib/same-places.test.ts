// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { bodyOf, cleanAgain, readingParts } from '../../../server/src/documents/reading-text.ts';
import { readTable } from '../../../server/src/tables/read-table.ts';
import { writePart } from '../../../server/src/texts/written.ts';
import { TextIndex } from './text-index.ts';

/**
 * The server and the window count the letters and pictures of a text each for themselves. If they
 * ever differ, every highlight after that place is on other words.
 */
function compare(html: string): void {
  const source = { path: 'a.html', html: `<!doctype html><body>${html}</body>`, page: null };
  const part = readingParts({ sources: [source] })[0]!;
  const written = writePart(bodyOf(part.body));
  const { body } = new DOMParser().parseFromString(
    `<!doctype html><html><head></head>${cleanAgain(part).body}</html>`,
    'text/html',
  );
  const index = new TextIndex(body);
  const letters = part.text.replace(/\s/g, '');
  for (const style of body.querySelectorAll('style')) style.remove();
  const seen = body.textContent.replace(/\s/g, '');
  expect({ letters: seen, length: index.length }, html).toEqual({
    letters,
    length: written.length,
  });
  const pictures = index.pictures.map(({ at }) => at);
  expect(part.pictures, html).toEqual(pictures);
  expect(
    written.pictures.map(({ at }) => at),
    html,
  ).toEqual(pictures);
}

const TABLES =
  'table table tr tr td td th tbody thead tfoot caption colgroup col p b a img div style';
const DRAWINGS =
  'svg svg math mi mrow mtext p b text g desc title foreignObject img image span sub a table tr td';
const TEXTS =
  'p ul li ol dl dt dd h1 h2 a b i div blockquote pre ruby rt font button select option form img br';

/** Tags in each other as nobody would write them, but the same ones each time. */
function* fragments(names: string, count: number): Generator<string> {
  const tags = names.split(' ');
  let seed = 7;
  let word = 0;
  const any = (below: number): number => {
    seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff;
    return (seed >> 8) % below;
  };
  const make = (depth: number): string => {
    let html = '';
    for (let i = any(4); i >= 0; i--) {
      if (any(3) === 0) html += ` w${word++} `;
      const tag = depth > 0 ? tags[any(tags.length)]! : '';
      if (/^(?:img|col|br)$/.test(tag)) html += `<${tag}>`;
      else if (tag) html += `<${tag}>${tag === 'style' ? 'a {}' : make(depth - 1)}</${tag}>`;
    }
    return html;
  };
  for (let i = 0; i < count; i++) yield make(4);
}

describe('a place in a text', () => {
  it('is the same for the server and the window in what books have', () => {
    compare('<p>One <i>two</i></p><table><tr><td>a<td>b</table><img src="a.png"><p>c');
    compare('<svg><text>a</text><svg></svg><style>b { }</style></svg><p>c</p><img src="a.png">');
    compare('<table>loose<tr>text<td>cell</td></tr></table><p>after</p>');
    compare('<svg><text>H<sub>2</sub>O</text><p>out</p><svg></svg></svg><img src="a.png">');
    compare('<math><mtext><svg></svg>a</mtext><p>b</p></math><img src="a.png">');
  });

  it('is the same in a table, whatever is in its cells', async () => {
    const odd = ['<b>x</b> & "y"', 'two\nlines', '1\u00a0234,5', '👩‍🔬 é', '$5 | 6', '=A1', ' '];
    const rows = Array.from({ length: 300 }, (_, i) =>
      [i, odd[i % odd.length], '', 'محمد'].map((cell) => `"${String(cell).replaceAll('"', '""')}"`),
    );
    const csv = ['id;odd;none;name', ...rows.map((row) => row.join(';'))].join('\n');
    const { sources } = await readTable(Buffer.from(csv), '.csv');
    expect(sources.length).toBeGreaterThan(2);
    for (const { html } of sources) compare(/<body>(.*)<\/body>/s.exec(html)![1]!);
  });

  it.each([
    ['tables', TABLES],
    ['drawings and formulas', DRAWINGS],
    ['other text', TEXTS],
  ])('is the same in %s, however broken', (_, names) => {
    for (const html of fragments(names, 500)) compare(html);
  });
});
