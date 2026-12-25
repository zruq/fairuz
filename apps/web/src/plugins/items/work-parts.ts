import {
  STAND_IN_STEP_ID,
  WORK_ABOUT_MAX_CHARS,
  WORK_ID_MAX_CHARS,
  WORK_MAX_MINUTES,
  WORK_MAX_PARTS,
  WORK_MAX_STEPS,
  WORK_SEARCH_MAX_CHARS,
  WORK_START_MAX_CHARS,
  WORK_TEXT_MAX_CHARS,
  WORK_TITLE_MAX_CHARS,
  type WorkPages,
  WorkPagesSchema,
  type WorkPart,
  WorkPartSchema,
  type WorkStep,
  WorkStepSchema,
} from '@fairuz/contracts';
import type * as next from 'fairuz/next';
import type { DataFormat, ItemData } from '../plugin.ts';

/**
 * What a plugin says can be worked on in an item, as it is saved with it. A plugin can give
 * anything: what is too long is cut, what can't be used is left out, and nothing takes the item or the
 * other parts along. `problem` is what was wrong first, in words for whoever writes the plugin, and
 * `hasFailed` says that it gave no parts at all for it.
 */
export function workPartsOf(
  kind: DataFormat,
  /** An object of its own, since the plugin gets it as it is. */
  data: ItemData,
): { parts: WorkPart[]; problem?: unknown; hasFailed?: true } {
  const reader = new PartReader();
  const parts: WorkPart[] = [];
  const { work } = kind.next ?? {};
  if (!work) return { parts };
  try {
    reader.each(work.parts(data), WORK_MAX_PARTS, 'an item can have', 'parts', (given) =>
      reader.unlessThere(parts, reader.part(given), 'two parts'),
    );
  } catch (err) {
    return { parts: [], problem: err, hasFailed: true };
  }
  return { parts, ...(reader.problem !== undefined && { problem: reader.problem }) };
}

const isQuiz = ({ doneIn }: WorkStep): boolean => doneIn !== null && 'quiz' in doneIn;

/** One of them as core has it. Null when it can't be used, which was said when it was saved. */
export function partFrom(given: next.WorkPart): WorkPart | null {
  try {
    return new PartReader().part(given);
  } catch {
    return null;
  }
}

class PartReader {
  problem: unknown;

