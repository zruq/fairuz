/** Goes through choosing an AI, as the app does it. It waits where somebody has something to do. */
import { GIVEN, given } from './give.ts';
import { all, name, part } from './steps.ts';

const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How many seconds it "downloads", and how long one of them is here. */
const SECONDS = 3;
const SECOND = isStill ? 300 : 900;
const later = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function choose(): void {
  const root = document.querySelector<HTMLElement>('[data-setup="choose"]')!;
  const [ring, ask, goOn] = (['ring', 'ask', 'go-on'] as const).map((each) => part(each, root)) as [
    HTMLElement,
    HTMLElement,
    HTMLElement,
  ];
  const rows = all('[data-row]', root);
  const browsers = all('[data-browser]', root);
  const notes = all('[data-note]', root);
  /** What each says before anything was pressed. */
  const own = new Map(
    [ask, ...rows.flatMap((row) => [part('says', row), part('state', row)])].map((each) => [
      each,
      each.textContent!.trim(),
    ]),
  );
  const back = (each: HTMLElement) => (each.textContent = own.get(each)!);
  let times = 0;

  /** On Windows, only they themselves can install it. */
  const isByHand = (row: HTMLElement) =>
    row.dataset['row'] === 'opencode' && document.documentElement.dataset['about'] === 'windows';
  const checkAgain = (row: HTMLElement) => {
    const state = part('state', row);
    state.hidden = false;
    state.textContent = state.dataset['again']!;
    part('more', row).hidden = false;
  };
  const isBusy = (now: boolean) => {
    root.toggleAttribute('data-busy', now);
    ring.toggleAttribute('data-busy', now);
  };
  const reset = () => {
    times++;
    isBusy(false);
    back(ask);
    goOn.hidden = true;
    for (const browser of browsers) browser.hidden = true;
    for (const row of rows) {
      delete row.dataset['chosen'];
      back(part('says', row));
      back(part('state', row));
      part('state', row).hidden = false;
      for (const each of ['more', 'stop', 'model']) part(each, row).hidden = true;
      if (isByHand(row)) checkAgain(row);
    }
  };
  /** What there is to know about it, under the window. */
  const tell = (id: string) => {
    part('try', root).hidden = true;
    for (const note of notes) note.toggleAttribute('data-shown', note.dataset['note'] === id);
    for (const need of all('.needs [data-take]', root))
      need.setAttribute('aria-pressed', String(need.dataset['take'] === id));
  };
  const isDone = (row: HTMLElement) => {
    isBusy(false);
    row.dataset['chosen'] = '';
    back(part('says', row));
    for (const each of ['more', 'stop', 'state']) part(each, row).hidden = true;
    part('model', row).hidden = false;
    ask.textContent = ask.dataset['done']!;
    goOn.hidden = false;
    goOn.focus({ preventScroll: true });
  };

  const take = async (id: string) => {
    const row = rows.find((each) => each.dataset['row'] === id)!;
    const says = part('says', row);
    reset();
    const mine = times;
    tell(id);
    name(id);
    if (isByHand(row)) return;
    row.dataset['chosen'] = '';
    isBusy(true);
    part('state', row).hidden = true;
    part('stop', row).hidden = false;

    const clock = document.createElement('time');
    clock.ariaLive = 'off';
    says.replaceChildren(says.dataset['setting']!, clock);
    for (let second = 0; second < SECONDS; second++) {
      clock.textContent = `0:0${second}`;
      await later(SECOND);
      if (mine !== times) return;
    }
    const browser = browsers.find((each) => each.dataset['browser'] === id);
    if (!browser) {
      // What comes next is for a terminal, and Fairuz can't do it for them.
      reset();
      checkAgain(row);
      return;
    }
    part('more', row).hidden = false;
    says.textContent = says.dataset['signIn']!;
    await later(isStill ? 0 : 500);
    if (mine !== times) return;
    browser.hidden = false;
    const allow = part('allow', browser);
    allow.focus({ preventScroll: true });
    allow.onclick = async () => {
      browser.hidden = true;
      await later(isStill ? 0 : 500);
      if (mine === times) isDone(row);
    };
  };

  for (const row of rows) {
    const pick = row.querySelector<HTMLElement>('[data-take]')!;
    const id = row.dataset['row']!;
    part('stop', row).onclick = () => {
      reset();
      pick.focus({ preventScroll: true });
    };
    pick.onclick = () => {
      if ('busy' in root.dataset || !part('model', row).hidden) return;
      const isTold = notes.some((note) => note.dataset['note'] === id && 'shown' in note.dataset);
      if (isTold && !part('more', row).hidden) {
        // They have done meanwhile what only they can do.
        reset();
        isDone(row);
      } else void take(id);
    };
  }
  for (const need of all('.needs [data-take]', root))
    need.onclick = () => void take(need.dataset['take']!);
  goOn.onclick = () =>
    document.querySelector('#talk')!.scrollIntoView({ behavior: isStill ? 'auto' : 'smooth' });

  // Another system changes what Fairuz can do by itself. The root says which one it is as well.
  for (const link of all('a[data-system], a[data-file]')) link.addEventListener('click', reset);
  reset();
  const asked = () => {
    const id = location.hash.slice(1);
    if (notes.some((note) => note.dataset['note'] === id)) tell(id);
  };
  asked();
  addEventListener('hashchange', asked);

  document.addEventListener(GIVEN, () =>
    part('held', root).replaceChildren(...given().map((thing) => thing.cloneNode(true))),
  );
}
