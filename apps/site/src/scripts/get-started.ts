/**
 * What can be pressed on the page to get started: which system the steps are for, the warnings to
 * practice on, whose AI it is, and the first talk. All the words are in the page. Without this, all
 * of it stands one under the other.
 */
import { all, copying, name, systems } from './steps.ts';

const part = (name: string, within: ParentNode) =>
  within.querySelector<HTMLElement>(`[data-part="${name}"]`)!;

const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
const later = (ms: number) => new Promise<void>((done) => setTimeout(done, isStill ? 0 : ms));

export function begin(): void {
  systems();
  copying();
  for (const practice of all('.practice')) practiceOn(practice);
  ais();
  talks();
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

function ais(): void {
  const picker = document.querySelector<HTMLElement>('.picker')!;
  const rows = all('.picker-ai');
  const answers = all('.ai-answer');
  const own = new Map(rows.map((row) => [row, part('says', row).textContent]));
  let times = 0;

  const show = (id: string) => {
    for (const answer of answers) answer.toggleAttribute('data-chosen', answer.id === id);
    // Whoever has none of them is told to begin with the first.
    const chosen = rows.find((row) => row.dataset['ai'] === id) ?? rows[0]!;
    for (const row of rows) {
      if (row === chosen) row.setAttribute('aria-current', 'true');
      else row.removeAttribute('aria-current');
      delete row.dataset['state'];
      part('says', row).textContent = own.get(row)!;
    }
    return chosen;
  };
  /** The row says what it says in the app until the AI is ready. */
  const play = async (row: HTMLElement) => {
    const mine = ++times;
    const says = part('says', row);
    const { setUp, signIn } = picker.dataset;
    row.dataset['state'] = 'busy';
    // For OpenCode somebody signs in in a terminal.
    for (const words of row.dataset['ai'] === 'opencode' ? [setUp!] : [setUp!, signIn!]) {
      says.textContent = words;
      await later(1500);
      if (mine !== times) return;
    }
    says.textContent = own.get(row)!;
    row.dataset['state'] = 'ready';
  };
  for (const link of all('[data-ai]')) {
    link.onclick = (e) => {
      e.preventDefault();
      const id = link.dataset['ai']!;
      void play(show(id));
      name(id);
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

function talks(): void {
  const panel = document.querySelector<HTMLElement>('[data-part="talk"]')!;
  const tabs = all('[data-book]');
  let times = 0;
  const down = () =>
    panel.scrollTo({ top: panel.scrollHeight, behavior: isStill ? 'auto' : 'smooth' });

  /** As it is before anything was picked. */
  const reset = (talk: HTMLElement) => {
    times++;
    for (const each of all('[data-part="answers"], [data-part="starts"]', talk))
      each.hidden = false;
    for (const each of all(
      '[data-part="answered"], [data-part="reply"], [data-part="started"], [data-part="over"]',
      talk,
    )) {
      each.hidden = true;
    }
  };
  for (const tab of tabs) {
    tab.onclick = () => {
      for (const each of tabs) each.setAttribute('aria-pressed', String(each === tab));
      for (const talk of all('[data-talk]', panel)) {
        talk.hidden = talk.dataset['talk'] !== tab.dataset['book'];
        reset(talk);
      }
    };
  }
  for (const talk of all('[data-talk]', panel)) {
    const answers = part('answers', talk);
    const answered = all('[data-part="answered"]', talk);
    all('button', answers).forEach((button, i) => {
      button.onclick = async () => {
        const mine = ++times;
        answers.hidden = true;
        answered[i]!.hidden = false;
        await later(1100);
        if (mine !== times) return;
        const reply = part('reply', answered[i]!);
        reply.hidden = false;
        down();
        reply.querySelector('button')!.focus({ preventScroll: true });
      };
    });
    for (const each of answered) {
      const starts = part('starts', each);
      const started = all('[data-part="started"]', each);
      all('button', starts).forEach((button, i) => {
        button.onclick = () => {
          starts.hidden = true;
          started[i]!.hidden = false;
          part('over', each).hidden = false;
          down();
          part('again', each).focus({ preventScroll: true });
        };
      });
      part('again', each).onclick = () => {
        reset(talk);
        answers.querySelector('button')!.focus({ preventScroll: true });
      };
    }
  }
}
