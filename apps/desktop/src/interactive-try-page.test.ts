// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { findMoved, locate, measurePage, setValue } from './interactive-try-page.ts';

const page = (html: string) => {
  document.body.innerHTML = html;
};

beforeEach(() => {
  // There is no layout here: everything is on the page, in the order it is written.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const at = [...document.querySelectorAll('*')].indexOf(this);
    return {
      left: at * 100,
      top: 0,
      width: this.hasAttribute('data-gone') ? 0 : 50,
      height: 20,
    } as DOMRect;
  });
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});

describe('locate', () => {
  const at = (target: string) => {
    const found = locate(target);
    if ('problem' in found) return found.problem;
    return [...document.querySelectorAll('*')][Math.round((found.x - 25) / 100)]?.id;
  };

  it('finds a control by its words, its label or a selector', () => {
    page(`<p id="p">Start here</p><button id="start"> Start </button><button id="again">Start again</button>
      <label id="l">Days <input id="days"></label><button id="x" aria-label="Close"></button>`);
    expect(at('start')).toBe('start');
    expect(at('Start again')).toBe('again');
    expect(at('#again')).toBe('again');
    expect(at('close')).toBe('x');
    expect(at('Days')).toBe('l');
  });

  it('takes what is not a control only when no control fits, the smallest first', () => {
    page('<div id="a"><p id="b">Monday 3</p></div>');
    expect(at('monday 3')).toBe('b');
  });

  it('says why something cannot be pressed', () => {
    page('<button disabled>Go</button><button data-gone>Hidden</button>');
    expect(at('Go')).toContain('disabled');
    expect(at('Hidden')).toContain('Nothing on the page fits');
    page('<button>Under</button><div id="cover"></div>');
    document.elementFromPoint = () => document.querySelector('#cover');
    expect(at('Under')).toContain('covered by <div#cover>');
  });
});

describe('setValue', () => {
  it('sets sliders, lists and boxes, and tells the page as a person would', () => {
    page(`<label>Speed <input type="range" id="r" min="0" max="10"></label>
      <select id="s"><option value="fr">French</option><option value="ar">Arabic</option></select>
      <input type="checkbox" id="c">`);
    const heard = vi.fn();
    document.body.addEventListener('input', heard);
    expect(setValue('speed', '7')).toBeNull();
    expect(document.querySelector<HTMLInputElement>('#r')!.value).toBe('7');
    expect(setValue('#s', 'arabic')).toBeNull();
    expect(document.querySelector<HTMLSelectElement>('#s')!.value).toBe('ar');
    expect(setValue('#c', 'true')).toBeNull();
    expect(document.querySelector<HTMLInputElement>('#c')!.checked).toBe(true);
    expect(heard).toHaveBeenCalledTimes(3);
    expect(setValue('#s', 'Greek')).toContain('not in the list');
    expect(setValue('Volume', '1')).toContain('fits "Volume"');
  });
});

describe('findMoved', () => {
  /** Where things are: `at` is left, top, width and height. */
  const place = () =>
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const [left = 0, top = 0, width = 0, height = 0] = (this.getAttribute('at') ?? '')
        .split(' ')
        .map(Number);
      return { left, top, width, height } as DOMRect;
    });
  const put = (selector: string, at: string) =>
    document.querySelector(selector)!.setAttribute('at', at);

  it('says what they look at or use that is somewhere else than before', () => {
    place();
    page(`<p at="0 0 700 40">Words</p>
      <figure class="stage" at="26 118 668 400"><svg at="26 118 668 400"><text at="30 130 9 9"></text></svg></figure>
      <div class="dock"><label>Cap <input type="range" at="100 600 500 24"></label><button at="640 600 60 34">Next</button></div>`);
    findMoved();
    expect(findMoved()).toEqual([]);
    put('.stage', '26 141 668 377');
    put('svg', '26 141 668 377');
    put('text', '90 190 9 9');
    put('input', '100 600 485 24');
    expect(findMoved()).toEqual([
      'the drawing: 23 px lower, 23 px less tall',
      '<input> “Cap”: 15 px narrower',
    ]);
    expect(findMoved()).toEqual([]);
  });

  it('passes over what came, what went, and what starts elsewhere because it says something else', () => {
    place();
    page(`<div class="stage" at="0 0 700 400"><b at="300 100 100 40">venir</b></div>
      <button id="a" at="10 500 60 34">Check</button><button id="b" at="90 500 60 34">Skip</button>`);
    findMoved();
    put('b', '330 100 40 40');
    document.querySelector('b')!.textContent = 'lire';
    put('#a', '0 0 0 0');
    document.body.insertAdjacentHTML('beforeend', '<button at="10 500 60 34">Next</button>');
    expect(findMoved()).toEqual([]);
    put('b', '330 112 40 40');
    put('#b', '78 500 60 34');
    expect(findMoved()).toEqual([
      '<b> “lire”: 12 px lower',
      '<button#b> “Skip”: 12 px to the left',
    ]);
  });
});

it('reads what is on the page, with what stands in its fields', () => {
  page('<p>Guess</p><label>Days <input value="14"></label><input type="hidden" value="no">');
  Object.defineProperty(document.body, 'innerText', { value: 'Guess', configurable: true });
  expect(measurePage()).toEqual({ text: 'Guess\n[Days: 14]', isTooWide: false });
});
