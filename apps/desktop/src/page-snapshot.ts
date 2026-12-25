/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

/** What a page is on screen: its HTML without what is hidden, and the pictures in it. */
export interface PageSnapshot {
  address: string;
  title: string;
  html: string;
  /** Addresses of pictures, in the order they are shown. */
  pictures: string[];
}

export interface SnapshotLimits {
  /** For pictures that come only once they are scrolled to. */
  scrollMs: number;
  picturesMs: number;
}

/** Where the page's own scripts are asked to leave the source of a formula, see `noteFormulas`. */
export const FORMULA_ATTRIBUTE = 'data-fairuz-formula';

/** What stands before an item of a list, by its CSS name, when it is not what a list usually has. */
export const MARKER_ATTRIBUTE = 'data-fairuz-marker';

/**
 * Runs among the page's own scripts: only they know what MathJax was given to draw, LaTeX or
 * MathML. What they leave is read as text, like the rest of the page.
 */
export function noteFormulas(attribute: string): void {
  const { MathJax } = window as {
    MathJax?: {
      startup?: {
        document?: {
          math?: Iterable<{
            math: string;
            display: boolean;
            typesetRoot?: Element;
            inputJax?: { name?: string };
          }>;
        };
      };
    };
  };
  for (const { math, display, typesetRoot, inputJax } of MathJax?.startup?.document?.math ?? []) {
    const kind = inputJax?.name === 'TeX' ? (display ? 'block' : 'inline') : 'mathml';
    if (kind === 'mathml' && !math.startsWith('<math')) continue;
    typesetRoot?.setAttribute(attribute, `${kind}:${math}`);
  }
}

/**
 * Runs in the page, apart from its scripts, so it can use nothing from outside itself: it is sent
 * there as text.
 */
