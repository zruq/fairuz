import { outOfCircle } from '@fairuz/contracts';

/** A tag, which stays as it is, or a number as the tutor writes it for its drawing: ① to ⑨. */
const TAG_OR_NUMBER = /<[^>]*>|[\u2460-\u2468]/g;

/**
 * Makes the numbers of a drawing in a reply ones to point at and press. `numbers`: those that
 * are on the page, as digits. The letter stays in the text, to be copied and quoted.
 */
export const withNumbers = (
  html: string,
  numbers: string,
  labelOf: (number: number) => string,
): string =>
  numbers === ''
    ? html
    : html.replace(TAG_OR_NUMBER, (match) => {
        const number = match.startsWith('<') ? 0 : outOfCircle(match);
        if (number === 0 || !numbers.includes(String(number))) return match;
        const label = labelOf(number).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
        return `<span role="button" tabindex="0" class="drawn-in-reply" data-drawn-number="${number}" aria-label="${label}">${match}</span>`;
      });

/** The number that something was done to, or null. */
export function numberAt(target: EventTarget | null): number | null {
  const element = target instanceof Element ? target.closest('[data-drawn-number]') : null;
  return element ? Number((element as HTMLElement).dataset.drawnNumber) : null;
}
