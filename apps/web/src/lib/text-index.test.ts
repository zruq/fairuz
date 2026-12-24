// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { TextIndex } from './text-index.ts';

function open(html: string) {
  document.body.innerHTML = html;
  const index = new TextIndex(document.body);
  const all = document.body.textContent.replace(/\s/g, '');
  return {
    index,
    /** The place of some words, by counting. */
    placeOf: (words: string) => {
      const start = all.indexOf(words.replace(/\s/g, ''));
      return { start, end: start + words.replace(/\s/g, '').length };
    },
    /** A selection, from an offset in the text of one element to an offset in another's. */
    select: (from: [string, number], to: [string, number]) => {
      const range = document.createRange();
      range.setStart(document.querySelector(from[0])!.firstChild!, from[1]);
      range.setEnd(document.querySelector(to[0])!.firstChild!, to[1]);
      return range;
    },
  };
}

const PAGE = `<h1>One  two</h1>
<p id="a">The <i>cell</i> is
  small.</p><style>p { color: red }</style>
<p id="b">It has<br>a wall.<img src="x.png"/></p><svg><svg></svg></svg>`;

describe('the text of a document by places', () => {
  it('counts what the server counts: no spaces, no styles', () => {
    const { index, placeOf } = open(PAGE.replace(/<style>.*<\/style>/, ''));
    expect(open(PAGE).index.length).toBe(index.length);
    expect(index.length).toBe('OnetwoThecellissmall.Ithasawall.'.length);
    expect(placeOf('The cell')).toEqual({ start: 6, end: 13 });
  });

  it('finds a passage from its place, and the place from the passage', () => {
    const { index } = open('<h1>One  two</h1><p>The <i>cell</i> is\n small.</p>');
    const place = { start: 9, end: 21 };
    const range = index.rangeOf(place)!;
    expect(range.toString().replace(/\s+/g, ' ')).toBe('cell is small.');
    expect(index.placeOf(range.startContainer, range.startOffset)).toBe(place.start);
    expect(index.placeOf(range.endContainer, range.endOffset)).toBe(place.end);
    // Between two elements it is the text that follows.
    expect(index.placeOf(document.body, 1)).toBe(6);
    expect(index.placeOf(document.body, 2)).toBe(index.length);
  });

  it('gives the words of a passage, a line for each paragraph', () => {
    const { index } = open('<h1>One</h1>\n<p>The <i>cell</i>\n is</p>\n\n<ul><li>small</li></ul>');
    expect(index.textOf({ start: 0, end: index.length })).toBe('One\nThe cell is\nsmall');
    expect(index.textOf({ start: 4, end: 7 })).toBe('he c');
    expect(index.textOf({ start: 4, end: 4 })).toBe('');
  });

  it('gives the sentences a passage stands in, within its paragraph', () => {
    const { index, placeOf } = open(
      '<h1>The cell</h1><p>It is <i>small.</i> It has a\n wall.</p><p>The wall is thin</p>',
    );
    expect(index.sentencesAt(placeOf('awall'))).toBe('It has a wall.');
    expect(index.sentencesAt(placeOf('Thecell'))).toBe('The cell');
    expect(index.sentencesAt(placeOf('wallisthin'))).toBe('The wall is thin');
  });

  it('keeps apart what a table or a line break keeps apart, and the lines of code', () => {
    const { index } = open(
      '<p>It has<br/>a wall.</p><table><tr><td>one</td><td>two</td></tr><tr><td>three</td></tr></table><pre>\nif a:\n    <b>b</b>  # c\n</pre>',
    );
    expect(index.textOf({ start: 0, end: index.length })).toBe(
      'It has\na wall.\none two\nthree\nif a:\n    b  # c',
    );
  });

  it('takes whole words, also where a tag cuts through a selection', () => {
    const { index, placeOf, select } = open('<p id="a">She can’t swim</p><p id="b">in it</p>');
    expect(index.passageOf(select(['#a', 1], ['#a', 6]))).toEqual(placeOf('She can'));
    expect(index.passageOf(select(['#a', 11], ['#b', 1]))).toEqual(placeOf('swim in'));
    // Up to the space, and no further.
    expect(index.passageOf(select(['#a', 0], ['#a', 4]))).toEqual(placeOf('She'));
  });

  it('keeps to the letters selected in a language without spaces', () => {
    const { index, select } = open('<p id="a">吾輩は猫である</p>');
    expect(index.passageOf(select(['#a', 2], ['#a', 4]))).toEqual({ start: 2, end: 4 });
  });

  it('knows how much text comes before each picture', () => {
    const { index } = open(
      '<p>ab<img src="a.png"/></p><svg><svg></svg></svg><p>cd</p><img src="b.png"/>',
    );
    expect(index.pictures.map(({ element, at }) => [element.nodeName.toLowerCase(), at])).toEqual([
      ['img', 2],
      ['svg', 2],
      ['img', 4],
    ]);
    expect(index.pictureAt({ picture: 1 })?.element.nodeName.toLowerCase()).toBe('svg');
    expect(index.pictureAt({ picture: 3 })).toBeUndefined();
    expect(index.pictureAt({})).toBeUndefined();
  });
});
