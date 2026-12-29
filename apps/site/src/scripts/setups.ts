/**
 * What the page to get started needs once somebody is past its front: which part they are at, the
 * question of a Mac to practice on, and the three steps in the app. Those come together, since what
 * somebody gives Fairuz in the first is what the others go on with.
 */
import { choose } from './choose.ts';
import { firstTalk } from './first-talk.ts';
import { give } from './give.ts';
import { all, part } from './steps.ts';

export function setups(): void {
  side();
  for (const practice of all('.practice')) practiceOn(practice);
  // The last two first: they listen for what is given.
  choose();
  firstTalk();
  give();
}

function practiceOn(practice: HTMLElement): void {
  for (const button of all('button', practice)) {
    button.onclick = () => {
      part('says', practice).textContent = button.dataset['says']!;
      const { shows } = button.dataset;
      if (!shows) return;
      const screens = all('[data-at]', practice);
      for (const screen of screens) screen.hidden = screen.dataset['at'] !== shows;
      // What was pressed is gone, and the keyboard's place with it. It goes on at what comes next.
      const shown = screens.find(({ hidden }) => !hidden)!;
      shown.querySelector<HTMLElement>('[data-shows]')!.focus({ preventScroll: true });
    };
  }
}

/** The side says which part somebody is at. */
function side(): void {
  const bar = document.querySelector<HTMLElement>('.side-parts')!;
  const links = all('.side-parts a', bar);
  const parts = links.map((link) =>
    document.querySelector<HTMLElement>(link.getAttribute('href')!)!,
  );
  const look = () => {
    const at = parts.findLastIndex((each) => each.getBoundingClientRect().top < innerHeight * 0.45);
    links.forEach((link, i) => {
      link.toggleAttribute('data-done', i < at);
      if (i === at) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    });
    // Where the bar with the parts lies over the page, it comes with the first of them, not before.
    const { top } = parts[0]!.getBoundingClientRect();
    document.documentElement.toggleAttribute('data-on-way', top <= bar.offsetHeight + 1);
  };
  addEventListener('scroll', look, { passive: true });
  look();
}
