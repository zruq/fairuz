/** The first talk about what somebody gave Fairuz, and the project that opens at its end. */
import { GIVEN, given } from './give.ts';
import { all, part } from './steps.ts';

const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
const later = (ms: number) => new Promise<void>((done) => setTimeout(done, isStill ? 0 : ms));

export function firstTalk(): void {
  const root = document.querySelector<HTMLElement>('[data-setup="talk"]')!;
  const [setup, ring, scroll, again] = (['setup', 'ring', 'scroll', 'again'] as const).map((each) =>
    part(each, root),
  ) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const picks = all('[data-about-talk]', root);
  const moments = all('li', part('moments', root));
  let times = 0;
  /** They have begun, or picked a book here. What they give Fairuz from then on changes nothing. */
  let isTheirs = false;

  const at = (moment: number) =>
    moments.forEach((each, i) => {
      if (i === moment) each.setAttribute('aria-current', 'step');
      else each.removeAttribute('aria-current');
    });
  const down = () =>
    scroll.scrollTo({ top: scroll.scrollHeight, behavior: isStill ? 'auto' : 'smooth' });
  scroll.onscroll = () => scroll.toggleAttribute('data-cut', scroll.scrollTop > 4);

  const show = (pick: HTMLElement) => {
    const { aboutTalk: id, of } = pick.dataset;
    times++;
    at(0);
    again.hidden = true;
    setup.hidden = false;
    delete ring.dataset['busy'];
    for (const opened of all('[data-opened]', root)) opened.hidden = true;
    for (const each of picks) each.setAttribute('aria-pressed', String(each === pick));
    for (const talk of all('[data-talk]', root)) {
      talk.hidden = talk.dataset['talk'] !== id;
      part('answers', talk).hidden = false;
      for (const each of ['answered', 'thinks', 'reply'])
        for (const one of all(`[data-part="${each}"]`, talk)) one.hidden = true;
    }
    scroll.scrollTop = 0;
    // The thing itself lies under the arc, as when they gave it.
    const thing = document.querySelector(`[data-thing="${of}"] .thing`)!;
    const copy = thing.cloneNode(true) as HTMLElement;
    copy.style.setProperty('--i', '0');
    part('held', root).replaceChildren(copy);
  };

  for (const talk of all('[data-talk]', root)) {
    const answers = part('answers', talk);
    const opened = root.querySelector<HTMLElement>(`[data-opened="${talk.dataset['talk']}"]`)!;
    const answered = all('[data-part="answered"]', talk);
    all('button', answers).forEach((button, i) => {
      button.onclick = async () => {
        isTheirs = true;
        const mine = ++times;
        const goes = answered[i]!;
        answers.hidden = true;
        goes.hidden = false;
        part('thinks', goes).hidden = false;
        ring.dataset['busy'] = '';
        down();
        await later(1500);
        if (mine !== times) return;
        delete ring.dataset['busy'];
        part('thinks', goes).hidden = true;
        part('reply', goes).hidden = false;
        at(1);
        down();
        part('starts', goes).querySelector('button')!.focus({ preventScroll: true });
      };
    });
    answered.forEach((goes, i) =>
      all('button', part('starts', goes)).forEach((button, j) => {
        button.onclick = () => {
          for (const first of all('[data-first]', opened)) {
            first.hidden = first.dataset['first'] !== `${i}-${j}`;
            if (first.hidden) continue;
            const { name, look, at: open } = first.dataset;
            part('project', opened).textContent = name!;
            part('look', opened).hidden = !look;
            part('look-says', opened).textContent = look ?? '';
            for (const place of all('[data-place]', opened))
              place.hidden = place.dataset['place'] !== open;
          }
          setup.hidden = true;
          opened.hidden = false;
          again.hidden = false;
          at(2);
          again.focus({ preventScroll: true });
        };
      }),
    );
  }
  for (const pick of picks) {
    pick.onclick = () => {
      isTheirs = true;
      show(pick);
    };
  }
  again.onclick = () => {
    const pick = picks.find((each) => each.getAttribute('aria-pressed') === 'true')!;
    show(pick);
    pick.focus({ preventScroll: true });
  };

  // It is about the last thing they gave Fairuz that there is a talk about.
  document.addEventListener(GIVEN, () => {
    if (isTheirs) return;
    const pick = given()
      .toReversed()
      .flatMap(({ dataset }) => picks.filter((each) => each.dataset['of'] === dataset['held']))[0];
    if (pick) show(pick);
  });
}
