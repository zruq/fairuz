/**
 * The page about privacy: which AI and which system the answers are for, and the story of what goes
 * out, which comes when somebody is near it. All the words are in the page.
 */
import { all, copying, name, systems } from './steps.ts';

export function privacy(): void {
  systems();
  copying();
  learns();
  const story = document.querySelector<HTMLElement>('[data-story]')!;
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      near.disconnect();
      import('./privacy-story.ts').then(
        ({ tellPrivacy }) => tellPrivacy(story),
        // Without it all of it stands there, so there is nothing to scroll through.
        () => delete story.dataset['plays'],
      );
    },
    { rootMargin: '100% 0px' },
  );
  near.observe(story);
}

function learns(): void {
  const links = all('.learns-ais [data-ai]');
  const answers = all('.learns-answer');
  const show = (id: string) => {
    for (const answer of answers) answer.toggleAttribute('data-chosen', answer.id === id);
    for (const link of links) {
      if (link.dataset['ai'] === id) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  };
  for (const link of links) {
    link.onclick = (e) => {
      e.preventDefault();
      show(link.dataset['ai']!);
      name(link.dataset['ai']!);
    };
  }
  const go = () => {
    const answer = answers.find(({ id }) => `#${id}` === location.hash);
    if (!answer) return;
    show(answer.id);
    answer.scrollIntoView();
  };
  go();
  addEventListener('hashchange', go);
}
