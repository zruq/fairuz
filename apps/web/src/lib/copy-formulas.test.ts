// @vitest-environment jsdom
import { createDocument, generateHTML, generateText, getSchema } from '@tiptap/react';
import katex from 'katex';
import { afterEach, beforeAll, expect, it, vi } from 'vite-plus/test';
import { NOTE_CONTENT_EXTENSIONS } from '../components/notes/note-extensions.ts';
import { copyFormulasAsTex, selectedRange, wordsIn } from './copy-formulas.ts';
import { fragmentToQuoteText } from './side-chat.ts';

beforeAll(copyFormulasAsTex);
afterEach(() => document.body.replaceChildren());

const RULE = katex.renderToString('p = \\rho g h');
const DISPLAYED = katex.renderToString('E = mc^2', { displayMode: true });

/** What a copy from `from` to the end of `to` puts on the clipboard; null when the browser does it. */
function copied(
  from: Node,
  to: Node = from,
  end = to instanceof Text ? to.data.length : to.childNodes.length,
): { text: string; html: string } | null {
  document.getSelection()!.setBaseAndExtent(from, 0, to, end);
  const data = new Map<string, string>();
  const event = new Event('copy', { bubbles: true, cancelable: true });
  Object.assign(event, {
    clipboardData: { setData: (type: string, value: string) => data.set(type, value) },
  });
  from.parentElement!.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(data.size > 0);
  if (data.size === 0) return null;
  return { text: data.get('text/plain')!, html: data.get('text/html')! };
}
const $ = (selector: string) => document.querySelector(selector)!;

it('copies a formula as TeX, also when only a part of it is selected', () => {
  document.body.innerHTML = `<p id="a">The rule is ${RULE} here.</p><p id="b">And no more.</p>`;
  expect(copied($('#a'), $('#b'))?.text).toBe('The rule is $p = \\rho g h$ here.\n\nAnd no more.');
  const sign = $('.katex-html .mrel').firstChild!;
  expect(copied($('#a'), sign)?.text).toBe('The rule is $p = \\rho g h$');
});

it('keeps headings, links, steps and tables, and gives a note its formulas', () => {
  document.body.innerHTML = `<div id="reply"><h2>Pressure</h2>
    <p>See <a href="https://example.org/a">the page</a>.</p>
    <ol><li>Take ${RULE}</li><li>Put it in</li></ol><p></p>${DISPLAYED}<p></p>
    <table><thead><tr><th>Sign</th><th>Is</th></tr></thead>
    <tbody><tr><td>ρ</td><td>density</td></tr></tbody></table></div>`;
  const { text, html } = copied($('#reply'))!;
  expect(text).toContain('1. Take $p = \\rho g h$\n2. Put it in\n');
  expect(text).toContain('$$E = mc^2$$');
  expect(text).toContain('| Sign | Is |\n| ρ | density |');
  expect(html).not.toContain('katex');
  const note = createDocument(html, getSchema(NOTE_CONTENT_EXTENSIONS));
  const kinds: string[] = [];
  note.descendants((node) => void kinds.push(node.type.name));
  for (const kind of ['heading', 'orderedList', 'inlineMath', 'blockMath', 'table'])
    expect(kinds).toContain(kind);
  expect(html).toContain('href="https://example.org/a"');
  expect(html).not.toContain('<p></p>');
});

it('keeps the numbers of steps and the table of cells when only some are selected', () => {
  document.body.innerHTML = `<ol start="3"><li>One</li><li id="a">Two ${RULE}</li><li id="b">Three</li></ol>
    <table><tbody><tr id="r"><td>ρ</td><td>${RULE}</td></tr></tbody></table>`;
  const steps = copied($('#a'), $('#b'))!;
  expect(steps.text).toBe('4. Two $p = \\rho g h$\n5. Three');
  expect(steps.html).toMatch(/^<ol start="4">/);
  const cells = copied($('#r'))!;
  expect(cells.text).toBe('| ρ | $p = \\rho g h$ |');
  expect(cells.html).toMatch(/^<table><tbody><tr/);
  // Words of one step are only words.
  expect(copied($('#a'))?.text).toBe('Two $p = \\rho g h$');
});

