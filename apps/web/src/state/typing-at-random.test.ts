// @vitest-environment jsdom
import type { RpcRequest } from '@fairuz/contracts';
import type { Editor } from '@tiptap/react';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { randomFrom } from '../plugins/testing/random.ts';
import { layNothingOut } from '../plugins/testing/window.tsx';
import { type Kind, SlowServer, type Written } from '../testing/slow-server.ts';
import type { openWindow, Place } from '../testing/typing-window.tsx';

/**
 * Whether anything a learner writes can get lost. Somebody writes at random in a note, in the note of
 * a passage beside its file, or in an item of a plugin, and stops, closes it, opens it again, and
 * closes the window at any moment. The tutor adds to it, and they put passages in it from elsewhere.
 * All of that is on a server that is slow, refuses things, hangs or ends by itself, with the app's
 * own editors, its own client and the server's own database (`testing/`).
 *
 * What has to be true, and is looked at after every step and every save:
 * - An editor shows every word that was written and not taken out, in order. So does the server, once
 *   the window is gone. What the tutor added is there once, or still waits.
 * - Nothing older goes over something newer.
 * - Where it says “Saved”, it is.
 * - What was saved of a note that is deleted in its tab never comes back beside the file. What was not
 *   stays there.
 *
 * What the app gives up on purpose, and so may go:
 * - A save that failed, once there is something newer. The newer one has to arrive.
 * - What the server refused, or did not get to, in the 8 seconds that a window takes at most to close
 *   (`saveBeforeClose`). A failed save is only sent again with the next change, when the note opens
 *   again, or then.
 * - What is typed in a window after its last save, on its way out, and a passage that was put in and
 *   is not in the note 5 seconds after the window was asked to close.
 *
 * Each run comes from a seed. By hand: `SEED=7` for one, `SEEDS=70` for so many new ones, and
 * `STEPS=200` for longer ones, before `pnpm exec vp test run <this file>`. 70 take about a minute, and
 * others each time, so for more, run it again. `-t note`, `-t highlight`, `-t item` or `-t deleted` is
 * for one kind.
 */
const { SEED, SEEDS, STEPS } = process.env;

const { search } = vi.hoisted(() => {
  // Before React is loaded: by the same clock it draws in the same order each time.
  vi.useFakeTimers({ now: new Date('2026-12-26T09:00:00Z') });
  return { search: { projectId: '' } };
});

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (from: object) => unknown }) => select(search),
}));

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean);
const isTheirs = (word: string) => word.startsWith('w');

/** With `deleted`, the note of a passage is deleted in its tab now and then. */
type Trial = Kind | 'deleted';
const kindOf = (trial: Trial): Kind => (trial === 'deleted' ? 'highlight' : trial);

/** One learner who writes in one thing, over several windows. */
class Run {
  readonly #kind: Kind;
  readonly #random: (below: number) => number;
  readonly #server = new SlowServer();
  readonly #written: Written;
  /**
   * Whether the tutor can be the one who makes the note of a passage, also when they have just begun to
   * write there. Not in every run: what goes wrong when they make it themselves would be found less.
   */
  readonly #tutorMakesNote: boolean;
  readonly #start = performance.now();
  readonly steps: string[] = [];
  #window!: ReturnType<typeof openWindow>;
  #places: readonly Place[] = [];
  #isGone = false;
  #made = 0;
  #lastWord = '';
  /** What was on screen after each change by the learner: only their own words. */
  readonly #past: string[] = [''];
  /** Which of those the server got last. */
  #saved = 0;
  /** All that should be there, in order. */
  #wanted: string[] = [];
  /** The name of the note, after each change of it by the learner, and which the server got last. */
  readonly #names: string[] = [''];
  #savedName = 0;
  /** From the tutor, or put in from elsewhere. */
  readonly #given = new Set<string>();
  /** Of those, what the learner took out. */
  readonly #removed = new Set<string>();
  /** What the server has, as far as the window knows, and what of that went with a deleted note. */
  #knownSaved: string[] = [];
  readonly #deleted = new Set<string>();
  /** How many notes were deleted, as the server and as the window has it. */
  #deletions = 0;
  #heardOf = 0;
  #refusedAt = -Infinity;
  /** When this window was asked to close. */
  #closingAt = Infinity;
  #editor: Editor | null = null;

