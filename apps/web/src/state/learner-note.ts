import { createStore } from 'zustand/vanilla';
import { RpcError } from '../lib/server-messages.ts';

/** A note as the server has it. `version` changes with what it says. */
export interface SavedNote {
  content: string;
  version: string;
}

export interface LearnerNoteState {
  /** The note as it is being written; null until it has been read. */
  text: string | null;
  /** The note the server has, as far as we know. */
  saved: SavedNote | null;
  /** On a `conflict`: the note as it was changed elsewhere, for the learner to choose. */
  theirs: SavedNote | null;
  status: 'idle' | 'saving' | 'saved' | 'failed' | 'too_long' | 'conflict';
  /** How often it could not be saved, one time after the other. */
  failures: number;
  /** It could not be saved, and now it is. */
  isBack: boolean;
  /** How often what it says came from elsewhere while it was open, such as from a chat. */
  arrivals: number;
}

export interface LearnerNoteServer {
  read: () => Promise<SavedNote>;
  /** Refused when the note is no longer the one of `baseVersion`. */
  save: (content: string, baseVersion: string) => Promise<SavedNote>;
}

const SAVE_DELAY_MS = 800;

/** What the server says to a save that began from another text. */
const CHANGED_ELSEWHERE: readonly string[] = ['profile_changed', 'project_text_changed'];

/** Files end in a line break and editors drop it, so that alone is no difference. */
function isSameText(a: string, b: string): boolean {
  return a.trimEnd() === b.trimEnd();
}

/**
 * What the learner tells the tutor: about themselves (`profile.md`), or about a project. It is saved a
 * moment after they stop typing, and lives outside the page that shows it, so text that couldn't be
 * saved is still there when they come back.
 */
export class LearnerNote {
  readonly store = createStore<LearnerNoteState>(() => ({
    text: null,
    saved: null,
    theirs: null,
    status: 'idle',
    failures: 0,
    isBack: false,
    arrivals: 0,
  }));
  readonly #server: LearnerNoteServer;
  readonly #onLost: () => void;
  readonly #maxChars: number;
  readonly #delayMs: number;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #saving: Promise<void> | null = null;
  #saveCount = 0;
  #viewers = 0;

  /** `onLost`: the learner left the page and the note could not be saved. */
  constructor(
    server: LearnerNoteServer,
    onLost: () => void,
    { maxChars, delayMs = SAVE_DELAY_MS }: { maxChars: number; delayMs?: number },
  ) {
    this.#server = server;
    this.#onLost = onLost;
    this.#maxChars = maxChars;
    this.#delayMs = delayMs;
  }

