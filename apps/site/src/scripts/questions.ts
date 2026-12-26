/** Where all answers have one place. The same as in `questions.css`. */
const ONE_PLACE = '(min-width: 720px)';

/** Shows the answer of the question that somebody picks. */
export function questions(): void {
  const rows = [...document.querySelectorAll<HTMLElement>('.row')];
  const asks = (row: HTMLElement) => row.querySelector('button')!;
  const onePlace = matchMedia(ONE_PLACE);
  /** The one that was picked last. */
  let now = rows[0]!;

  const pickOnly = (row: HTMLElement) => {
    now = row;
    for (const each of rows) asks(each).ariaExpanded = String(each === row);
  };
  /** Scrolls only as far as it takes to see all of the answer. */
  const show = (row: HTMLElement) => {
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior = isStill ? 'auto' : 'smooth';
    const answer = row.querySelector('.answer')!;
    if (onePlace.matches) {
      answer.scrollIntoView({ block: 'nearest', behavior });
      return;
    }
    // It is still opening, so its end is where its content will end. And a little of the next question.
    const end = answer.getBoundingClientRect().top + answer.firstElementChild!.scrollHeight + 20;
    const top = Math.min(end - innerHeight, asks(row).getBoundingClientRect().top);
    if (top > 0) scrollBy({ top, behavior });
  };
  for (const row of rows) {
    asks(row).onclick = () => {
      // Under their questions nothing closes by itself: what is below it would move away from
      // whoever is reading.
      if (onePlace.matches) pickOnly(row);
      else if (asks(row).ariaExpanded === 'true') {
        asks(row).ariaExpanded = 'false';
        return;
      } else {
        now = row;
        asks(row).ariaExpanded = 'true';
      }
      show(row);
    };
  }
  onePlace.onchange = () => onePlace.matches && pickOnly(now);

  /** An address such as `#files` picks that question. */
  const goTo = () => {
    const row = rows.find(({ id }) => id === location.hash.slice(1));
    if (!row) return;
    pickOnly(row);
    row.querySelector(onePlace.matches ? '.answer' : 'h2')!.scrollIntoView({
      block: onePlace.matches ? 'nearest' : 'start',
    });
  };
  goTo();
  addEventListener('hashchange', goTo);
}
