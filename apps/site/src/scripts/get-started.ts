/**
 * What can be pressed on the page to get started: which system the steps are for, and a file. The
 * rest is in `setups.ts`. All the words are in the page, and without script all of it stands one under
 * the other.
 */
import { all, copying, systems } from './steps.ts';

const root = document.documentElement;

export function begin(): void {
  systems();
  copying();
  files();
  rest();
}

/**
 * The browser fetches the file, and the page says so and shows the steps for it. Linux has two files,
 * and each has steps of its own.
 */
function files(): void {
  const ways = all('button[data-way]');
  const pick = (way: string) => {
    root.dataset['way'] = way;
    for (const each of ways) each.ariaPressed = String(each.dataset['way'] === way);
  };
  pick(root.dataset['way']!);
  for (const button of ways) button.onclick = () => pick(button.dataset['way']!);
  for (const link of all('a[data-file]')) {
    link.addEventListener('click', () => {
      const { file, on } = link.dataset;
      root.dataset['begun'] = file;
      root.dataset['about'] = on;
      if (on === 'linux') pick(file!);
    });
  }
}

/** The rest comes when somebody gets to the first part. */
function rest(): void {
  const near = new IntersectionObserver(async (entries) => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
    near.disconnect();
    (await import('./setups.ts')).setups();
  });
  for (const each of all('.part')) near.observe(each);
}