  constructor(trial: Trial, seed: number) {
    const kind = kindOf(trial);
    this.#kind = kind;
    this.#random = randomFrom(seed);
    this.#tutorMakesNote = kind === 'highlight' && seed % 3 === 1;
    if (trial === 'deleted') Object.assign(this.weights, { openBeside: 8, deleteInTab: 8 });
    // While a passage gets its note is a good moment to change one's mind.
    if (kind === 'highlight') this.weights.eraseAll = 6;
    // Notes have an undo for that.
    if (kind === 'item') this.weights.takeBack = 5;
    this.#written = this.#server.makeNew(kind);
    search.projectId = this.#written.projectId;
    this.#server.onTheWayMs = () => 1 + this.#random(8);
    this.#server.onAnswer = (request, isDone, tookMs) => {
      const { method, params } = request;
      if (method === 'notePages.delete') this.#onDeleteAnswered();
      if ('content' in params || 'data' in params || 'title' in params) {
        this.#note(isDone ? `  the server took ${method}` : `  the server refused ${method}`);
      }
      if (isDone && method === 'notePages.delete') this.#noteGone();
      if (isDone) this.#checkSave(request);
      const isRead = method === 'notePages.get' || 'content' in params;
      // The window gives up after 15 s, and never knows that it was saved.
      if (isDone && isRead && tookMs < 14_900) this.#knownSaved = this.#onServer();
    };
  }

  async go(steps: number): Promise<void> {
    const names = Object.keys(this.#actions) as (keyof typeof this.weights)[];
    const list = names.flatMap((name) => Array<typeof name>(this.weights[name]).fill(name));
    await this.#open();
    // Some are in trouble from the first word on. That is when a passage gets its note.
    const moods = ['slow', 'refuse', 'hang', this.#kind === 'highlight' ? 'slow' : 'well'] as const;
    const mood = moods[this.#random(moods.length)]!;
    await this.#actions[mood]();
    this.#note(mood);
    for (let i = 0; i < steps; i++) {
      const name = list[this.#random(list.length)]!;
      if (!(await this.#actions[name]())) continue;
      this.#note(name);
      this.#look();
    }
    this.#beWell();
    await this.#pass(45_000);
    this.#note('all is quiet');
    this.#look();
    // What could not be opened or saved can be now.
    if (this.#window.hasLists()) {
      await this.#show([]);
      await this.#show([this.#kind === 'highlight' ? 'reader' : 'tab']);
      await this.#lookAgain();
    }
    await this.#closeWindow();
    await this.#open();
    await this.#lookAgain();
    await this.#closeWindow();
    if (this.#server.unknown.size > 0) {
      throw new Error(`The server of the test does not know ${[...this.#server.unknown].join()}`);
    }
  }

  /** Lets go of all that it holds: windows are kept by what they still have in mind to do later. */
  end(): void {
    if (!this.#isGone) this.#window.leave();
    this.#server.leavePage();
    vi.advanceTimersByTime(10 * 60_000);
    this.#server.db.close();
  }

  readonly weights = {
    type: 14,
    erase: 4,
    eraseAll: 2,
    takeBack: 0,
    undo: 2,
    redo: 1,
    rename: 3,
    rest: 6,
    leave: 4,
    comeBack: 14,
    openBeside: 2,
    deleteInTab: 0,
    tutorAdds: 3,
    putIn: 2,
    slow: 3,
    hang: 1,
    refuse: 3,
    well: 3,
    kill: 1,
    closeWindow: 2,
  };

  /** Each returns false when there is nothing to do it with. */
  readonly #actions: Record<keyof typeof this.weights, () => Promise<boolean>> = {
    type: async () => {
      if (!this.#canType()) return false;
      const words = 1 + this.#random(3);
      for (let i = 0; i < words && this.#canType(); i++) await this.#typeWord();
      return true;
    },
    erase: async () => {
      if (!this.#canType()) return false;
      const words = this.#screen();
      if (words.length === 0) return false;
      this.#erase(this.#random(words.length));
      await this.#pass(this.#random(300));
      return true;
    },
    eraseAll: async () => {
      if (!this.#canType()) return false;
      const field = this.#field();
      if (field) this.#write(field, '');
      else this.#editor!.chain().selectAll().deleteSelection().run();
      this.#changed();
      await this.#pass(this.#random(1_500));
      return true;
    },
    /**
     * Writes something, changes it and changes it back, with a pause after each for a save to begin.
     * They are all under way at once, on a server that refuses one of them.
     */
    takeBack: async () => {
      if (!this.#canType()) return false;
      this.#server.busyMs = () => 2_000 + this.#random(2_000);
      let left = 1 + this.#random(4);
      this.#refuseWhen(() => --left === 0);
      for (let words = 0; words < 2 && this.#canType(); words++) {
        await this.#typeWord();
        await this.#pass(800 + this.#random(600));
      }
      const last = this.#screen().indexOf(this.#lastWord);
      if (last >= 0) this.#erase(last);
      await this.#pass(800 + this.#random(12_000));
      return true;
    },
    undo: async () => this.#editor !== null && this.#canType() && this.#command('undo'),
    redo: async () => this.#editor !== null && this.#canType() && this.#command('redo'),
    rename: async () => {
      const field = this.#window.host.querySelector('textarea.fairuz-note-title');
      if (!(field instanceof HTMLTextAreaElement) || !this.#canType()) return false;
      const name = `n${++this.#made}${'abcde'.slice(0, 1 + this.#random(5))}`;
      field.focus();
      for (let i = 1; i <= name.length && this.#canType() && field.isConnected; i++) {
        this.#fill(field, name.slice(0, i));
        this.#names.push(name.slice(0, i));
        // Now and then long enough for what there is of it to be saved.
        await this.#pass(this.#random(5) === 0 ? 600 + this.#random(300) : 20 + this.#random(200));
      }
      if (this.#random(2) === 0) field.blur();
      return true;
    },
    rest: async () => {
      await this.#pass(this.#random(3) === 0 ? this.#random(8_000) : this.#random(1_500));
      return true;
    },
    leave: async () => {
      if (this.#places.length === 0) return false;
      const left = this.#places[this.#random(this.#places.length)];
      await this.#show(this.#places.filter((place) => place !== left));
      return true;
    },
    comeBack: async () => {
      if (this.#places.length > 0) return false;
      const inReader = this.#kind === 'highlight' && this.#random(2) === 0;
      await this.#show([inReader ? 'reader' : 'tab']);
      return true;
    },
    openBeside: async () => {
      if (this.#kind !== 'highlight' || this.#places.length !== 1) return false;
      await this.#show(this.#places[0] === 'tab' ? ['tab', 'reader'] : ['reader', 'tab']);
      return true;
    },
    /** They write on beside the file while the server is at it. */
    deleteInTab: async () => {
      const { host } = this.#window;
      const menu = host.querySelector<HTMLElement>('[aria-label="Comment options"]');
      const isBeside = host.querySelector('main .fairuz-note-editor') === null;
      if (!menu || !isBeside || !this.#canType()) return false;
      const press = async (selector: string, name: string) => {
        const all = [...document.querySelectorAll<HTMLElement>(selector)];
        all.find(({ textContent }) => textContent === name)!.click();
        await this.#pass(20);
      };
      menu.click();
      await this.#pass(20);
      await press('[role="menuitem"]', 'Delete…');
      const before = this.#deletions;
      let isAnswered = false;
      this.#onDeleteAnswered = () => (isAnswered = true);
      await press('[role="dialog"] button', 'Delete comment');
      for (let words = this.#random(4); words > 0 && this.#canType(); words--) {
        await this.#typeWord();
        await this.#pass(this.#random(1_200));
      }
      while (!isAnswered) await this.#pass(20);
      // By then the news of it is there as well.
      await this.#pass(50);
      this.#heardOf = this.#deletions;
      if (this.#deletions === before) await press('[role="dialog"] button', 'Cancel');
      this.#wanted = this.#wanted.filter((word) => isTheirs(word) && !this.#deleted.has(word));
      await this.#show(['reader']);
      return true;
    },
    tutorAdds: async () => {
      if (!this.#server.isRunning) return false;
      const { item, highlight } = this.#written;
      const note = this.#noteOnServer();
      const word = `t${++this.#made}`;
      if (item) {
        const input = { itemId: item.id, cards: [word] };
        this.#server.tellToolCalled(item, 'flashcards_add', input);
      } else if (note) {
        this.#server.tellTutorAdded(note.id, word);
        this.#given.add(word);
      } else if (highlight && this.#tutorMakesNote) {
        this.#server.tellTutorMade(highlight.crop.id, word);
        this.#given.add(word);
      } else return false;
      await this.#pass(this.#random(400));
      return true;
    },
    putIn: async () => {
      if (!this.#noteOnServer()) return false;
      const word = `h${++this.#made}`;
      const { id } = this.#noteOnServer()!;
      this.#window.append(word).then(
        () => {
          const isThere = this.#noteOnServer()?.id === id;
          if (isThere && performance.now() < this.#closingAt + 4_900) this.#given.add(word);
        },
        // They were told.
        () => undefined,
      );
      await this.#pass(this.#random(400));
      return true;
    },
    slow: async () => {
      const most = 200 + this.#random(6_000);
      this.#server.busyMs = () => 1 + this.#random(most);
      return true;
    },
    hang: async () => {
      // The client gives up after 15 s, though it can still be done after that.
      let ms = 2_000 + this.#random(18_000);
      this.#server.busyMs = () => {
        const now = ms;
        ms = 1;
        return now;
      };
      return true;
    },
    refuse: async () => {
      // Mostly like a full disk: it can still say what it has.
      const refusesAll = this.#random(4) === 0;
      const one = 1 + this.#random(3);
      this.#refuseWhen(() => this.#random(one) === 0, refusesAll);
      return true;
    },
    well: async () => {
      this.#beWell();
      return true;
    },
    kill: async () => {
      await this.#kill();
      return true;
    },
    closeWindow: async () => {
      await this.#closeWindow();
      await this.#open();
      return true;
    },
  };

  /** Of what saves something, or of everything. */
  #refuseWhen(isIt: () => boolean, ofAll = false): void {
    this.#server.refuses = (method) => {
      const isSave = /update|apply|ensure|save/i.test(method);
      const mayFail = isSave || (ofAll && !method.startsWith('health'));
      const isRefused = mayFail && isIt();
      if (isRefused) this.#refusedAt = performance.now();
      return isRefused;
    };
  }

  #beWell(): void {
    this.#server.busyMs = () => 1;
    this.#server.refuses = () => false;
  }

  /** The windows of one run come one after the other, and none knows anything of the last. */
  async #open(): Promise<void> {
    vi.resetModules();
    const { openWindow: open } = await import('../testing/typing-window.tsx');
    this.#isGone = false;
    this.#closingAt = Infinity;
    this.#places = [];
    this.#editor = null;
    vi.stubGlobal('WebSocket', this.#server.openPage());
    const reload = () => {
      if (this.#window === window) this.#isGone = true;
    };
    const window = open(this.#written, {
      canShow: this.#random(2) === 0,
      getBootstrap: () => this.#server.bootstrap,
      reload,
    });
    this.#window = window;
    await this.#pass(50);
    await this.#show([this.#kind === 'highlight' ? 'reader' : 'tab']);
    this.#note('opened the window');
    this.#look();
  }

  async #show(places: readonly Place[]): Promise<void> {
    this.#places = places;
    this.#window.show(places);
    await this.#pass(this.#random(2) === 0 ? 1 : 50 + this.#random(1_000));
  }

  async #pass(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    this.#meetEditor();
  }

  async #typeWord(): Promise<void> {
    const word = `w${++this.#made}${'abcde'.slice(0, 1 + this.#random(5))}`;
    this.#lastWord = word;
    const words = this.#screen();
    // Mostly at the end.
    const at = this.#random(4) === 0 ? this.#random(words.length + 1) : words.length;
    const field = this.#field();
    if (field) {
      this.#write(field, [...words.slice(0, at), word, ...words.slice(at)].join(' '));
      this.#changed();
      return this.#pass(this.#random(200));
    }
    this.#goTo(at);
    const isFirst = at === 0;
    const isAlone = words.length === 0;
    const editor = this.#editor;
    for (const letter of isAlone ? word : isFirst ? `${word} ` : ` ${word}`) {
      // It is another one once its note was deleted, and starts with what was left of that word.
      if (!this.#canType() || this.#editor !== editor) return;
      const { state, view } = this.#editor!;
      view.dispatch(state.tr.insertText(letter));
      this.#changed();
      await this.#pass(20 + this.#random(120));
    }
    const isThere = this.#canType() && this.#editor === editor;
    if (isThere && !this.#screen().includes(word)) this.#fail(`${word} is torn apart`);
  }

  /** Where each word in the editor is. */
  #spots(): { word: string; from: number; to: number }[] {
    const found: { word: string; from: number; to: number }[] = [];
    this.#editor!.state.doc.descendants((node, pos) => {
      for (const { 0: word, index } of node.text?.matchAll(/\S+/g) ?? []) {
        found.push({ word, from: pos + index, to: pos + index + word.length });
      }
    });
    return found;
  }

  /** The caret goes after so many words. */
  #goTo(words: number): void {
    const spots = this.#spots();
    const place = words === 0 ? spots[0]?.from : spots[words - 1]?.to;
    if (place === undefined) this.#editor!.commands.focus('end');
    else this.#editor!.commands.setTextSelection(place);
  }

  #erase(index: number): void {
    const field = this.#field();
    if (field) {
      const others = this.#screen().filter((_, i) => i !== index);
      this.#write(field, others.join(' '));
    } else {
      const { from, to } = this.#spots()[index]!;
      const { state, view } = this.#editor!;
      view.dispatch(state.tr.delete(from, to));
    }
    this.#changed();
  }

  async #command(name: 'undo' | 'redo'): Promise<boolean> {
    if (!this.#editor!.commands[name]()) return false;
    this.#changed();
    await this.#pass(this.#random(300));
    return true;
  }

  #field(): HTMLTextAreaElement | null {
    return this.#window.host.querySelector('textarea[aria-label="Words"]');
  }

  #write(field: HTMLTextAreaElement, text: string): void {
    field.focus();
    this.#fill(field, text);
    if (this.#random(2) === 0) field.blur();
  }

  /** As React hears of it. */
  #fill(field: HTMLTextAreaElement, text: string): void {
    // The field of React's has its own.
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  #canType(): boolean {
    // While there is no server, the window is covered.
    return !this.#isGone && this.#server.isRunning && this.#screenOrNull() !== null;
  }

  #screenOrNull(): string[] | null {
    this.#meetEditor();
    if (this.#editor) return this.#spots().map(({ word }) => word);
    const field = this.#field();
    return field ? wordsIn(field.value) : null;
  }

  #screen(): string[] {
    return this.#screenOrNull() ?? [];
  }

  /** The learner did something. */
  #changed(): void {
    const before = this.#wanted;
    this.#wanted = this.#screen();
    for (const word of this.#wanted) this.#removed.delete(word);
    for (const word of before) {
      if (!isTheirs(word) && !this.#wanted.includes(word)) this.#removed.add(word);
    }
    const theirs = this.#theirs(this.#wanted);
    if (this.#past.at(-1) !== theirs) this.#past.push(theirs);
  }

  /** Their words, without those that went with a note that was deleted. */
  #theirs(words: readonly string[]): string {
    return words.filter((word) => isTheirs(word) && !this.#deleted.has(word)).join(' ');
  }

  #onDeleteAnswered: () => void = () => undefined;

  /** The server deleted the note, with all that it had of it. */
  #noteGone(): void {
    this.#deletions++;
    // But for the letter that is typed in a blank note as the window closes: any note can have that.
    for (const word of this.#knownSaved) if (/\d/.test(word)) this.#deleted.add(word);
    this.#knownSaved = [];
    // It has nothing now, and what was written since its last save can come next.
    const left = this.#past.slice(this.#saved).map((words) => this.#theirs(wordsIn(words)));
    this.#past.splice(0, Infinity, '', ...left);
    this.#saved = 0;
    this.#names.splice(0, Infinity, '');
    this.#savedName = 0;
    this.#given.clear();
    this.#removed.clear();
  }

  /** Another one each time a note opens. */
  #meetEditor(): void {
    if (this.#isGone) return;
    const found = this.#window.host.querySelector('.fairuz-note-editor');
    this.#editor = (found as { editor?: Editor } | null)?.editor ?? null;
  }

  async #lookAgain(): Promise<void> {
    await this.#pass(1_000);
    this.#note('opened again');
    if (!this.#screenOrNull()) this.#fail('It does not open');
    this.#look();
  }

  /** What is on screen is what they wrote, and what was added to it, once. */
  #look(): void {
    const screen = this.#screenOrNull();
    if (screen) {
      this.#compare('on screen', screen);
      this.#wanted = screen;
    }
    const shown = [...this.#window.host.querySelectorAll('span')].map((e) => e.textContent);
    if (screen && shown.includes('Saved')) {
      const saved = this.#onServer();
      // It can have more already: what was just added is on its way to the screen.
      const has = saved.filter((word) => isTheirs(word) || screen.includes(word)).join(' ');
      if (has !== screen.join(' ')) this.#fail(`It says “Saved”, but saved is: ${has}`);
      const name = this.#noteOnServer()?.title;
      if (this.#names.length > 1 && name !== this.#names.at(-1)) {
        this.#fail(`It says “Saved”, but its name is ${name} and not ${this.#names.at(-1)}`);
      }
    }
  }

  #compare(where: string, words: readonly string[]): void {
    const back = words.find((word) => this.#deleted.has(word));
    if (back && this.#heardOf === this.#deletions) {
      this.#fail(`${back} is ${where} again, and its note was deleted`);
    }
    const theirs = this.#theirs(words);
    const wanted = this.#theirs(this.#wanted);
    if (theirs !== wanted)
      this.#fail(`Not ${where} as it was written: ${wanted}\n  but: ${theirs}`);
    for (const word of this.#given) {
      const times = words.filter((one) => one === word).length;
      if (times > 1) this.#fail(`${word} is ${where} ${times} times`);
      if (times === 0 && this.#wanted.includes(word))
        this.#fail(`${word} is not ${where} any more`);
      if (times === 1 && this.#removed.has(word)) this.#fail(`${word} is ${where} again`);
    }
  }

  #noteOnServer() {
    return this.#server.noteIn(this.#written.projectId);
  }

  #onServer(): string[] {
    return wordsIn(this.#server.textOf(this.#written));
  }

  /** Nothing older ever goes over something newer. */
  #checkSave({ method, params }: RpcRequest): void {
    if (method === 'pluginTools.finish' && params.answer.ok) {
      // The tutor was told that it is there.
      for (const word of wordsIn(params.answer.text)) this.#given.add(word);
    }
    if ('title' in params && params.title) {
      const at = this.#names.indexOf(params.title, this.#savedName);
      if (at < 0) this.#fail(`${method} put back an older name: ${params.title}`);
      this.#savedName = at;
    }
    const saves = 'content' in params || 'data' in params;
    if (!saves) return;
    const saved = this.#onServer();
    const back = saved.find((word) => this.#deleted.has(word));
    if (back) this.#fail(`${method} brought ${back} back, and its note was deleted`);
    const theirs = this.#theirs(saved);
    const at = this.#past.indexOf(theirs, this.#saved);
    if (at >= 0) this.#saved = at;
    else if (this.#past.includes(theirs)) {
      this.#fail(
        `${method} put back something older: ${theirs}\n  over: ${this.#past[this.#saved]}`,
      );
    } else this.#fail(`${method} saved what was never on screen: ${theirs}`);
  }

  /** The server ends by itself, and the shell starts another one. The window saves to that one. */
  async #kill(): Promise<void> {
    this.#server.kill();
    const window = this.#window;
    window.follow({ phase: 'starting' });
    this.#note('the server ended');
    let at = Infinity;
    setTimeout(
      () => {
        this.#server.startAgain();
        at = performance.now();
        if (!this.#isGone) window.follow({ phase: 'ready', server: this.#server.number });
      },
      300 + this.#random(4_000),
    );
    if (this.#random(3) === 0) {
      await this.#pass(this.#random(4_500));
      // Unless it has loaded again by then.
      if (!this.#isGone) await this.#closeWindow();
      else await this.#afterWindow(at, this.#past.length - 1);
    } else {
      while (!this.#isGone && performance.now() < at + 30_000) await this.#pass(20);
      if (!this.#isGone) this.#fail('The window did not load again');
      await this.#afterWindow(at, this.#past.length - 1);
    }
    while (!this.#server.isRunning) await vi.advanceTimersByTimeAsync(100);
    await this.#open();
  }

  async #closeWindow(): Promise<void> {
    const at = performance.now();
    this.#closingAt = at;
    const had = this.#past.length - 1;
    let isClosed = false;
    void this.#window.close().then(() => {
      isClosed = true;
    });
    this.#note('closing the window');
    // They can go on for as long as it is there.
    for (let i = this.#random(6); i > 0 && !isClosed; i--) {
      if (this.#editor && this.#canType()) {
        const { state, view } = this.#editor;
        const last = this.#spots().findLast(({ word }) => isTheirs(word));
        view.dispatch(state.tr.insertText('x', last?.to));
        this.#changed();
      }
      for (let wait = 1 + this.#random(80); wait > 0 && !isClosed; wait--) await this.#pass(1);
    }
    // The shell waits no longer than this.
    while (!isClosed && performance.now() - at < 10_000) await this.#pass(1);
    await this.#afterWindow(at, had);
  }

  async #afterWindow(at: number, had: number): Promise<void> {
    // A page that goes takes along what it has only just sent.
    this.#server.leavePage();
    const isHelpless = this.#refusedAt >= at || !this.#server.isIdle || !this.#server.isRunning;
    this.#isGone = true;
    this.#window.leave();
    this.#editor = null;
    await vi.advanceTimersByTimeAsync(10);
    // What got there before that is still done.
    while (!this.#server.isIdle) await vi.advanceTimersByTimeAsync(100);
    this.#note(
      isHelpless ? 'the window is gone, and the server took not all' : 'the window is gone',
    );
    const saved = this.#onServer();
    const hadNames = this.#names.length - 1;
    if (!isHelpless) {
      const theirs = saved.filter(isTheirs).join(' ');
      if (!this.#past.includes(theirs, had)) {
        this.#fail(`Not saved before the window went: ${this.#past[had]}\n  but: ${theirs}`);
      }
    }
    if (!isHelpless && this.#savedName < hadNames && this.#names.length > 1) {
      this.#fail(`The name is ${this.#names[this.#savedName]} and not ${this.#names.at(-1)}`);
    }
    this.#names.splice(this.#savedName + 1);
    // Where they go on from.
    this.#past.splice(this.#saved + 1);
    // What they put in themselves went with the window. The tutor's waits on the server until it is in.
    for (const word of this.#given) {
      if (!isHelpless || saved.includes(word)) continue;
      if (word.startsWith('h')) this.#given.delete(word);
      // They took it out, and the server never heard of that.
      if (this.#isPending(word)) this.#removed.delete(word);
    }
    this.#compareGiven(saved);
    this.#wanted = saved;
    for (const word of saved) this.#removed.delete(word);
  }

  #compareGiven(saved: readonly string[]): void {
    for (const word of this.#given) {
      const times = saved.filter((one) => one === word).length;
      if (times > 1) this.#fail(`${word} is saved ${times} times`);
      if (times === 1 && this.#isPending(word)) this.#fail(`${word} is saved, and still to come`);
      if (times === 0 && !this.#isPending(word) && !this.#removed.has(word)) {
        this.#fail(`${word} is gone`);
      }
    }
  }

  #isPending(word: string): boolean {
    const note = this.#noteOnServer();
    if (!note) return false;
    const { db } = this.#server;
    return db.listNoteAdditions(note.id, { status: 'pending' }).some((a) => a.markdown === word);
  }

  #note(what: string): void {
    const seconds = ((performance.now() - this.#start) / 1_000).toFixed(2);
    const screen = this.#isGone ? null : this.#screenOrNull();
    this.steps.push(
      `${seconds} s  ${what}: ${screen?.join(' ') ?? '–'} | ${this.#onServer().join(' ')}`,
    );
  }

  #fail(what: string): never {
    this.#note('then');
    throw new Error(what);
  }
}

/** A passage gets its note once in a run, and that is when most can go wrong. So those are shorter. */
const STEPS_OF: Record<Trial, number> = { note: 60, highlight: 25, item: 60, deleted: 40 };

async function run(
  trial: Trial,
  seed: number,
  steps = Number(STEPS ?? STEPS_OF[trial]),
): Promise<string[]> {
  const one = new Run(trial, seed);
  try {
    await one.go(steps);
  } catch (err) {
    const again = `SEED=${seed} pnpm exec vp test run apps/web/src/state/typing-at-random.test.ts`;
    const what = `${trial}, seed ${seed}: ${err instanceof Error ? err.message : String(err)}`;
    const steps = `What happened (on screen | on the server):\n${one.steps.join('\n')}`;
    throw new Error(`${what}\n\n${steps}\n\nAgain: ${again}`, { cause: err });
  } finally {
    one.end();
  }
  return one.steps;
}

layNothingOut();
// No spies, which would keep all that was said.
vi.stubGlobal('console', { ...console, warn: () => undefined, error: () => undefined });
afterAll(() => void vi.useRealTimers());

/**
 * The saving code was broken on purpose in 28 ways (2026-12-26), such as forgetting a save that failed,
 * letting an old one win, or not saving when an editor closes. Between them, these find 22 of those.
 * The other six have tests of their own, beside the code and in `note-saving.test.ts`. What is done
 * when a note is deleted elsewhere was broken in ten ways (2026-12-27), and `deleted` finds six. A
 * change to the steps makes other runs of them.
 */
const SEEDS_OF: Record<Trial, number[]> = {
  note: [2, 3, 19, 27, 29, 45],
  // In the last three the tutor makes the note, and they had begun to write there.
  highlight: [5, 23, 48, 103316, 16, 19, 22822],
  item: [20, 29, 38],
  // In the last one the news of the delete comes with the answer to their first words.
  deleted: [23, 46, 53, 93, 213964],
};

function seedsFor(trial: Trial): number[] {
  if (SEED) return [Number(SEED)];
  if (!SEEDS) return SEEDS_OF[trial];
  const first = Math.floor(Math.random() * 1_000_000);
  return Array.from({ length: Number(SEEDS) }, (_, i) => first + i);
}

describe('what is typed at random, on a server that is slow, fails and ends', () => {
  it.each(['note', 'highlight', 'item', 'deleted'] as const)(
    'is saved: %s',
    async (trial) => {
      const failed: Error[] = [];
      for (const seed of seedsFor(trial)) {
        await run(trial, seed).catch((err: Error) => failed.push(err));
      }
      if (failed.length === 0) return;
      const others = failed.slice(1).map(({ message }) => message.split('\n')[0]);
      throw new Error([failed[0]!.message, ...others].join('\n'), { cause: failed[0] });
    },
    (Number(SEEDS ?? 0) + 60) * 1_000,
  );

  it('is the same run each time for the same seed', async () => {
    expect(await run('highlight', 1, 30)).toEqual(await run('highlight', 1, 30));
  });
});
