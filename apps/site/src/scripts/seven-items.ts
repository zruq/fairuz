/** What can be done with three of the things that plugins save, each as in the app. */
import { partsOf } from './scene.ts';

const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How long a term that was gone to is lit, and how long Fairuz thinks here. */
const LIT_MS = 2200;
const THINKS_MS = 1100;

/** Without marks over the letters, and in small ones. */
const plain = (words: string) => words.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function glossary(view: HTMLElement): void {
  const part = partsOf(view);
  const [list, order, hide] = [part('terms'), part('order'), part('hide')];
  const find = part<HTMLInputElement>('find');
  const inBook = [...list.children] as HTMLElement[];
  const nameOf = (term: HTMLElement) => term.querySelector<HTMLElement>('.term-name button')!;
  /** The Arabic article is not what a word is looked up by. */
  const keys = new Map(
    inBook.map((term) => [term, plain(nameOf(term).textContent!.trim()).replace(/^ال/, '')]),
  );
  const { compare } = new Intl.Collator(document.documentElement.lang);
  const byLetter = inBook.toSorted((a, b) => compare(keys.get(a)!, keys.get(b)!));

  const look = () => {
    const wanted = plain(find.value).trim();
    const has = (term: HTMLElement, where: string) =>
      plain(term.querySelector(where)!.textContent!).includes(wanted);
    // Those that go by it, or else those that use it.
    const named = inBook.filter((term) => has(term, '.term-name'));
    const found = named.length > 0 ? named : inBook.filter((term) => has(term, '.term-means'));
    for (const term of inBook) term.hidden = !found.includes(term);
    part('none').hidden = found.length > 0;
  };
  find.oninput = look;
  find.onkeydown = ({ key }) => {
    if (key !== 'Escape') return;
    find.value = '';
    look();
  };

  order.onclick = () => {
    const words = order.querySelector('span')!;
    const { other } = order.dataset;
    order.dataset['other'] = words.textContent!;
    words.textContent = other!;
    const isByLetter = list.toggleAttribute('data-letters');
    list.append(...(isByLetter ? byLetter : inBook));
  };

  const cover = (term: HTMLElement, isCovered: boolean) => {
    term.toggleAttribute('data-covered', isCovered);
    term.querySelector<HTMLElement>('.term-means')!.inert = isCovered;
    nameOf(term).ariaExpanded = String(!isCovered);
  };
  hide.onclick = () => {
    const isHidden = hide.ariaPressed !== 'true';
    hide.ariaPressed = String(isHidden);
    for (const term of inBook) {
      cover(term, isHidden);
      (nameOf(term) as HTMLButtonElement).disabled = !isHidden;
    }
  };
  for (const term of inBook) {
    nameOf(term).onclick = () => cover(term, !('covered' in term.dataset));
  }

  for (const link of view.querySelectorAll<HTMLElement>('[data-to]')) {
    link.onclick = () => {
      find.value = '';
      look();
      const term = inBook.find((each) => each.dataset['term'] === link.dataset['to'])!;
      cover(term, false);
      // Only in the window: the page itself stays where it is.
      const { top, height } = term.getBoundingClientRect();
      const box = view.getBoundingClientRect();
      view.scrollBy({
        top: top + height / 2 - box.top - box.height / 2,
        behavior: isStill ? 'auto' : 'smooth',
      });
      term.dataset['lit'] = '';
      setTimeout(() => delete term.dataset['lit'], LIT_MS);
    };
  }
}

export function knowFirst(view: HTMLElement): void {
  const part = partsOf(view);
  const chat = part('chat');
  const subjects = [...view.querySelectorAll<HTMLElement>('.know-subject')];
  const replies = [...view.querySelectorAll<HTMLElement>('[data-reply]')];
  let timer = 0;

  const draw = () => {
    const missing = subjects.filter(({ dataset }) => !('known' in dataset));
    // Going over the first one missing is what to do next, and then reading.
    for (const subject of subjects) subject.toggleAttribute('data-next', subject === missing[0]);
    part('start').toggleAttribute('data-main', missing.length === 0);
  };
  subjects.forEach((subject, i) => {
    const does = (what: string) => subject.querySelector<HTMLElement>(`[data-does="${what}"]`)!;
    does('open').onclick = () => {
      if ('known' in subject.dataset) return;
      does('open').ariaExpanded = String(subject.toggleAttribute('data-open'));
    };
    does('know').onclick = () => {
      does('know').ariaPressed = String(subject.toggleAttribute('data-known'));
      draw();
    };
    does('over').onclick = () => {
      chat.hidden = false;
      part('asks').textContent = does('over').dataset['asks']!;
      part('thinks').hidden = false;
      for (const reply of replies) reply.hidden = true;
      clearTimeout(timer);
      timer = window.setTimeout(
        () => {
          part('thinks').hidden = true;
          replies[i]!.hidden = false;
        },
        isStill ? 0 : THINKS_MS,
      );
    };
  });
  part('close').onclick = () => (chat.hidden = true);
  draw();
}

export function plan(view: HTMLElement): void {
  const items = [...view.querySelectorAll<HTMLElement>('.plan-item')];
  const partOf = (item: HTMLElement, name: string) => item.querySelector<HTMLElement>(name)!;
  for (const item of items) {
    const [row, card] = [partOf(item, '.plan-row'), partOf(item, '.plan-card')];
    row.onclick = () => {
      for (const each of items) {
        const isOpen = each === item;
        each.toggleAttribute('data-open', isOpen);
        each.toggleAttribute('data-picked', isOpen);
        partOf(each, '.plan-row').ariaExpanded = String(isOpen);
      }
      // The one that was open above it is a row again.
      card.focus({ preventScroll: true });
      const [{ top, bottom }, box] = [card.getBoundingClientRect(), view.getBoundingClientRect()];
      const over = Math.min(0, top - box.top - 12) || Math.max(0, bottom - box.bottom + 12);
      view.scrollBy({ top: over });
    };
    const tick = (isDone: boolean) => {
      item.toggleAttribute('data-done', isDone);
      item.toggleAttribute('data-ticked', isDone);
      // What was pressed is gone, and the keyboard's place with it.
      partOf(item, isDone ? '.plan-undone' : '.plan-done').focus({ preventScroll: true });
    };
    partOf(item, '.plan-done').onclick = () => tick(true);
    partOf(item, '.plan-undone').onclick = () => tick(false);
  }
}