  /** The note is on screen. Call what this returns when it no longer is. */
  show(): () => void {
    this.#viewers++;
    return () => {
      this.#viewers--;
      void this.flush().catch(() => {
        if (this.#viewers === 0) this.#onLost();
      });
    };
  }

  /** Reads the file again, as it can be edited outside the app, then saves what still isn't. */
  async refresh(): Promise<void> {
    const count = this.#saveCount;
    const current = await this.#server.read();
    // Read before a save finished: what the save returned is newer.
    if (count !== this.#saveCount || this.#saving) return;
    this.#meet(current);
    if (this.#canSave()) await this.flush();
  }

  write(next: string): void {
    const { text, status } = this.store.getState();
    if (text === null || isSameText(next, text)) return;
    this.store.setState({ text: next });
    clearTimeout(this.#timer);
    if (status === 'conflict') return;
    if (next.length > this.#maxChars) {
      this.#become('too_long');
      return;
    }
    if (status === 'too_long') this.#become(this.#unsavedStatus());
    this.#timer = setTimeout(() => void this.flush().catch(() => undefined), this.#delayMs);
  }

  /** Resolves once the server has everything; rejects when it can't be saved, or not as it is. */
  flush(): Promise<void> {
    clearTimeout(this.#timer);
    // One save at a time: the running one picks up what was typed meanwhile.
    this.#saving ??= this.#save().finally(() => {
      this.#saving = null;
    });
    return this.#saving;
  }

  /** What it was about is gone, and what was not saved goes with it. */
  end(): void {
    clearTimeout(this.#timer);
    const { saved } = this.store.getState();
    if (saved) this.#take(saved);
  }

  /** Settles a conflict with the text on screen. */
  async keepMine(): Promise<void> {
    const { theirs } = this.store.getState();
    if (!theirs) return;
    this.#become(this.#unsavedStatus(), { saved: theirs, theirs: null });
    await this.flush();
  }

  /** Settles a conflict with the text from elsewhere. */
  takeTheirs(): void {
    const { theirs } = this.store.getState();
    if (!theirs) return;
    this.#take(theirs);
  }

  /** What was said of saving before is over with that. */
  #become(status: LearnerNoteState['status'], more: Partial<LearnerNoteState> = {}): void {
    this.store.setState({ isBack: false, ...more, status });
  }

  /** Of a text that is not saved: one that failed has failed until it is, whatever came between. */
  #unsavedStatus(): 'too_long' | 'failed' | 'idle' {
    const { text, failures } = this.store.getState();
    if (text!.length > this.#maxChars) return 'too_long';
    return failures > 0 ? 'failed' : 'idle';
  }

  #settle(more: Partial<LearnerNoteState> = {}): void {
    const isBack = this.store.getState().failures > 0;
    this.#become('saved', { ...more, failures: 0, isBack });
  }

  #take(note: SavedNote): void {
    const { text, arrivals } = this.store.getState();
    this.#become('idle', {
      text: note.content,
      saved: note,
      theirs: null,
      failures: 0,
      arrivals: text === null || isSameText(text, note.content) ? arrivals : arrivals + 1,
    });
  }

  #isUnsaved(): boolean {
    const { text, saved } = this.store.getState();
    return text !== null && saved !== null && !isSameText(text, saved.content);
  }

  #canSave(): boolean {
    const { text, status } = this.store.getState();
    return this.#isUnsaved() && status !== 'conflict' && text!.length <= this.#maxChars;
  }

  async #save(): Promise<void> {
    while (this.#isUnsaved()) {
      if (!this.#canSave()) throw new Error('The note cannot be saved as it is');
      const { text, saved, status } = this.store.getState();
      // Trying again is no success yet.
      if (status !== 'failed') this.#become('saving');
      this.#saveCount++;
      try {
        this.store.setState({ saved: await this.#server.save(text!, saved!.version) });
      } catch (err) {
        await this.#recover(err);
      }
    }
    const { status } = this.store.getState();
    if (status === 'saving' || status === 'failed') this.#settle();
    else if (status === 'too_long') this.#become('idle');
  }

  /** Returns when the save is worth trying again: the note only looked changed elsewhere. */
  async #recover(err: unknown): Promise<void> {
    if (err instanceof RpcError && CHANGED_ELSEWHERE.includes(err.notice.code)) {
      const before = this.store.getState().saved?.version;
      try {
        this.#meet(await this.#server.read());
      } catch {
        this.#fail();
        throw err;
      }
      const { status, saved } = this.store.getState();
      if (status !== 'conflict' && saved?.version !== before) return;
      if (status === 'conflict') throw err;
    }
    this.#fail();
    throw err;
  }

  #fail(): void {
    const { failures } = this.store.getState();
    this.store.setState({ failures: failures + 1 });
    this.#become(this.#unsavedStatus());
  }

  /** Takes in the note as the server has it now. */
  #meet(current: SavedNote): void {
    const { text, saved, status } = this.store.getState();
    if (!this.#isUnsaved()) {
      if (current.version !== saved?.version) this.#take(current);
    } else if (isSameText(text!, current.content)) {
      // It got there, and only the answer was lost.
      this.#settle({ saved: current, theirs: null });
    } else if (current.version === saved!.version || isSameText(saved!.content, current.content)) {
      this.store.setState({ saved: current, theirs: null });
      if (status === 'conflict') this.#become(this.#unsavedStatus());
    } else {
      clearTimeout(this.#timer);
      this.#become('conflict', { theirs: current });
    }
  }
}
