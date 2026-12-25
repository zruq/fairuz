/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

/**
 * What runs in the page of an interactive page while it is tried. Each function is sent there as
 * text, so it can use nothing from around it.
 */

export type Located = { x: number; y: number } | { problem: string };

/** The middle of what a step names: a CSS selector, or the words on or beside a control. */
export function locate(target: string): Located {
  const isVisible = (element: Element) => {
    const { width, height } = element.getBoundingClientRect();
    return width > 0 && height > 0 && getComputedStyle(element).visibility !== 'hidden';
  };
  const plain = (text: string | null | undefined) =>
    (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const bySelector = () => {
    try {
      return [...document.querySelectorAll(target)].filter(isVisible);
    } catch {
      return [];
    }
  };
  const byWords = () => {
    const wanted = plain(target);
    const controls = [
      ...document.querySelectorAll(
        'button, a, input, select, textarea, summary, label, [role], [onclick], [tabindex], [draggable]',
      ),
    ].filter(isVisible);
    const names = (element: Element) =>
      [
        element.textContent,
        element.getAttribute('aria-label'),
        element.getAttribute('title'),
        element.getAttribute('placeholder'),
        ...[...((element as HTMLInputElement).labels ?? [])].map((label) => label.textContent),
        /^(?:submit|button|reset)$/.test((element as HTMLInputElement).type ?? '')
          ? (element as HTMLInputElement).value
          : null,
      ].map(plain);
    const fits = (how: (name: string) => boolean) =>
      controls.filter((element) => names(element).some(how));
    const exact = fits((name) => name === wanted);
    if (exact.length > 0) return exact;
    const near = fits((name) => name.includes(wanted));
    if (near.length > 0) return near;
    // Not a control: the smallest thing with these words.
    return [...document.body.querySelectorAll('*')]
      .filter((element) => plain(element.textContent).includes(wanted) && isVisible(element))
      .slice(-1);
  };
  const [element] = [...bySelector(), ...byWords()];
  if (!element) return { problem: `Nothing on the page fits ${JSON.stringify(target)}.` };
  if ((element as HTMLButtonElement).disabled) {
    return { problem: `${JSON.stringify(target)} is disabled.` };
  }
  element.scrollIntoView({ block: 'center', inline: 'nearest' });
  const { left, top, width, height } = element.getBoundingClientRect();
  const x = Math.round(left + width / 2);
  const y = Math.round(top + height / 2);
  const onTop = document.elementFromPoint(x, y);
  if (onTop && !element.contains(onTop) && !onTop.contains(element)) {
    const covering = onTop.tagName.toLowerCase() + (onTop.id ? `#${onTop.id}` : '');
    return { problem: `${JSON.stringify(target)} is covered by <${covering}>.` };
  }
  return { x, y };
}

/** Gives a slider, a list, a date or a field its value, with the events that a person causes. */
export function setValue(target: string, value: string): string | null {
  const plain = (text: string | null | undefined) =>
    (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  const fields = [...document.querySelectorAll<Field>('input, select, textarea')];
  let found: Element | null = null;
  try {
    found = document.querySelector(target);
  } catch {
    // Words, not a selector.
  }
  const byName = (field: Field) =>
    [
      field.getAttribute('aria-label'),
      field.getAttribute('placeholder'),
      field.name,
      ...[...(field.labels ?? [])].map((label) => label.textContent),
    ].map(plain);
  const field =
    fields.find((one) => one === found) ??
    fields.find((one) => byName(one).includes(plain(target))) ??
    fields.find((one) => byName(one).some((name) => name.includes(plain(target))));
  if (!field) return `No field, slider or list fits ${JSON.stringify(target)}.`;
  if (field.disabled) return `${JSON.stringify(target)} is disabled.`;
  if (field instanceof HTMLSelectElement) {
    const option = [...field.options].find(
      (one) => one.value === value || plain(one.textContent) === plain(value),
    );
    if (!option) return `${JSON.stringify(value)} is not in the list.`;
    field.value = option.value;
  } else if (
    field instanceof HTMLInputElement &&
    (field.type === 'checkbox' || field.type === 'radio')
  ) {
    const wanted = !/^(?:false|no|off|0|)$/i.test(value);
    if (field.checked !== wanted) field.click();
    return null;
  } else {
    field.value = value;
  }
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
  return null;
}

/**
 * What they look at and use that is not where it was when this was asked last. Words change, but a
 * drawing or a button that moves because of them is a fault. Kept between two calls in the room of
 * its own that these functions run in.
 */
export function findMoved(): string[] {
  type Place = { left: number; top: number; width: number; height: number; text: string };
  const kept = globalThis as typeof globalThis & { fairuzPlaces?: Map<Element, Place> };
  // An element with this id would be found under the name as well.
  const before = kept.fairuzPlaces instanceof Map ? kept.fairuzPlaces : null;
  const now = new Map<Element, Place>();
  // Compared from the top of the page: a step scrolls to what it uses.
  const { scrollX, scrollY } = window;
  const isScrolled = scrollX !== 0 || scrollY !== 0;
  if (isScrolled) window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
  const drawings = '.stage, svg, canvas';
  const controls = 'button, input, select, textarea';
  for (const element of document.querySelectorAll(`${drawings}, ${controls}, .stage > *`)) {
    // Parts of a drawing or of a button, and the one drawing that fills its stage.
    if (element.parentElement?.closest('svg, button')) continue;
    if (element.matches('.stage > :is(svg, canvas):only-child')) continue;
    const { left, top, width, height } = element.getBoundingClientRect();
    if (width === 0 || height === 0 || getComputedStyle(element).visibility === 'hidden') continue;
    now.set(element, { left, top, width, height, text: element.textContent ?? '' });
  }
  if (isScrolled) window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
  kept.fairuzPlaces = now;

  const nameOf = (element: Element) => {
    if (element.matches(drawings)) return 'the drawing';
    const label = (element as HTMLInputElement).labels?.[0]?.textContent;
    const words = (label ?? element.getAttribute('aria-label') ?? element.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    const tag = element.tagName.toLowerCase() + (element.id ? `#${element.id.slice(0, 40)}` : '');
    return words ? `<${tag}> “${words}”` : `<${tag}>`;
  };
  const moved: string[] = [];
  for (const [element, at] of now) {
    if (moved.length === 5) break;
    const was = before?.get(element);
    if (!was) continue;
    const isDrawing = element.matches(drawings);
    const isField = element.matches('input, select, textarea');
    const hasOtherWords = !isDrawing && at.text !== was.text;
    const changes: Array<[number, string, string]> = [[at.top - was.top, 'lower', 'higher up']];
    // What says something else now may well start somewhere else in its line.
    if (isDrawing || !hasOtherWords)
      changes.push([at.left - was.left, 'to the right', 'to the left']);
    if (isDrawing || isField) changes.push([at.width - was.width, 'wider', 'narrower']);
    if (isDrawing) changes.push([at.height - was.height, 'taller', 'less tall']);
    const said = changes
      .filter(([by]) => Math.abs(by) >= 2)
      .map(([by, more, less]) => `${Math.round(Math.abs(by))} px ${by > 0 ? more : less}`);
    if (said.length > 0) moved.push(`${nameOf(element)}: ${said.join(', ')}`);
  }
  return moved;
}

/** What is on the page now. */
export function measurePage(): { text: string; isTooWide: boolean } {
  const values = [...document.querySelectorAll<HTMLInputElement>('input, select, textarea')]
    .filter(
      (field) =>
        field.type !== 'hidden' &&
        field.getBoundingClientRect().width > 0 &&
        getComputedStyle(field).visibility !== 'hidden',
    )
    .slice(0, 40)
    .map((field) => {
      const name = field.labels?.[0]?.textContent?.trim() || field.id || field.name || field.type;
      const isTicked = field.type === 'checkbox' || field.type === 'radio';
      return `[${name}: ${isTicked ? (field.checked ? 'on' : 'off') : field.value}]`;
    });
  const { scrollWidth, clientWidth } = document.documentElement;
  return {
    text: [document.body.innerText.trim(), values.join(' ')]
      .filter(Boolean)
      .join('\n')
      .slice(0, 20_000),
    isTooWide: scrollWidth > clientWidth + 1,
  };
}

/** What the page told its window: the kit keeps it there (`TOLD_KEY` in the server's kit). */
export function readTold(): unknown {
  return (window as unknown as Record<symbol, unknown>)[Symbol.for('fairuz.told')];
}
