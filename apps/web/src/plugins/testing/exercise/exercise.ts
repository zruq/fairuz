import type { ExactPlace, TakenQuiz, WorkPart, WorkStep } from 'fairuz/next';

/** What is in a sheet: exercises that they took from a book. */
export interface Sheet {
  exercises: Exercise[];
}
export interface Exercise {
  id: string;
  title: string;
  /** As it stands in the book. */
  text: string;
  fileId: string;
  page: number;
  place: ExactPlace | string;
  /** None until the tutor has laid them out. */
  steps: Step[];
  doneOn: string | null;
}
export interface Step {
  id: string;
  do: (typeof WAYS)[number];
  /** One instruction, in their language. */
  text: string;
  /** What the note begins with. */
  start?: string;
  /** What the tutor made to try something out in. */
  itemId?: string;
}
export const WAYS = ['read', 'try', 'write', 'correct', 'talk', 'test'] as const;

function stepOf({ fileId, page }: Exercise, step: Step): WorkStep {
  const { id, text, start, itemId } = step;
  const pages = { fileId, from: page, to: page };
  switch (step.do) {
    case 'read':
      return { id, text, pages };
    case 'try':
      // Until it is there, it is the tutor's turn to make it.
      return { id, text, ...(itemId ? { doneIn: { itemId } } : { tutorBegins: true }) };
    case 'write':
      return { id, text, doneIn: { note: { start } }, pages, isHandedIn: true };
    case 'correct':
      return { id, text, doneIn: { note: {} }, pages, isToCorrect: true };
    case 'test':
      return { id, text, doneIn: { quiz: true } };
    default:
      return { id, text, tutorBegins: true };
  }
}

export const partsOf = ({ exercises }: Sheet): WorkPart[] =>
  exercises.map((exercise) => ({
    id: exercise.id,
    title: exercise.title,
    about: `The exercise, on page ${exercise.page} of the file (resourceId=${exercise.fileId}):\n${exercise.text}`,
    steps: exercise.steps.map((step) => stepOf(exercise, step)),
    isDone: exercise.doneOn !== null,
    // Of one page they are often about the same thing.
    group: `${exercise.fileId} ${exercise.page}`,
  }));

const change = (sheet: Sheet, id: string, to: (exercise: Exercise) => Exercise): Sheet => {
  if (!sheet.exercises.some((one) => one.id === id)) throw new Error(`No exercise ${id} here.`);
  return { exercises: sheet.exercises.map((one) => (one.id === id ? to(one) : one)) };
};

export const finish = (sheet: Sheet, id: string, today: string): Sheet =>
  change(sheet, id, (one) => (one.doneOn ? one : { ...one, doneOn: today }));

/** With all of it right, the exercise is done. When a mark was changed later, that stays as it is. */
export const takeIn = (sheet: Sheet, id: string, { day, score, before }: TakenQuiz): Sheet =>
  isAllRight(score) && !isAllRight(before?.score) ? finish(sheet, id, day) : sheet;
const isAllRight = (score: TakenQuiz['score'] | undefined) =>
  score ? score.right === score.total : false;

/** What the tutor lays out. A step that says the same as before keeps its id, and so their place. */
export const layOut = (sheet: Sheet, id: string, steps: readonly Omit<Step, 'id'>[]): Sheet =>
  change(sheet, id, (one) => {
    const left = [...one.steps];
    let next = Math.max(0, ...one.steps.map((step) => Number(step.id))) + 1;
    return {
      ...one,
      steps: steps.map((step) => {
        const at = left.findIndex((was) => was.do === step.do && was.text === step.text);
        const [was] = at < 0 ? [] : left.splice(at, 1);
        return { ...step, id: was?.id ?? String(next++) };
      }),
    };
  });
