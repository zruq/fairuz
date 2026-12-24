/**
 * What every interactive page has without asking: the look of Fairuz, and `window.fairuz`.
 * Kept as text, because it runs in the page and nowhere else. The recipe
 * (`plugins/interactive/aids/make.md`) says what is in it: change both together. Activities that people
 * have saved use it as it is now, so add to it, and never rename or take away anything.
 */

const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const LATIN_EXT =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+20A0-20AB, U+20AD-20C0, U+2C60-2C7F, U+A720-A7FF';
const ARABIC =
  'U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC';

/** A font that a page has from its first line on: its name, how it is used, and where it is. */
export interface PageFont {
  family: string;
  how: Record<string, string>;
  file: string;
}

export const KIT_FONTS: readonly PageFont[] = [
  {
    family: 'Onest Variable',
    how: { weight: '100 900', unicodeRange: LATIN },
    file: '@fontsource-variable/onest/files/onest-latin-wght-normal.woff2',
  },
  {
    family: 'Onest Variable',
    how: { weight: '100 900', unicodeRange: LATIN_EXT },
    file: '@fontsource-variable/onest/files/onest-latin-ext-wght-normal.woff2',
  },
  {
    family: 'Literata Variable',
    how: { weight: '200 900', unicodeRange: LATIN },
    file: '@fontsource-variable/literata/files/literata-latin-opsz-normal.woff2',
  },
  {
    family: 'Literata Variable',
    how: { weight: '200 900', unicodeRange: LATIN_EXT },
    file: '@fontsource-variable/literata/files/literata-latin-ext-opsz-normal.woff2',
  },
  {
    family: 'Noto Sans Arabic Variable',
    how: { weight: '100 900', sizeAdjust: '110%', unicodeRange: ARABIC },
    file: '@fontsource-variable/noto-sans-arabic/files/noto-sans-arabic-arabic-wght-normal.woff2',
  },
  {
    family: 'Noto Naskh Arabic Variable',
    how: { weight: '400 700', sizeAdjust: '110%', unicodeRange: ARABIC },
    file: '@fontsource-variable/noto-naskh-arabic/files/noto-naskh-arabic-arabic-wght-normal.woff2',
  },
];

/**
 * Adds fonts from their bytes, which Chromium does at once (about 1 ms each). From an address, also
 * one with the font in it, they come after the first words are drawn: the lines then change their
 * width, and what a drawing has measured is wrong.
 */
export function fontsScript(
  fonts: ReadonlyArray<Omit<PageFont, 'file'> & { data: string }>,
): string {
  const given = fonts.map(({ family, how, data }) => [family, how, data]);
  return `for (const [family, how, data] of ${JSON.stringify(given)}) document.fonts.add(new FontFace(family, Uint8Array.fromBase64(data), how));`;
}

/**
 * The page is the paper under the cover of ink that Fairuz shows above it. What is asked is on
 * top (`.task`), the drawing takes the room there is (`.stage`), and what they can do is always in the
 * same place under it (`.dock`), so that both are on screen together. All of it stays where it is
 * while its words change: see `holdStill` below.
 *
 * `:where` weighs nothing, so that whatever the page says about its own look wins.
 */
