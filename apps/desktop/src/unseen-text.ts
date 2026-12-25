/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

/**
 * Which text of a page nobody can see: hidden, see-through, too small, outside of the page, under
 * something else or of the same colour as what is behind it. A book can do that by accident, or to
 * tell the tutor something behind the learner's back. This finds the usual ways, not every way: what
 * is in a picture is not looked at, so text over one counts as seen. Counted in characters without
 * spaces, like a `TextPlace`.
 *
 * Runs in the page, so it can use nothing from outside itself: it is sent there as text.
 */
export function unseenText(): Array<[number, number]> {
  /** Lower than this, in CSS pixels, nobody reads it. */
  const LEAST_HEIGHT = 4;
  const LEAST_CONTRAST = 1.15;
  const LEAST_OPACITY = 0.1;
  /** More things than this that could lie over text are not looked at one by one. */
  const MOST_COVERS = 500;

  // What a click opens can be read.
  for (const element of document.querySelectorAll('details')) element.open = true;

  // A note is shown beside its sign, wherever the book keeps it, but only if something leads to it.
  // The same rule as `noteAt` in the window (`text-notes.ts`), which shows it.
  const LONGEST_NOTE = 4000;
  const NOTE_BLOCKS = 'aside, li, dd, tr, p, blockquote, div, section';
  const lengthOf = (element: Element) => element.textContent.trim().length;
  const noteAt = (target: Element): Element | null => {
    if (/^h[1-6]$/i.test(target.nodeName) || target.querySelector('h1, h2, h3')) return null;
    const marked = target.closest('[role~="doc-footnote"], [role~="doc-endnote"]') ?? target;
    let note = marked.closest(NOTE_BLOCKS);
    while (note?.parentElement && lengthOf(note) < 8) {
      note = note.parentElement.closest(NOTE_BLOCKS);
    }
    return note && lengthOf(note) <= LONGEST_NOTE ? note : null;
  };
  const links = document.querySelector('meta[name="fairuz-links"]')?.getAttribute('content') ?? '';
  const notes = new Set<Element>();
  for (const id of links.split(' ')) {
    const target = id ? document.getElementById(decodeURIComponent(id)) : null;
    const note = target && noteAt(target);
    if (note) notes.add(note);
  }
  const isNote = (element: Element): boolean => {
    for (let up: Element | null = element; up; up = up.parentElement) {
      if (notes.has(up)) return true;
    }
    return false;
  };

  interface Colour {
    r: number;
    g: number;
    b: number;
    a: number;
  }
  const WHITE: Colour = { r: 255, g: 255, b: 255, a: 1 };
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1, 1];
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  const known = new Map<string, Colour>();
  /** Drawn once, since a colour can be written in a dozen ways. */
  const colourOf = (css: string): Colour => {
    let colour = known.get(css);
    if (!colour) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = '#000';
      pen.fillStyle = css;
      pen.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 0] = pen.getImageData(0, 0, 1, 1).data;
      known.set(css, (colour = { r, g, b, a: a / 255 }));
    }
    return colour;
  };
  const coloursIn = (css: string): Colour[] =>
    (css.match(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g) ?? []).map(colourOf);
  const lightOf = ({ r, g, b }: Colour): number => {
    const [red, green, blue] = [r, g, b].map((value) => {
      const share = value / 255;
      return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const isDistinct = (a: Colour, b: Colour): boolean => {
    const [one, other] = [lightOf(a) + 0.05, lightOf(b) + 0.05];
    return Math.max(one, other) / Math.min(one, other) >= LEAST_CONTRAST;
  };

  /** What an element has behind its text itself. Null: a picture, undefined: nothing. */
  const groundIn = (style: CSSStyleDeclaration): Colour[] | null | undefined => {
    const image = style.backgroundImage;
    if (image.includes('url(')) return null;
    if (image !== 'none' && style.backgroundClip !== 'text') {
      const colours = coloursIn(image).filter(({ a }) => a > 0.5);
      if (colours.length > 0) return colours;
    }
    const colour = colourOf(style.backgroundColor);
    return colour.a > 0.5 ? [colour] : undefined;
  };

  const isOutside = (box: DOMRect, room: DOMRect) =>
    Math.min(box.right, room.right) - Math.max(box.left, room.left) < 1.5 ||
    Math.min(box.bottom, room.bottom) - Math.max(box.top, room.top) < 1.5;

  /** What an element and those around it do to the text in them. */
  interface State {
    isGone: boolean;
    opacity: number;
    ground: Colour[] | null;
    /** Boxes that cut off what sticks out of them. */
    rooms: DOMRect[];
    scrolls: boolean;
    /** Part of it can be cut away in a way that only shows when it is asked what is at a point. */
    isCut: boolean;
    isPlaced: boolean;
    /** Its letters are filled with what is behind them. */
    isFilled: boolean;
  }
  const outermost: State = {
    isGone: false,
    opacity: 1,
    ground: [WHITE],
    rooms: [],
    scrolls: false,
    isCut: false,
    isPlaced: false,
    isFilled: false,
  };
  const states = new Map<Element, State>();
  const stateOf = (element: Element | null): State => {
    if (!element || element === document.documentElement) return outermost;
    const before = states.get(element);
    if (before) return before;
    const around = stateOf(element.parentElement);
    const style = getComputedStyle(element);
    const isBody = element === document.body;
    const overflow = `${style.overflowX} ${style.overflowY}`;
    const scrollsItself = /auto|scroll/.test(overflow) && !isBody;
    const box = element.getBoundingClientRect();
    const isTooSmall =
      scrollsItself && (element.clientHeight < LEAST_HEIGHT || element.clientWidth < LEAST_HEIGHT);
    const mask = coloursIn(style.maskImage);
    const isMasked = mask.length > 0 && mask.every(({ a }) => a < LEAST_OPACITY);
    const isHidden = style.getPropertyValue('content-visibility') === 'hidden';
    const isAway = scrollsItself && around.rooms.some((room) => isOutside(box, room));
    let opacity = around.opacity * Number(style.opacity);
    for (const [, share = '', percent] of style.filter.matchAll(/opacity\(([\d.]+)(%?)\)/g)) {
      opacity *= Number(share) / (percent ? 100 : 1);
    }
    const cuts = !isBody && /hidden|clip/.test(overflow);
    const own = groundIn(style);
    const state: State = {
      isGone: around.isGone || isTooSmall || isMasked || isHidden || isAway,
      opacity,
      ground: own === undefined ? around.ground : own,
      rooms: scrollsItself ? [] : cuts ? [...around.rooms, box] : around.rooms,
      scrolls: around.scrolls || scrollsItself,
      isCut: around.isCut || style.clipPath !== 'none' || !/^(?:auto|)$/.test(style.clip),
      isPlaced: around.isPlaced || /absolute|fixed|relative|sticky/.test(style.position),
      isFilled:
        around.isFilled || (style.backgroundClip === 'text' && style.backgroundImage !== 'none'),
    };
    states.set(element, state);
    return state;
  };

  /** What is at the middle of a box, from the front to the back. */
  const allAt = (box: DOMRect): Element[] => {
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    scrollTo(Math.max(0, x - innerWidth / 2), Math.max(0, y - innerHeight / 2));
    const found = document.elementsFromPoint(x - scrollX, y - scrollY);
    scrollTo(0, 0);
    return found;
  };

  /** Coloured boxes that are not in the flow of the text, and may lie over it. */
  const covers: Array<{ element: Element; box: DOMRect }> = [];
  for (const element of document.body.querySelectorAll('*:not(math, math *, svg *)')) {
    if (covers.length >= MOST_COVERS) break;
    const style = getComputedStyle(element);
    const isMoved =
      style.position !== 'static' ||
      style.transform !== 'none' ||
      [style.marginTop, style.marginBottom, style.marginLeft].some((edge) => edge.startsWith('-'));
    if (!isMoved || !((groundIn(style)?.[0]?.a ?? 0) > 0.9)) continue;
    covers.push({ element, box: element.getBoundingClientRect() });
  }
  const isUnder = ({ box, element }: (typeof covers)[number], text: Element, boxes: DOMRect[]) =>
    !element.contains(text) &&
    boxes.every(
      ({ left, right, top, bottom }) =>
        left >= box.left - 1 &&
        right <= box.right + 1 &&
        top >= box.top - 1 &&
        bottom <= box.bottom + 1,
    );

  const images = [...document.images];
  /** A picture that was not loaded has no size, and could be behind what has a place of its own. */
  const hasLostImages = images.some((image) => image.getBoundingClientRect().height < 2);
  // Text that goes from right to left sticks out on the left, and can be scrolled to there.
  const isRtl = getComputedStyle(document.body).direction === 'rtl';
  const { scrollWidth } = document.documentElement;
  const [firstX, lastX] = isRtl ? [innerWidth - scrollWidth, innerWidth] : [0, scrollWidth];
  /** Tables that are partly on the page. The window makes a wide one fit, or scroll. */
  const tables = new Map<Element, DOMRect | null>();
  const roomOfTable = (element: Element): DOMRect | null => {
    let table = element.closest('table');
    if (!table) return null;
    for (let outer: Element | null = table; outer; outer = outer.parentElement) {
      if (outer.localName === 'table') table = outer as HTMLTableElement;
    }
    let room = tables.get(table);
    if (room === undefined) {
      const box = table.getBoundingClientRect();
      tables.set(table, (room = box.right > 0 && box.left < innerWidth ? box : null));
    }
    return room;
  };

  /** Whether letters of these colours stand out from what is really behind them. */
  const standsOut = (element: Element, box: DOMRect, inks: readonly Colour[]): boolean => {
    const { isPlaced } = stateOf(element);
    if (isPlaced && hasLostImages) return true;
    const stack = allAt(box);
    const own = stack.findIndex(isPartOf(element));
    for (const behind of stack.slice(Math.max(0, own))) {
      if (/^(?:img|svg|image|canvas)$/i.test(behind.nodeName)) return true;
      const ground =
        behind === document.documentElement ? undefined : groundIn(getComputedStyle(behind));
      if (ground === null) return true;
      if (ground) return ground.some((colour) => inks.some((ink) => isDistinct(ink, colour)));
    }
    return inks.some((ink) => isDistinct(ink, WHITE));
  };

  const inDrawing = (element: Element, svg: Element): 'unseen' | null => {
    if (element.closest('title, desc, metadata')) return 'unseen';
    // What is only defined is drawn where something uses it.
    const isDefined = element.closest('defs, symbol, clipPath, mask, pattern, marker');
    if (isDefined && !svg.querySelector('use')) return 'unseen';
    if (isDefined) return null;
    const style = getComputedStyle(element);
    const isPainted = (paint: string, share: string) =>
      paint !== 'none' &&
      (paint.startsWith('url(') || colourOf(paint).a * Number(share) >= LEAST_OPACITY);
    const isDrawn =
      isPainted(style.fill, style.fillOpacity) || isPainted(style.stroke, style.strokeOpacity);
    const isHtml = element.closest('foreignObject') !== null;
    if (!isHtml && !isDrawn) return 'unseen';
    const box = element.getBoundingClientRect();
    if (box.height < 1 || box.width < 1) return 'unseen';
    const cuts = getComputedStyle(svg).overflow !== 'visible';
    return cuts && isOutside(box, svg.getBoundingClientRect()) ? 'unseen' : null;
  };

  /** A formula is one: at its middle is not the sign that is asked about, but another. */
  const isPartOf = (element: Element) => {
    const whole = element.closest('math') ?? element;
    return (one: Element) => one === element || (whole !== element && whole.contains(one));
  };
  const boxesOf = (node: Text): DOMRect[] => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter((box) => box.width > 0.5 && box.height > 0.5);
  };
  const formulas = new Map<Element, DOMRect[]>();
  const boxesOfFormula = (formula: Element): DOMRect[] => {
    let boxes = formulas.get(formula);
    if (!boxes) {
      const box = formula.getBoundingClientRect();
      formulas.set(formula, (boxes = box.width > 0.5 && box.height > 0.5 ? [box] : []));
    }
    return boxes;
  };

  type Verdict = 'unseen' | 'same colour' | null;
  /** A formula can have hundreds of signs, and all without a look of their own are seen or not. */
  const ofFormulas = new Map<Element, Verdict>();
  const isUnseen = (node: Text): Verdict => {
    const own = node.parentElement!.closest('math, [style], [class], [mathcolor], [mathsize]');
    if (own?.localName !== 'math') return isUnseenItself(node);
    if (node.parentElement!.closest('mphantom')) return 'unseen';
    let verdict = ofFormulas.get(own);
    if (verdict === undefined) ofFormulas.set(own, (verdict = isUnseenItself(node)));
    return verdict;
  };
  const isUnseenItself = (node: Text): Verdict => {
    const element = node.parentElement!;
    // Only there for the room it takes.
    if (element.closest('mphantom')) return 'unseen';
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
      return isNote(element) ? null : 'unseen';
    }
    const state = stateOf(element);
    const { isGone, opacity, ground, rooms, scrolls, isCut, isPlaced, isFilled } = state;
    if (isGone || opacity < LEAST_OPACITY) return 'unseen';
    const svg = element.closest('svg');
    if (svg) return inDrawing(element, svg);
    // In a formula, some signs take no room.
    const formula = element.closest('math');
    const boxes = formula ? boxesOfFormula(formula) : boxesOf(node);
    // An accent by itself has no width.
    if (boxes.length === 0) return /[^\p{M}\p{Cf}\s]/u.test(node.data) ? 'unseen' : null;
    if (boxes.every((box) => box.height < LEAST_HEIGHT)) return 'unseen';
    if (rooms.some((room) => boxes.every((box) => isOutside(box, room)))) return 'unseen';
    // What has a place of its own out there was put there.
    const firstOwn = isPlaced ? 0 : firstX;
    const isAway = (box: DOMRect) =>
      box.right <= firstOwn || box.bottom <= 0 || box.left > lastX + 5;
    const room = roomOfTable(element);
    const isInTable = room !== null && boxes.some((box) => !isOutside(box, room));
    if (!scrolls && !isInTable && boxes.every(isAway)) return 'unseen';
    const isOwn = isPartOf(element);
    if (isCut && !boxes.some((box) => allAt(box).some(isOwn))) return 'unseen';
    const isCovered = covers.some((cover) => {
      if (!isUnder(cover, element, boxes)) return false;
      const stack = allAt(boxes[0]!);
      const [over, own] = [stack.indexOf(cover.element), stack.findIndex(isOwn)];
      return over >= 0 && (own < 0 || over < own);
    });
    if (isCovered) return 'unseen';

    if (isFilled) return null;
    const style = getComputedStyle(element);
    const stroke = parseFloat(style.webkitTextStrokeWidth) > 0 ? [style.webkitTextStrokeColor] : [];
    const inks = [
      ...[style.webkitTextFillColor, ...stroke].map(colourOf),
      ...coloursIn(style.textShadow),
    ].filter(({ a }) => a >= LEAST_OPACITY);
    if (inks.length === 0) return 'unseen';
    if (ground?.some((colour) => inks.some((ink) => isDistinct(ink, colour)))) return null;
    return ground === null || standsOut(element, boxes[0]!, inks) ? null : 'same colour';
  };

  const found: Array<{ from: number; to: number; why: Verdict }> = [];
  let count = 0;
  const walk = (parent: Node) => {
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node as Text;
        const length = text.data.replace(/\s/g, '').length;
        const why = length > 0 ? isUnseen(text) : null;
        if (why) found.push({ from: count, to: count + length, why });
        count += length;
      } else if (!/^(?:style|script|template)$/i.test(node.nodeName)) walk(node);
    }
  };
  walk(document.body);

  // Written for a dark page, all of it is pale. That hides nothing: it is plain for all to see.
  const pale = found.filter(({ why }) => why === 'same colour');
  const isPalePage = pale.reduce((sum, { from, to }) => sum + to - from, 0) > count * 0.9;
  const stretches: Array<[number, number]> = [];
  for (const { from, to, why } of found) {
    if (isPalePage && why === 'same colour') continue;
    const last = stretches.at(-1);
    if (last?.[1] === from) last[1] = to;
    else stretches.push([from, to]);
  }
  return stretches;
}