it('takes nothing of what follows a triple click, which ends at the start of it', () => {
  document.body.innerHTML = `<p id="a">The signs:</p><p id="b">${RULE} is the rule.</p>
    <ul><li id="c">${RULE} is first</li><li id="d">${RULE} is second</li></ul>
    <ol><li id="e">Take ${RULE}</li><li id="f">Then this</li></ol>`;
  const firstText = (selector: string) =>
    document.createTreeWalker($(selector), NodeFilter.SHOW_TEXT).nextNode()!;
  expect(copied($('#a'), firstText('#b'), 0)).toBeNull();
  expect(copied($('#c'), firstText('#d'), 0)?.text).toBe('$p = \\rho g h$ is first');
  expect(copied($('#c'), $('#d'), 0)?.text).toBe('$p = \\rho g h$ is first');
  expect(copied($('#e'), firstText('#f'), 0)?.text).toBe('Take $p = \\rho g h$');
  // One sign of a formula is enough to have it.
  expect(copied($('#a'), firstText('#b'), 1)?.text).toBe('The signs:\n\n$p = \\rho g h$');
});

it('reads well with paragraphs and lists inside of steps', () => {
  document.body.innerHTML = `<div><ol>
    <li><p>Take ${RULE}</p><p>or not.</p></li>
    <li>Then<ul><li>this</li><li>that</li></ul></li></ol><p>End.</p></div>`;
  expect(copied($('div'))?.text).toBe(
    '1. Take $p = \\rho g h$\n\nor not.\n\n2. Then\n\n- this\n- that\n\nEnd.',
  );
});

it('copies an item in a message as its name, whatever it is drawn with', () => {
  const token = `<span data-fairuz-attachment="quote" data-fairuz-label="Pressure"><span>Pressure</span><button>Pressure grows: ${RULE}</button></span>`;
  document.body.innerHTML = `<p id="a">Why is ${token} so?</p><p id="b">Why is ${token} like ${RULE}?</p>`;
  // Nothing but the item has a formula: the browser copies the name, which is there to be copied.
  expect(copied($('#a'))).toBeNull();
  expect(copied($('#b'))).toMatchObject({ text: 'Why is Pressure like $p = \\rho g h$?' });
  expect(copied($('#b'))?.html).not.toContain('grows');
  // Only the item, or a part of it: a triple click beside it selects just its words.
  expect(copied($('#a [data-fairuz-label] > span'), $('#a button'))).toBeNull();
  expect(copied($('#a button').firstChild!, $('#a .katex-html'))).toBeNull();
});

it('copies the name of a link to an item with its formula in TeX', () => {
  document.body.innerHTML = `<p>See <span data-fairuz-ref-kind="note" data-fairuz-ref-id="n" data-fairuz-label="the rule $p$"><span class="fairuz-link">the rule ${RULE}</span></span>.</p>`;
  expect(copied($('p'))?.text).toBe('See the rule $p$.');
});

it('gives the name of an item once to the bar of a reply', () => {
  const token = `<span data-fairuz-ref-kind="note" data-fairuz-ref-id="n" data-fairuz-label="My note" data-fairuz-name="My note"><span>My note</span><button>My note</button></span>`;
  document.body.innerHTML = `<p>See ${token} first.</p>`;
  const range = document.createRange();
  range.setStart($('[data-fairuz-label] > span').firstChild!, 0);
  range.setEnd($('button').firstChild!, 7);
  const words = wordsIn(selectedRange(range));
  expect(fragmentToQuoteText(words, { plain: true })).toBe('My note');
  expect(fragmentToQuoteText(words)).toBe('[My note](fairuz-ref:note/n)');
});

it('leaves any other copy to the browser and to the editors', () => {
  document.body.innerHTML = `<p>No formula.</p><div><b>${RULE}</b></div>`;
  expect(copied($('p'))).toBeNull();
  $('div').addEventListener('copy', (event) => event.preventDefault());
  const event = new Event('copy', { bubbles: true, cancelable: true });
  const setData = vi.fn();
  document.getSelection()!.selectAllChildren($('div'));
  $('b').dispatchEvent(Object.assign(event, { clipboardData: { setData } }));
  expect(setData).not.toHaveBeenCalled();
});

it('has the formulas of a note in its text and its HTML', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Water and ' },
          { type: 'inlineMath', attrs: { latex: 'x^2' } },
          { type: 'text', text: ' in it' },
        ],
      },
      { type: 'blockMath', attrs: { latex: 'E = mc^2' } },
    ],
  };
  expect(generateText(doc, NOTE_CONTENT_EXTENSIONS)).toBe('Water and $x^2$ in it\n\n$$E = mc^2$$');
  const html = generateHTML(doc, NOTE_CONTENT_EXTENSIONS);
  expect(html).toContain('>$x^2$</span>');
  expect(html).toContain('>$$E = mc^2$$</div>');
  // Pasted into a note, the source does not come along as words.
  const pasted = createDocument(html, getSchema(NOTE_CONTENT_EXTENSIONS));
  expect(pasted.textContent).toBe('Water and  in it');
});