export const KIT_CSS = `
:root {
  color-scheme: light;
  --paper: #fff; --band: #ecf0f2; --ink: #172225; --soft: #576469; --line: #d9e0e2; --edge: #7b8a90;
  --main: #114858; --main-over: #1a586a; --main-words: #fff;
  --tint: rgb(8 74 96 / 0.12); --tint-over: rgb(8 74 96 / 0.18); --tint-words: #12303a;
  --chosen: #bce2e6; --chosen-over: #add9dd; --chosen-words: #0b3844;
  --accent: #017e99; --accent-soft: #d9f0f2; --accent-words: #0b3844;
  --right: #005c42; --right-soft: rgb(0 112 78 / 0.11); --wrong: #97241f; --wrong-soft: rgb(168 50 46 / 0.12);
  --c1: #0885a0; --c2: #b56d00; --c3: #703c80; --c4: #6ca167; --c5: #8e2c1f;
  --font: 'Onest Variable', 'Noto Sans Arabic Variable', system-ui, 'Segoe UI', sans-serif;
  --serif: 'Literata Variable', 'Noto Naskh Arabic Variable', Georgia, serif;
}
:root[data-theme='dark'] {
  color-scheme: dark;
  --paper: #20282a; --band: #1a2123; --ink: #e4e8ea; --soft: #9ba5a7; --line: #2b3436; --edge: #748185;
  --main: #a5c8d4; --main-over: #b4d3dd; --main-words: #0f2830;
  --tint: rgb(176 224 238 / 0.14); --tint-over: rgb(176 224 238 / 0.19); --tint-words: #e2eaec;
  --chosen: #075566; --chosen-over: #09606f; --chosen-words: #c7eef7;
  --accent: #3ac2dd; --accent-soft: #0b3d49; --accent-words: #c7eef7;
  --right: #a3e5c4; --right-soft: rgb(127 217 172 / 0.13); --wrong: #f0a09c; --wrong-soft: rgb(240 120 114 / 0.16);
  --c1: #18aed5; --c2: #ba7f00; --c3: #995dab; --c4: #78ae72; --c5: #b85050;
}
*, *::before, *::after { box-sizing: border-box; }
:where(html) { height: 100%; background: var(--paper); }
:where(body) {
  display: flex; min-height: 100%; flex-direction: column; margin: 0;
  background: var(--paper); color: var(--ink);
  font: 400 15px/1.55 var(--font); -webkit-font-smoothing: antialiased; overflow-wrap: break-word;
}
/* One that is not laid out in the three parts is a plain page. */
:where(body:not(:has(> :is(.stage, .dock)))) { display: block; padding: 22px 26px; }
/* It can get longer than the window, and the bar that comes then takes nothing from its width. */
:where(html:not(:has(> body > :is(.stage, .dock)))) { scrollbar-gutter: stable; }
:where(h1, h2, h3) { margin: 0 0 0.3em; line-height: 1.35; text-wrap: balance; }
:where(h1, h2) { font: 450 21px/1.35 var(--serif); font-optical-sizing: auto; letter-spacing: -0.003em; }
:where(h1:dir(rtl), h2:dir(rtl)) { line-height: 1.6; }
:where(h3) { font-size: 15px; font-weight: 600; }
:where(p, ul, ol, table, figure) { margin: 0 0 1em; }
:where(:is(p, ul, ol, table, figure, .row, .stack):last-child) { margin-bottom: 0; }
:where(ul, ol) { padding-inline-start: 1.4em; }
:where(small, figcaption, .soft) { color: var(--soft); font-size: 0.87rem; }
:where(a) { color: var(--accent); }
/* A sentence goes by its own language, also where the page around it is turned the other way,
   unless the page says how it goes. */
:where(h1, h2, h3, p, li, figcaption):where(:not(body [dir], body [dir] *)) { unicode-bidi: plaintext; }
/* What is drawn has left and right, so a word starts where it is put, whichever way the page goes. */
:where(svg, canvas) { direction: ltr; }
:where(svg text) { unicode-bidi: plaintext; }
:where(canvas, svg, img) { max-width: 100%; }
:where(svg text) { fill: var(--ink); font: 500 13px var(--font); }
:where(svg text.soft) { fill: var(--soft); font-weight: 400; }
:where(table) { border-collapse: collapse; }
:where(th, td) { padding: 0.4em 0.8em; border-bottom: 1px solid var(--line); text-align: start; }
/* These lie on each other, so the place is as large as the largest, and hidden ones still count. */
:where(.swap) { display: grid; }
:where(.swap > *) { grid-area: 1 / 1; min-width: 0; margin: 0; }
:where(.swap > [hidden]) { display: block; }
:where(output[style*='min-width'], label > output) { display: inline-block; }
:where(output, .number) { font-weight: 550; font-variant-numeric: tabular-nums; }

/* Room for a heading of 30 characters and a text of 160, in as many lines as they take at this width. */
:where(.task) {
  --row: min(38rem, 100vw - 2 * var(--side)); --side: 26px; --head: 28.4px;
  min-height: calc(43px + round(up, 315px / var(--row), 1) * var(--head) + round(up, 1250px / var(--row), 1) * 23.3px);
  padding: 20px var(--side) 12px;
}
:where(.task p) { max-width: 38rem; margin: 0; color: var(--soft); text-wrap: pretty; }
:where(.task b) { font-weight: 550; color: var(--ink); }
:where(.task:dir(rtl)) { --head: 33.6px; }
/* The room around it is outside, so that a drawing that says it is 100% wide fits as well. */
:where(.stage) { position: relative; display: grid; min-height: 200px; flex: 1 1 0; margin: 0 26px 12px; overflow: clip; overflow-clip-margin: 16px; }
:where(.stage > :is(svg, canvas):only-child) { position: absolute; inset: 0; width: 100%; height: 100%; }
:where(.stage > svg:only-child) { overflow: visible; }
:where(.made-up) { margin: 0; padding: 0 26px 12px; font-size: 12.5px; line-height: 18px; color: var(--soft); }
:where(.dock) {
  position: sticky; z-index: 2; bottom: 0; display: grid; gap: 12px; align-content: start;
  min-height: 72px; margin-top: auto; padding: 16px 26px 18px; background: var(--band);
}
:where(.dock > *, .dock p) { margin: 0; }
:where(.band) { margin: 0 0 1em; padding: 16px 18px; border-radius: 15px; corner-shape: squircle; background: var(--band); }
:where(.row) { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; margin: 0 0 1em; }
:where(.row > .end) { margin-inline-start: auto; }
:where(.choices) { display: flex; flex-wrap: wrap; gap: 6px; }
:where(.stack) { display: grid; gap: 12px; margin: 0 0 1em; }
:where(.stack > *) { margin: 0; }

:where(button) {
  min-height: 34px; padding: 6px 14px; border: 0; border-radius: 11px; corner-shape: squircle;
  background: var(--tint); color: var(--tint-words); font: 500 14px/1.5 var(--font); cursor: pointer;
  transition: background-color 0.15s;
}
:where(button:hover) { background: var(--tint-over); }
:where(button.main) { padding-inline: 17px; background: var(--main); color: var(--main-words); }
:where(button.main:hover) { background: var(--main-over); }
/* What is not chosen of a few is plain words, like the tabs of Fairuz. */
:where(button.quiet, button[aria-pressed='false']) { background: transparent; }
:where(button.quiet:hover, button[aria-pressed='false']:hover) { background: var(--tint); }
:where(button[aria-pressed='true'], button.chosen) { background: var(--chosen); color: var(--chosen-words); }
:where(button[aria-pressed='true']:hover, button.chosen:hover) { background: var(--chosen-over); }
:where(button:disabled) { opacity: 0.5; cursor: default; }
:where(input:not([type]), input[type='text'], input[type='number'], input[type='search'], input[type='date'], input[type='time'], select, textarea) {
  min-height: 36px; max-width: 100%; padding: 5px 12px; border: 1px solid var(--edge); border-radius: 11px; corner-shape: squircle;
  background: var(--paper); color: var(--ink); caret-color: var(--accent); font: 400 15px/1.5 var(--font);
}
:where(input:not([type='checkbox'], [type='radio'], [type='range']), select, textarea):focus { outline: none; border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
:where(input[type='checkbox'], input[type='radio']) { width: 17px; height: 17px; margin: 0; accent-color: var(--accent); vertical-align: -3px; }
:where(label:has(> :is(input[type='checkbox'], input[type='radio']))) { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; }
:where(input[role='switch']) {
  position: relative; width: 32px; height: 20px; flex-shrink: 0; border-radius: 99px;
  background: var(--edge); appearance: none; cursor: pointer; transition: background-color 0.15s;
}
:where(input[role='switch'])::after {
  content: ''; position: absolute; inset-block-start: 3px; inset-inline-start: 3px; width: 14px; height: 14px; border-radius: 50%;
  background: var(--paper); transition: inset-inline-start 0.15s;
}
:where(input[role='switch']:checked) { background: var(--accent); }
:where(input[role='switch']:checked)::after { inset-inline-start: 15px; }
:where(input[role='switch']:disabled) { opacity: 0.5; cursor: default; }
:where(label:has(> input[type='range'])) { display: grid; grid-template-columns: max-content minmax(0, 1fr) max-content; align-items: center; gap: 14px; }
:where(label:has(> input[type='range']) > output) { min-width: 5ch; text-align: end; }
:where(input[type='range']) { width: 100%; height: 24px; margin: 0; background: transparent; appearance: none; cursor: pointer; }
input[type='range']::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: var(--tint-over); }
input[type='range']::-webkit-slider-thumb { width: 18px; height: 18px; margin-top: -6px; border-radius: 50%; background: var(--accent); appearance: none; }
:where(:focus) { outline: none; }
:where(:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
/* Something in a drawing that can be moved. */
:where(.grip) { cursor: grab; touch-action: none; }
:where(.grip:active) { cursor: grabbing; }
:where(.grip .ring) { r: 8px; fill: var(--paper); stroke-width: 3; transition: r 0.15s; }
:where(.grip:hover .ring, .grip:focus-visible .ring) { r: 10px; }
:where(.grip:focus-visible) { outline: none; }
:where(.grip:focus-visible .ring) { stroke: var(--ink); }

:where(.right) { --mark: var(--right-soft); color: var(--right); }
:where(.wrong) { --mark: var(--wrong-soft); color: var(--wrong); }
/* The color goes past the edge without taking room, so nothing moves when something gets it. */
:where(.right, .wrong) { border-radius: 4px; background: var(--mark); box-shadow: 0 0 0 2px var(--mark); }
:where(:is(p, div, li, h2, h3):is(.right, .wrong)) { border-radius: 5px; box-shadow: 7px 0 0 var(--mark), -7px 0 0 var(--mark); }
:where(:is(button, input, select, textarea, td, th):is(.right, .wrong)) { box-shadow: none; }
:where(:is(button, input, select, textarea):is(.right, .wrong)) { border-radius: 11px; }
:where(svg .right, svg .wrong) { background: none; box-shadow: none; }
:where(svg :is(text, tspan).right, svg .right text) { fill: var(--right); }
:where(svg :is(text, tspan).wrong, svg .wrong text) { fill: var(--wrong); }
[hidden]:not(.swap > *, body > .task, body > .dock) { display: none !important; }
/* Still laid out, to know how much room each of them takes. */
.swap > [hidden], body > :is(.task, .dock)[hidden], :is(.swap > *, body > .task, body > .dock)[hidden] * { visibility: hidden !important; transition: none !important; }
:where(body > .task[hidden]) { display: block; }
/* They are measured, and what is still on its way would be measured wrong. */
body > :is(.task, .dock) { transition: none !important; }
body > .task[hidden] { position: absolute; inset: 0 0 auto; }
body > .dock[hidden] { position: absolute; inset: auto 0 0; }
@media (max-width: 520px) {
  :where(body:not(:has(> :is(.stage, .dock)))) { padding: 16px; }
  :where(.task) { --side: 16px; }
  :where(.dock, .made-up) { padding-inline: 16px; }
  :where(.stage) { margin-inline: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
}
`;