  #say(problem: unknown): void {
    this.problem ??= problem;
  }

  /** Reads them one by one. One that can't be read is left out. */
  each<Given>(
    given: readonly Given[],
    most: number,
    who: string,
    what: string,
    read: (one: Given) => void,
  ): void {
    let count = 0;
    for (const one of given) {
      if (count === most) {
        this.#say(new Error(`work.parts: ${who} up to ${most} ${what}. The rest is left out.`));
        return;
      }
      try {
        read(one);
        count += 1;
      } catch (err) {
        this.#say(err);
      }
    }
  }

  unlessThere<One extends { id: string }>(all: One[], one: One, what: string): void {
    if (all.some(({ id }) => id === one.id)) {
      throw new Error(`work.parts: ${what} have the same \`id\`, “${one.id}”.`);
    }
    all.push(one);
  }

  #text(of: string, name: string, given: unknown, most: number, end = '…'): string {
    if (given === undefined || given === null) return '';
    if (typeof given !== 'string')
      throw new TypeError(`work.parts: \`${name}\` of ${of} is no text.`);
    const text = given.trim();
    if (text.length <= most) return text;
    this.#say(
      new Error(
        `work.parts: \`${name}\` of ${of} has ${text.length} characters. It was cut to ${most}.`,
      ),
    );
    return `${text.slice(0, most - end.length).toWellFormed()}${end}`;
  }

  #needed(of: string, name: string, given: unknown, most: number): string {
    const text = this.#text(of, name, given, most);
    if (!text) throw new TypeError(`work.parts: ${of} has no \`${name}\`.`);
    return text;
  }

  /** One that was cut would be another one. */
  #id(of: string, given: unknown): string {
    if (typeof given === 'string' && given && given.length <= WORK_ID_MAX_CHARS) {
      return given.toWellFormed();
    }
    throw new TypeError(
      `work.parts: ${of} has no \`id\` that can be used, a text of up to ${WORK_ID_MAX_CHARS} characters.`,
    );
  }

  #pages(of: string, given: next.WorkPages | undefined): WorkPages | null {
    if (!given) return null;
    const { fileId: resourceId, from, to } = given;
    const { data } = WorkPagesSchema.safeParse({ resourceId, from, to });
    if (data && data.from <= data.to) return data;
    throw new TypeError(
      `work.parts: ${of} has \`pages\` that can't be used. They have a \`fileId\`, and \`from\` and \`to\` counted from 1.`,
    );
  }

  /** Without it nothing else is different, so a wrong one is no reason to leave the part out. */
  #minutes(of: string, given: unknown): number | null {
    if (given === undefined || given === null) return null;
    if (typeof given === 'number' && given > 0 && given <= WORK_MAX_MINUTES) return given;
    this.#say(
      new Error(
        `work.parts: \`minutes\` of ${of} is no number from 1 to ${WORK_MAX_MINUTES}. It is left out.`,
      ),
    );
    return null;
  }

  part(given: next.WorkPart): WorkPart {
    if (typeof given !== 'object' || given === null) {
      throw new TypeError('work.parts: a part is an object.');
    }
    const id = this.#id('a part', given.id);
    const of = `the part “${id}”`;
    const title = this.#needed(of, 'title', given.title, WORK_TITLE_MAX_CHARS);
    const steps: WorkStep[] = [];
    this.each(given.steps ?? [], WORK_MAX_STEPS, `${of} can have`, 'steps', (one) => {
      const step = this.#step(of, one);
      // It would open the first one again.
      if (isQuiz(step) && steps.some(isQuiz)) {
        throw new Error(
          `work.parts: ${of} has two steps that are a quiz. A part has one quiz, so “${step.id}” is left out.`,
        );
      }
      this.unlessThere(steps, step, `two steps of ${of}`);
    });
    if (steps.length === 0 && given.steps?.length) {
      throw new Error(`work.parts: no step of ${of} can be used, so there is no such part.`);
    }
    const isLaidOut = steps.length > 0 && given.isLaidOut !== false;
    const group =
      given.group === undefined ? null : this.#id(`the \`group\` of ${of}`, given.group);
    return WorkPartSchema.parse({
      id,
      title,
      about: this.#text(of, 'about', given.about, WORK_ABOUT_MAX_CHARS),
      pages: this.#pages(of, given.pages),
      steps: steps.length > 0 ? steps : [{ id: STAND_IN_STEP_ID, text: title, tutorBegins: true }],
      isLaidOut,
      isDone: given.isDone === true,
      group,
      quizId: given.quizId || null,
      minutes: this.#minutes(of, given.minutes),
    });
  }

  #step(part: string, given: next.WorkStep): WorkStep {
    if (typeof given !== 'object' || given === null) {
      throw new TypeError(`work.parts: a step of ${part} is an object.`);
    }
    const id = this.#id(`a step of ${part}`, given.id);
    const of = `the step “${id}” of ${part}`;
    const { searchFor } = given;
    return WorkStepSchema.parse({
      id,
      text: this.#needed(of, 'text', given.text, WORK_TEXT_MAX_CHARS),
      doneIn: this.#doneIn(of, given.doneIn),
      pages: this.#pages(of, given.pages),
      isReading: typeof given.isReading === 'boolean' ? given.isReading : null,
      isFromMemory: given.isFromMemory === true,
      searchFor:
        searchFor === undefined
          ? null
          : this.#text(of, 'searchFor', searchFor, WORK_SEARCH_MAX_CHARS, ''),
      tutorBegins: given.tutorBegins === true,
      isHandedIn: given.isHandedIn === true,
      isToCorrect: given.isToCorrect === true,
      forTutor: this.#text(of, 'forTutor', given.forTutor, WORK_TEXT_MAX_CHARS),
    });
  }

  /** What a later Fairuz may have is nothing to open here, and then the step would say too little. */
  #doneIn(of: string, given: next.WorkStep['doneIn']): WorkStep['doneIn'] {
    if (!given) return null;
    if ('note' in given && given.note) {
      return { note: { start: this.#text(of, 'start', given.note.start, WORK_START_MAX_CHARS) } };
    }
    if ('thisItem' in given && given.thisItem) return { thisItem: true };
    if ('itemId' in given) return { itemId: this.#id(`the item of ${of}`, given.itemId) };
    if ('drawing' in given && given.drawing) return { drawing: true };
    if ('quiz' in given && given.quiz) return { quiz: true };
    throw new TypeError(
      `work.parts: \`doneIn\` of ${of} is none of { note }, { drawing: true }, { itemId }, { thisItem: true } and { quiz: true }.`,
    );
  }
}
