import {
  isPartUnderWay,
  kindOfStep,
  type PartWork,
  stepIndexOf,
  type WorkPart,
  type WorkStep,
  type WorkStepKind,
} from '@fairuz/contracts';

/** What a part is worked on with: a page of a book, or what a step is done in. */
export type Face =
  | { kind: 'page'; resourceId: string; page: number }
  | { kind: Exclude<WorkStepKind, 'read'>; step: WorkStep };

export const keyOf = (face: Face): string => {
  if (face.kind === 'page') return `page ${face.resourceId} ${face.page}`;
  const { doneIn } = face.step;
  return doneIn && 'itemId' in doneIn ? `item ${doneIn.itemId}` : face.kind;
};

/** What a step is done in, with its first page under it. Empty for a reading without pages. */
function facesOf(step: WorkStep): Face[] {
  // One that is nothing but its text says that, like what is done off the screen.
  const kind = kindOfStep(step) ?? 'away';
  const { pages } = step;
  return [
    ...(kind === 'read' ? [] : [{ kind, step }]),
    ...(pages ? [{ kind: 'page' as const, resourceId: pages.resourceId, page: pages.from }] : []),
  ];
}

const MOST = 3;

/** The sheets of a part in the order it needs them, each one once. */
export function sheetsOf({ steps, pages }: Pick<WorkPart, 'steps' | 'pages'>): Face[] {
  const all = steps.flatMap(facesOf);
  // To read them is to go through them, so there is more of them than the first.
  if (pages && steps.some((step) => kindOfStep(step) === 'read')) {
    const { resourceId, from, to } = pages;
    for (let page = from; page <= Math.min(to, from + MOST); page++) {
      all.push({ kind: 'page', resourceId, page });
    }
  }
  const sheets = new Map<string, Face>();
  for (const face of all) if (!sheets.has(keyOf(face))) sheets.set(keyOf(face), face);
  return [...sheets.values()].slice(0, MOST);
}

/** The sheet a step begins with. */
export function sheetOfStep({ steps }: Pick<WorkPart, 'steps'>, index: number): string | null {
  const step = steps[index];
  const [first] = step ? facesOf(step) : [];
  return first ? keyOf(first) : null;
}

/** The sheet on top: the one they are at, and once it is done, what they made. */
export function frontOf(part: WorkPart, place: PartWork | null): string | null {
  if (!part.isDone || isPartUnderWay(part, place)) {
    return sheetOfStep(part, stepIndexOf(part, place));
  }
  const made = part.steps.findIndex((s) => ['note', 'drawing'].includes(kindOfStep(s) ?? ''));
  return sheetOfStep(part, Math.max(0, made));
}
