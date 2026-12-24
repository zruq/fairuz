// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vite-plus/test';
import { renderRichInline } from './rich-text.ts';
import { wordsAt } from './words-on-screen.ts';

/** Where the pointer is, for a page without layout. */
let caret: { offsetNode: Node; offset: number } | null;
/** The words under the pointer; any other are somewhere else. */
let under: string;

beforeEach(() => {
  caret = null;
  under = '';
  document.caretPositionFromPoint = () => caret as CaretPosition | null;
  Range.prototype.getClientRects = function (this: Range) {
    const isUnder = this.toString() === under;
    return [new DOMRect(isUnder ? 0 : 500, 0, 40, 20)] as unknown as DOMRectList;
  };
});
afterEach(() => {
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

const MOUSE = { x: 10, y: 10, isField: false, isByKeyboard: false };

function page(html: string): void {
  document.body.innerHTML = html;
}
function textWith(words: string): Text {
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (text.data.includes(words)) return text;
  }
  throw new Error(`“${words}” is not there`);
}
function select(from: string, to = from): void {
  const [first, last] = [textWith(from), textWith(to)];
  document
    .getSelection()!
    .setBaseAndExtent(first, first.data.indexOf(from), last, last.data.indexOf(to) + to.length);
}
/** Points at a word, `into` it by so many characters. */
function pointAt(word: string, into = 1): void {
  const text = textWith(word);
  caret = { offsetNode: text, offset: text.data.indexOf(word) + into };
  under = word;
}
const said = (click: Partial<typeof MOUSE> = {}) => {
  const words = wordsAt({ ...MOUSE, ...click });
  return words && [words.text, words.sentences];
};

it('gives what is selected with the sentences it stands in', () => {
  page('<div data-words><p>One. The <em>cell</em> has\na wall. Three.</p><p>Four.</p></div>');
  select('cell');
  expect(said()).toEqual(['cell', 'The cell has a wall.']);
  select('cell', 'a wall');
  expect(said()).toEqual(['cell has a wall', 'The cell has a wall.']);
  select('Three.', 'Four.');
  expect(said()).toEqual(['Three.\nFour.', 'Three.\nFour.']);
});

it('keeps words apart that stand in boxes of their own', () => {
  // The other names of a term, beside it in the page and without a space in its source.
  page(
    `<div data-words><h3><span style="display: block">Cell</span
    ><bdi style="display: block">cellule</bdi></h3></div>`.replace(/\s+>/, '>'),
  );
  pointAt('Cell');
  expect(said()).toEqual(['Cell', 'Cell']);
  select('Cell', 'cellule');
  expect(said()?.[0]).toBe('Cell\ncellule');
});

it('keeps the lines of code as they are', () => {
  page(
    '<div data-words><p>So  do this:</p><pre><code>def f(x):\n    return x\n</code></pre></div>',
  );
  select('do', 'return x');
  expect(said()?.[0]).toBe('do this:\ndef f(x):\n    return x');
  select('def', 'return x');
  expect(said()?.[0]).toBe('def f(x):\n    return x');
  select('    return x');
  expect(said()).toEqual(['    return x', '    return x']);
});

it('finds the sentence of a selection that begins with a space', () => {
  page('<div data-words><p>One. Two words. Three.</p></div>');
  select(' Two');
  expect(said()).toEqual(['Two', 'Two words.']);
});

it('takes a paragraph that was clicked three times, which runs on to what comes after it', () => {
  page('<div><div data-words><p>The last one.</p></div><div><button>Copy it</button></div></div>');
  const [last, button] = [textWith('last'), document.querySelector('button')!];
  document.getSelection()!.setBaseAndExtent(last, 0, button, 0);
  expect(said()).toEqual(['The last one.', 'The last one.']);
});

it('has formulas as TeX, and never one in half', () => {
  page(`<div data-words><p>${renderRichInline('Here $x^2$ grows. Done.')}</p></div>`);
  select('Here', 'grows');
  expect(said()).toEqual(['Here $x^2$ grows', 'Here $x^2$ grows.']);
});

it('takes the word under the pointer when nothing is selected', () => {
  page('<div data-words><p>One. The cell wall. Three.</p></div>');
  pointAt('cell');
  expect(said()).toEqual(['cell', 'The cell wall.']);
  // On the second half of its last letter.
  pointAt('cell', 4);
  expect(said()).toEqual(['cell', 'The cell wall.']);
  // It says which word is meant, since nothing on the page does.
  expect(wordsAt(MOUSE)?.pointedAt?.toString()).toBe('cell');
  select('Three');
  expect(said()).toEqual(['Three', 'Three.']);
  expect(wordsAt(MOUSE)?.pointedAt).toBeUndefined();
});

it('knows words of languages without spaces, and passes over what is no word', () => {
  page('<div data-words><p>私は学生です。</p><p>12 + 30</p></div>');
  pointAt('学生');
  expect(said()).toEqual(['学生', '私は学生です。']);
  pointAt('30');
  expect(said()).toBeNull();
});

it('takes none beside the text, where the nearest word is another line’s', () => {
  page('<div data-words><p>The cell wall</p></div>');
  pointAt('wall');
  under = '';
  expect(said()).toBeNull();
});

it('takes a selection that begins or ends in a page link, as most replies have one', () => {
  page(`<div data-words>${renderRichInline('It is [p. 3] cellulose. A wall [p. 12]')}</div>`);
  select('A wall', 'p. 12');
  expect(said()?.[0]).toBe('A wall p. 12');
  select('p. 3', 'cellulose');
  expect(said()?.[0]).toBe('p. 3 cellulose');
  // Pointed at, it is still a button.
  document.getSelection()!.removeAllRanges();
  pointAt('p. 12');
  expect(said()).toBeNull();
});

it('leaves out what can’t be selected between the words, such as the buttons of a quiz', () => {
  // A browser hands it down to what is in the button, which jsdom does not.
  const button = '<button><span style="user-select: none">Hint</span></button>';
  page(`<div data-words><p>The first question.</p><div>${button}</div><p>The second.</p></div>`);
  select('question', 'second');
  expect(said()).toEqual(['question.\nThe second', 'The first question.\nThe second.']);
});

it('takes no words of buttons, but those of an answer to pick', () => {
  page(`<div data-words>
    <button>Close it</button>
    <div role="button"><p data-words>An osmosis answer <button>p. twelve</button></p></div>
  </div>`);
  pointAt('Close');
  expect(said()).toBeNull();
  pointAt('osmosis');
  expect(said()?.[0]).toBe('osmosis');
  // A button in the text.
  pointAt('twelve');
  expect(said()).toBeNull();
});

it('works in a note, and in no other field or place', () => {
  page(`
    <p>Outside words</p>
    <div data-words>
      <div contenteditable="true">Message words</div>
      <div contenteditable="true" data-words><p>Note words</p>
        <div contenteditable="false">Callout words</div></div>
    </div>`);
  for (const [word, is] of [
    ['Outside', false],
    ['Message', false],
    ['Note', true],
    ['Callout', true],
  ] as const) {
    document.getSelection()!.removeAllRanges();
    pointAt(word);
    expect(said()?.[0]).toBe(is ? word : undefined);
    select(word);
    expect(said()?.[0]).toBe(is ? word : undefined);
  }
  // From a place where they count to one where they don't.
  select('Outside', 'Note');
  expect(said()).toBeNull();
});

it('takes the word at the cursor of a note for the menu key', () => {
  page('<div data-words contenteditable="true"><p>A cell wall</p></div>');
  const text = textWith('cell');
  document.getSelection()!.collapse(text, 4);
  expect(said({ isByKeyboard: true, isField: true })).toEqual(['cell', 'A cell wall']);
  // Outside a field there is no cursor to see.
  expect(said({ isByKeyboard: true })).toBeNull();
});
