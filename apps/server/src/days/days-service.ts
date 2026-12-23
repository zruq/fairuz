import { dayOf, daysBetween, type Now } from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { userError } from '../user-error.ts';
import type { FreeDay } from './free-days.ts';

/** Which days are kept free from now on, and which are used again. */
export interface DaysToChange {
  free?: readonly string[];
  use?: readonly string[];
}

/** Whose days they are, when they are part of something, such as a plan the tutor made with them. */
interface CameWith {
  cameWith?: string | null;
}

/** The days kept free, before and after a change that is still to be saved. */
export interface DaysDraft {
  today: string;
  before: readonly FreeDay[];
  free: readonly FreeDay[];
}

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const names = (days: readonly FreeDay[]) => days.map(({ day }) => day);

interface DaysServiceOptions {
  db: FairuzDatabase;
  /** The learner keeps other days free now. These are all of them. */
  onSaved?: (freeDays: string[]) => void;
  /** The learner's calendar day; tests set it. */
  today?: () => string;
}

/**
 * The day it is, and the days that the learner keeps free. Whatever has work on days goes around those
 * when it is looked at, so nothing else changes with them.
 */
export class DaysService {
  readonly today: () => string;
  private readonly db: FairuzDatabase;
  private readonly onSaved?: DaysServiceOptions['onSaved'];

  constructor({ db, onSaved, today }: DaysServiceOptions) {
    this.db = db;
    this.onSaved = onSaved;
    this.today = today ?? (() => dayOf(new Date()));
  }

  /**
   * What holds now. `windowDay` is the day in the window that asks, which counts when it is a day away
   * at most.
   */
  now(windowDay?: string): Now {
    return this.nowIn(this.draft(windowDay));
  }

  draft(windowDay?: string): DaysDraft {
    const here = this.today();
    const today = windowDay && Math.abs(daysBetween(here, windowDay)) <= 1 ? windowDay : here;
    const before = this.db.freeDays.list();
    return { today, before, free: before };
  }

  nowIn({ today, free }: DaysDraft): Now {
    return { today, freeDays: names(free) };
  }

  /**
   * Keeps days free, or uses them again. With `cameWith` only those are used again that came with that
   * and that nobody else wants free: what is written anew never takes a day from the learner.
   */
  changeIn(
    draft: DaysDraft,
    { free = [], use = [] }: DaysToChange,
    { cameWith = null }: CameWith = {},
  ): void {
    const passed = [...free, ...use].find((day) => day < draft.today);
    if (passed) throw userError('day_has_passed', {}, `${passed} has passed.`);
    const isThere = (day: string) => draft.free.some((kept) => kept.day === day);
    draft.free = [
      ...draft.free
        .filter((kept) => !use.includes(kept.day) || (cameWith && kept.cameWith !== cameWith))
        // Wanted by more than what it came with: then it is theirs.
        .map((kept) =>
          free.includes(kept.day) && kept.cameWith !== cameWith
            ? { ...kept, cameWith: null }
            : kept,
        ),
      ...[...new Set(free)].filter((day) => !isThere(day)).map((day) => ({ day, cameWith })),
    ].toSorted((a, b) => a.day.localeCompare(b.day));
  }

  /** Saves it with whatever else is saved. `tell` comes once all of that is kept. */
  save({ before, free }: DaysDraft): void {
    if (!isSame(before, free)) this.db.freeDays.save(free);
  }

  /** The days that are different. When all was like that already, nobody has to hear of it. */
  tell({ before, free }: DaysDraft): string[] {
    const [was, is] = [names(before), names(free)];
    const changed = [
      ...was.filter((day) => !is.includes(day)),
      ...is.filter((day) => !was.includes(day)),
    ];
    if (changed.length > 0) this.onSaved?.(is);
    return changed.toSorted();
  }

  change(change: DaysToChange, { windowDay, ...of }: CameWith & { windowDay?: string } = {}) {
    const draft = this.draft(windowDay);
    this.changeIn(draft, change, of);
    this.db.transaction(() => this.save(draft));
    return { changed: this.tell(draft), freeDays: names(draft.free) };
  }
}