export async function snapshotPage(
  limits: SnapshotLimits,
  formulaAttribute: string,
  markerAttribute: string,
): Promise<PageSnapshot> {
  /** Smaller than this it is a button or a counter of visits, not a picture. */
  const SMALLEST_PICTURE = 48;
  const LEFT_OUT = new Set(
    'SCRIPT STYLE LINK META TEMPLATE NOSCRIPT IFRAME OBJECT EMBED AUDIO VIDEO SOURCE BUTTON INPUT SELECT TEXTAREA DIALOG'.split(
      ' ',
    ),
  );
  const KEPT_ATTRIBUTES =
    'id name class role lang dir title alt colspan rowspan start reversed datetime itemprop property rel open'.split(
      ' ',
    );
  /** What formulas are drawn with. Their source is there too, where nobody sees it. */
  const FORMULA = `math, mjx-container, .katex, .MathJax, .MathJax_Display, .MathJax_SVG, .MathJax_SVG_Display, .MathJax_Preview, .mwe-math-element, script[type^="math/tex"], [${formulaAttribute}]`;
  const BLOCK = /^(?:block|flow-root|flex|grid|table|list-item)$/;
  const TEXT_LEVEL = new Set(
    'A ABBR B CITE CODE EM I LABEL MARK SMALL SPAN STRONG TIME'.split(' '),
  );
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  for (const image of document.images) image.loading = 'eager';
  const height = document.documentElement.scrollHeight;
  const until = performance.now() + limits.scrollMs;
  for (let y = 0; y < height && performance.now() < until; y += window.innerHeight) {
    window.scrollTo(0, y);
    await wait(50);
  }
  window.scrollTo(0, 0);
  const coming = Array.from(document.images)
    .filter((image) => !image.complete)
    .map(
      (image) =>
        new Promise((resolve) => {
          image.addEventListener('load', resolve);
          image.addEventListener('error', resolve);
        }),
    );
  await Promise.race([Promise.all(coming), wait(limits.picturesMs)]);

  const pictures = new Set<string>();
  const output = document.implementation.createHTMLDocument('');

  const pictureOf = (source: string, alt: string, { width, height }: DOMRect): Element => {
    const image = output.createElement('img');
    image.setAttribute('src', source);
    if (alt) image.setAttribute('alt', alt);
    if (width > 0) image.setAttribute('width', String(Math.round(width)));
    if (height > 0) image.setAttribute('height', String(Math.round(height)));
    return image;
  };
  const isPicture = ({ width, height }: DOMRect) => Math.max(width, height) >= SMALLEST_PICTURE;

  /** A drawing takes its colors from the page's styles, which do not come along. */
  const drawingOf = (svg: SVGSVGElement): Element | null => {
    const box = svg.getBoundingClientRect();
    if (!isPicture(box)) return null;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    const [from, to] = [svg, copy].map((root) => [root, ...root.querySelectorAll('*')]);
    for (const [i, element] of from!.entries()) {
      const style = getComputedStyle(element);
      const drawn = to![i]!;
      for (const name of [
        'fill',
        'stroke',
        'stroke-width',
        'stroke-dasharray',
        'opacity',
        'display',
        'font-family',
        'font-size',
        'font-weight',
        'text-anchor',
        'dominant-baseline',
      ]) {
        drawn.setAttribute(name, style.getPropertyValue(name));
      }
    }
    copy.querySelectorAll('script').forEach((script) => script.remove());
    copy.setAttribute('width', String(box.width));
    copy.setAttribute('height', String(box.height));
    const text = new XMLSerializer().serializeToString(copy);
    const name = svg.getAttribute('aria-label') ?? svg.querySelector('title')?.textContent ?? '';
    return pictureOf(`data:image/svg+xml,${encodeURIComponent(text)}`, name.trim(), box);
  };

  const canvasOf = (canvas: HTMLCanvasElement): Element | null => {
    const box = canvas.getBoundingClientRect();
    if (!isPicture(box)) return null;
    try {
      return pictureOf(canvas.toDataURL(), canvas.getAttribute('aria-label') ?? '', box);
    } catch {
      // Drawn with something from another site, which browsers keep to themselves.
      return null;
    }
  };

  const imageOf = (image: HTMLImageElement): Element | null => {
    const source = image.currentSrc || image.src || image.dataset['src'] || '';
    const box = image.getBoundingClientRect();
    const isLoaded = image.complete && image.naturalWidth > 0;
    if (isLoaded && Math.max(image.naturalWidth, image.naturalHeight) < 24) return null;
    let address: URL;
    try {
      address = new URL(source, document.baseURI);
    } catch {
      return null;
    }
    if (/^https?:$/.test(address.protocol)) pictures.add(address.href);
    else if (address.protocol !== 'data:') return null;
    return pictureOf(address.href, image.alt, box);
  };

  const formulaOf = (element: Element): Node | null => {
    const noted = (source: string) => {
      const formula = output.createElement('span');
      formula.setAttribute(formulaAttribute, source);
      return formula;
    };
    if (element instanceof HTMLScriptElement) {
      const kind = element.type.includes('mode=display') ? 'block' : 'inline';
      return noted(`${kind}:${element.text}`);
    }
    // MathJax 2 leaves the source in a script right after what it drew.
    const next = element.nextElementSibling;
    const isTwice = next instanceof HTMLScriptElement && next.type.startsWith('math/tex');
    if (isTwice || element.matches('.MathJax_Preview')) return null;
    // What was drawn comes before what was written: it knows the site's own LaTeX commands.
    const math = element.matches('math') ? element : element.querySelector('math');
    if (math) {
      const copy = output.importNode(math, true);
      for (const part of [copy, ...copy.querySelectorAll('*')]) {
        for (const { name } of Array.from(part.attributes)) {
          if (/^(?:data|aria)-/.test(name)) part.removeAttribute(name);
        }
      }
      return copy;
    }
    const source = element.getAttribute(formulaAttribute);
    if (source) return noted(source);
    return output.createTextNode(element.textContent ?? '');
  };

  /** An answer or a section that opens with a click. Nobody can open it on paper. */
  const isFolded = (element: Element): boolean =>
    element.closest('main, article, [role=main]') !== null &&
    (element.previousElementSibling?.tagName === 'DT' ||
      (element.id !== '' &&
        document.querySelector(
          `:is(main, article, [role=main]) [aria-expanded="false"][aria-controls="${CSS.escape(element.id)}"]`,
        ) !== null));

  /** Over the page rather than in it: a question about cookies, a chat, a bar of the site. */
  const isOverlay = (element: Element, { position }: CSSStyleDeclaration): boolean =>
    position === 'fixed' &&
    (element.textContent?.length ?? 0) < (document.body.textContent?.length ?? 0) / 2;

  /** Said by screen readers only: “opens in a new tab”. */
  const isUnseen = (element: Element, style: CSSStyleDeclaration): boolean => {
    if (style.position !== 'absolute' && style.position !== 'fixed') return false;
    const { width, height, right, bottom } = element.getBoundingClientRect();
    return (
      (style.overflow !== 'visible' && Math.min(width, height) <= 1) ||
      right <= 0 ||
      bottom + window.scrollY <= 0 ||
      /^rect\((?:[01](?:px)?[, ]*){4}\)$/.test(style.clip) ||
      /^inset\((?:50|100)%\)$/.test(style.clipPath)
    );
  };

  const plainCopy = (element: Element, { display, listStyleType }: CSSStyleDeclaration) => {
    // Some put a word of a sentence in a block, and give it the look of a word.
    const isWord =
      /^(?:DIV|P)$/.test(element.tagName) &&
      (display === 'inline' || (display.startsWith('inline-') && element.childElementCount === 0));
    const name =
      isWord || element.tagName === 'BUTTON'
        ? 'span'
        : element.localName.replace(/[^a-z\d-]/g, '') || 'div';
    const copy = output.createElement(name);
    if (name === 'li') {
      const usual =
        element.parentElement?.tagName === 'OL' ? /^decimal$/ : /^(?:disc|circle|square)$/;
      // “a)” and “iv.” are how the text refers to them.
      if (!usual.test(listStyleType)) copy.setAttribute(markerAttribute, listStyleType);
      const number = element.getAttribute('value');
      if (number !== null) copy.setAttribute('value', number);
    }
    for (const name of KEPT_ATTRIBUTES) {
      const value = element.getAttribute(name);
      if (value !== null) copy.setAttribute(name, value);
    }
    if (element instanceof HTMLAnchorElement && element.href)
      copy.setAttribute('href', element.href);
    return copy;
  };

  /** What shows inside an element: in a component, what it is made of, not what it was given. */
  const childrenOf = (element: Element): Iterable<Node> => {
    if (element.shadowRoot) return element.shadowRoot.childNodes;
    if (element instanceof HTMLSlotElement) {
      const assigned = element.assignedNodes();
      if (assigned.length > 0) return assigned;
    }
    return element.childNodes;
  };

  const add = (node: Node, into: Node, isHidden: boolean): void => {
    if (node instanceof Text) {
      if (!isHidden) into.appendChild(output.createTextNode(node.data));
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.matches(FORMULA)) {
      const formula = formulaOf(node);
      if (formula) into.appendChild(formula);
      return;
    }
    // Pictures that open larger with a click are in one.
    const holdsPicture =
      node.tagName === 'BUTTON' &&
      Array.from(node.querySelectorAll('img')).some((image) =>
        isPicture(image.getBoundingClientRect()),
      );
    if (LEFT_OUT.has(node.tagName) && !holdsPicture) return;
    const style = getComputedStyle(node);
    if (style.display === 'none' && !isFolded(node)) return;
    if (isOverlay(node, style) || isUnseen(node, style)) return;
    const hidden = style.visibility !== 'visible';
    const picture =
      node instanceof SVGSVGElement
        ? drawingOf
        : node instanceof HTMLCanvasElement
          ? canvasOf
          : node instanceof HTMLImageElement
            ? imageOf
            : null;
    if (picture) {
      const made = hidden ? null : (picture as (element: Element) => Element | null)(node);
      if (made) into.appendChild(made);
      return;
    }
    const copy = plainCopy(node, style);
    // The other way round: words that stand on a line of their own.
    const isLine = TEXT_LEVEL.has(node.tagName) && BLOCK.test(style.display);
    /** Before and after it, whatever keeps it apart from the words around it. */
    const separate = (margin: string) => {
      const last = into.lastChild;
      const isWords = last instanceof Text || TEXT_LEVEL.has(last?.nodeName ?? '');
      if (!last || !isWords || /^$|\s$/.test(last.textContent ?? '')) return;
      if (isLine) into.appendChild(output.createElement('br'));
      else if (TEXT_LEVEL.has(node.tagName) && Number.parseFloat(margin) >= 3) {
        into.appendChild(output.createTextNode(' '));
      }
    };
    separate(style.marginInlineStart);
    into.appendChild(copy);
    for (const child of childrenOf(node)) add(child, copy, hidden);
    separate(style.marginInlineEnd);
  };

  const root = document.documentElement;
  for (const name of ['lang', 'dir']) {
    const value = root.getAttribute(name);
    if (value) output.documentElement.setAttribute(name, value);
  }
  output.title = document.title;
  // Who wrote it and when, for those that say so.
  for (const meta of document.querySelectorAll('meta[name], meta[property], meta[itemprop]')) {
    output.head.appendChild(output.importNode(meta, true));
  }
  for (const facts of document.querySelectorAll('script[type="application/ld+json"]')) {
    output.head.appendChild(output.importNode(facts, true));
  }
  if (document.body) {
    for (const child of document.body.childNodes) add(child, output.body, false);
  }
  return {
    address: location.href,
    title: document.title,
    html: `<!doctype html>${output.documentElement.outerHTML}`,
    pictures: [...pictures],
  };
}