/** Where the page keeps what it told, for the shell that tries it: there is no window around it. */
export const TOLD_KEY = 'fairuz.told';

const KIT_SOURCE = `(MARK, TOLD_KEY, MAX_SAVED, MAX_TEXT) => {
  const start = window.__fairuzStart || {};
  delete window.__fairuzStart;
  const root = document.documentElement;
  const address = document.URL;
  const told = { tried: null, saved: null, done: false };
  Object.defineProperty(window, Symbol.for(TOLD_KEY), { value: told });
  const tell = (message) => { if (parent !== window) parent.postMessage({ mark: MARK, ...message }, '*'); };
  let saved = null;
  try { saved = typeof start.saved === 'string' ? JSON.parse(start.saved) : null; } catch {}
  const listeners = new Set();
  const look = () => ({ dark: root.dataset.theme === 'dark', rtl: root.dir === 'rtl', lang: root.lang });

  window.fairuz = Object.freeze({
    saved,
    save(value) {
      const text = value === null || value === undefined ? null : JSON.stringify(value);
      if (text !== null && text.length > MAX_SAVED) {
        console.error('fairuz.save: too much to keep (' + text.length + ' of ' + MAX_SAVED + ' characters)');
        return false;
      }
      told.saved = text;
      tell({ kind: 'save', saved: text });
      return true;
    },
    tried(text) {
      told.tried = String(text).trim().slice(0, MAX_TEXT);
      tell({ kind: 'tried', text: told.tried });
    },
    done(text) {
      // As the handler of a button it gets an event, which says nothing.
      const how = typeof text === 'string' || typeof text === 'number' ? String(text).trim().slice(0, MAX_TEXT) : null;
      if (how) told.tried = how;
      told.done = true;
      tell({ kind: 'done', text: how || null });
    },
    get look() { return look(); },
    onLook(listener) { listeners.add(listener); listener(look()); return () => listeners.delete(listener); },
    color(name) { return getComputedStyle(root).getPropertyValue('--' + name).trim(); },
    math(element = document.body) {
      if (!window.renderMathInElement) return console.error('fairuz.math needs <script src="shelf/katex.js"></script>');
      window.renderMathInElement(element, {
        throwOnError: false,
        delimiters: [
          { left: '$$', right: '$$', display: true }, { left: '\\\\[', right: '\\\\]', display: true },
          { left: '\\\\(', right: '\\\\)', display: false }, { left: '$', right: '$', display: false },
        ],
      });
    },
  });

  addEventListener('message', (event) => {
    const { source, data } = event;
    if (source !== parent || parent === window || !data || data.mark !== MARK) return;
    // The page may listen to messages of its own, as from a frame inside it.
    event.stopImmediatePropagation();
    if (data.kind === 'ping') return tell({ kind: 'alive' });
    if (data.kind !== 'look') return;
    root.dataset.theme = data.dark ? 'dark' : 'light';
    root.lang = data.lang;
    root.dir = data.dir;
    for (const listener of listeners) listener(look());
  });
  // When something else takes the focus from the page, its field loses it too, and does not get it
  // back with the page.
  let field = null;
  let leftAt = 0;
  addEventListener('focusout', ({ target }) => { field = target; leftAt = Date.now(); });
  addEventListener('blur', () => { if (Date.now() - leftAt > 100) field = null; });
  addEventListener('focus', () => {
    if (document.activeElement === document.body && field && field.isConnected) field.focus({ preventScroll: true });
  });
  // A link would leave an empty frame behind: everything outside the page is closed to it.
  addEventListener('click', (event) => {
    const link = event.composedPath().find((at) => at.matches && at.matches('a[href], area[href]'));
    const to = link ? link.getAttribute('href').trim() : '#';
    if (to.startsWith('#') || /^javascript:/i.test(to)) return;
    event.preventDefault();
    console.error('A link can only lead to a part of this page, not to ' + to.slice(0, 200));
  }, true);
  // What they look at and use stays where it is while words change. A model writes the words of each
  // step where the last ones were, and a longer sentence or another row of buttons would take its
  // room from the drawing. So the parts above and below it, each as high as the highest of its kind,
  // never get lower again in a window of this size, and a button that gets other words never gets narrower.
  let isOn = false;
  let size = '';
  let highest = { task: 0, dock: 0 };
  let seen = new WeakMap();
  const looked = new WeakMap();
  const partsOf = (kind) => [...document.querySelectorAll('body > .' + kind)];
  const buttonsOf = () => [...document.querySelectorAll('body > .dock :is(button, label > output, .row > output):not(.choices *), body:not(:has(> .dock)) button:not(.choices *)')];
  // As its style counts it, so that it can be written back: not turned or made larger, and 0 when it is not there.
  const sizeOf = (element, side) => parseFloat(getComputedStyle(element)[side]) || 0;
  // What is written on an element here, and what the page had there. When it is something else by
  // now, the page has written it since, and that is its own.
  const written = new WeakMap();
  const isHeld = (element, name) => {
    const it = written.get(element)?.[name];
    return it !== undefined && it.ours === element.style[name];
  };
  // Nothing is written that is there already. A page can listen to what changes in it and change
  // something in turn, and the two would go on for ever.
  function hold(element, name, value) {
    const known = written.get(element) ?? {};
    if (isHeld(element, name)) {
      if (known[name].asked === value) return;
    } else known[name] = { its: element.style[name] };
    known[name].asked = value;
    element.style[name] = value;
    known[name].ours = element.style[name];
    written.set(element, known);
  }
  function giveBack(element, name) {
    if (!isHeld(element, name)) return;
    element.style[name] = written.get(element)[name].its;
    delete written.get(element)[name];
  }
  // A page can let everything about its buttons change slowly. A width that was just written is there at once.
  function arrive(buttons) {
    for (const button of buttons) {
      for (const way of button.getAnimations()) if (way.transitionProperty === 'min-width') way.finish();
    }
  }
  function startOver() {
    size = innerWidth + ' ' + innerHeight;
    const docks = partsOf('dock');
    for (const part of [...partsOf('task'), ...docks]) {
      giveBack(part, 'minHeight');
      giveBack(part, 'paddingTop');
      hold(part, 'boxSizing', 'border-box');
    }
    const held = buttonsOf().filter((button) => isHeld(button, 'minWidth'));
    for (const button of held) giveBack(button, 'minWidth');
    arrive(held);
    seen = new WeakMap();
    highest = { task: 0, dock: 0 };
    // One with fewer rows stands in the middle of the room. Only now: later its rows stay in place.
    const heights = docks.map((dock) => sizeOf(dock, 'height'));
    const spare = docks.map((dock, i) => heights[i] && (Math.max(...heights) - heights[i]) / 2);
    const paddings = docks.map((dock) => sizeOf(dock, 'paddingTop'));
    docks.forEach((dock, i) => { if (spare[i] > 0) hold(dock, 'paddingTop', paddings[i] + spare[i] + 'px'); });
  }
  // Only what is as wide as its words: not one that shares a row, or that the page gives a width.
  function isWideByWords(button) {
    if (button.style.width || getComputedStyle(button).flexGrow !== '0') return false;
    return button.matches('label > output') || !getComputedStyle(button.parentElement).display.includes('grid');
  }
  function holdButtons() {
    const buttons = buttonsOf();
    // All are measured before anything is written: each change in between would lay out the page again.
    const now = buttons.map((button) => ({ width: sizeOf(button, 'width'), text: button.textContent }));
    const narrower = buttons.filter((button, i) => {
      const before = seen.get(button);
      const isIt = before && now[i].width && before.text !== now[i].text && now[i].width < before.width && isWideByWords(button);
      if (isIt) now[i].width = before.width;
      if (now[i].width) seen.set(button, now[i]);
      return isIt;
    });
    const held = buttons.filter((button) => narrower.includes(button) || isHeld(button, 'minWidth'));
    const look = (row) => ({ height: row.offsetHeight, isOver: row.scrollWidth > row.clientWidth + 1 });
    const isNew = (row) => narrower.some((button) => button.parentElement === row) || JSON.stringify(look(row)) !== looked.get(row);
    const rows = [...new Set(held.map((button) => button.parentElement))].filter(isNew);
    if (rows.length === 0) return;
    // One that was out of the page for a while can be held from before, and was not seen since.
    const inRows = held.filter((button) => rows.includes(button.parentElement) && seen.has(button));
    // Where they would take another line for it, or run out of their row, they get narrower after all.
    for (const button of inRows) giveBack(button, 'minWidth');
    arrive(inRows);
    const free = new Map(rows.map((row) => [row, look(row)]));
    for (const button of inRows) hold(button, 'minWidth', seen.get(button).width + 'px');
    arrive(inRows);
    const wide = new Map(rows.map((row) => [row, look(row)]));
    for (const button of inRows) {
      const [without, as] = [free, wide].map((looks) => looks.get(button.parentElement));
      if (as.height > without.height || (as.isOver && !without.isOver)) giveBack(button, 'minWidth');
    }
    arrive(inRows);
    for (const row of rows) looked.set(row, JSON.stringify(look(row)));
  }
  function holdParts(kind) {
    const parts = partsOf(kind);
    let heights = parts.map((part) => sizeOf(part, 'height'));
    // One that was put in the middle gives that room back before it takes any from the drawing.
    const growing = parts.filter((part, i) => heights[i] > highest[kind] && highest[kind] > 0 && isHeld(part, 'paddingTop'));
    for (const part of growing) giveBack(part, 'paddingTop');
    if (growing.length > 0) heights = parts.map((part) => sizeOf(part, 'height'));
    highest[kind] = Math.max(highest[kind], ...heights);
    for (const part of parts) {
      hold(part, 'boxSizing', 'border-box');
      hold(part, 'minHeight', highest[kind] + 'px');
    }
    return parts;
  }
  const watch = new MutationObserver(holdStill);
  // Whatever the page does about it, the two never go on for ever: the rest waits for the next frame.
  let rounds = 0;
  function holdStill() {
    if (++rounds > 20) return;
    if (rounds === 20) requestAnimationFrame(() => { rounds = 0; holdStill(); });
    if (!isOn || size !== innerWidth + ' ' + innerHeight) startOver();
    isOn = true;
    holdButtons();
    const tasks = holdParts('task');
    const docks = holdParts('dock');
    const all = { subtree: true, childList: true, characterData: true, attributes: true };
    // Without a dock it is a plain page, such as a timer. A drawing changes too often to look at it all.
    if (docks.length === 0) watch.observe(document.body, all);
    else watch.observe(document.body, { childList: true });
    for (const part of [...tasks, ...docks]) watch.observe(part, all);
    // What was just written here is no news.
    watch.takeRecords();
  }
  addEventListener('resize', () => { if (isOn) holdStill(); });

  const problem = (text) => tell({ kind: 'problem', text: String(text).trim().slice(0, 500) || 'Unknown error' });
  addEventListener('error', (event) => {
    // A line of the kit or of the shelf is none of the page.
    if (event.message) problem(event.message + (event.filename === address ? ' (line ' + event.lineno + ')' : ''));
  });
  addEventListener('unhandledrejection', ({ reason }) => problem((reason && reason.message) || reason));
  addEventListener('DOMContentLoaded', () => {
    if (window.renderMathInElement) window.fairuz.math();
    // After what the page does when it is ready, and before it is seen.
    requestAnimationFrame(holdStill);
    document.open = document.write = document.writeln = () => {
      throw new Error('document.write would remove the whole page now. Change what is in it instead.');
    };
  });
}`;

/** Called with its values, so that no name of the kit is taken from the page. */
export function kitScript(values: { mark: string; maxSaved: number; maxText: number }): string {
  const given = [values.mark, TOLD_KEY, values.maxSaved, values.maxText];
  return `(${KIT_SOURCE})(${given.map((value) => JSON.stringify(value)).join(', ')});`;
}
