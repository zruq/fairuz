import type { ItemData } from 'fairuz';
import { TUTOR_GROUP } from './placement';

/** What this reads of an element, so that Excalidraw does not have to be loaded for it. */
interface Element {
  id: string;
  type?: string;
  isDeleted?: boolean;
  text?: string;
  originalText?: string;
  groupIds?: readonly string[];
  /** What it is tied to: an arrow to shapes, a label to its shape, anything to its frame. */
  boundElements?: readonly { id: string }[] | null;
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  containerId?: string | null;
  frameId?: string | null;
  link?: string | null;
  customData?: Record<string, unknown>;
}

const elementsOf = (data: ItemData | null) =>
  (Array.isArray(data?.elements) ? (data.elements as Element[]) : []).filter((el) => !el.isDeleted);
const filesOf = (data: ItemData | null) => (data?.files ?? {}) as Record<string, unknown>;
const drawingsIn = (elements: readonly Element[]) =>
  new Set(elements.flatMap((el) => el.groupIds ?? []).filter((id) => id.startsWith(TUTOR_GROUP)));
const byId = (elements: readonly Element[]) => new Map(elements.map((el) => [el.id, el]));

/** What somebody wrote in an element: words, and a link on it. Not how it looks or where it is. */
const writtenIn = ({
  text,
  originalText,
  link,
}: Pick<Element, 'text' | 'originalText' | 'link'>) => ({
  words: originalText ?? text ?? null,
  link: link ?? null,
});
type Written = ReturnType<typeof writtenIn>;
const isSame = (a: Written, b: Written) => a.words === b.words && a.link === b.link;
export const saysTheSame = (a: Element, b: Element) => isSame(writtenIn(a), writtenIn(b));

/**
 * Says on an element that the tutor drew it, and what it wrote in it. A copy has another id, and what
 * the learner writes is something else, so whatever this does not fit is theirs.
 */
export const markAsTutors = <T extends Element>(el: T): T => ({
  ...el,
  customData: { ...el.customData, drawnByTutor: { id: el.id, ...writtenIn(el) } },
});

function isTutors(el: Element): boolean {
  const mark = el.customData?.drawnByTutor as ({ id: string } & Written) | undefined;
  return mark?.id === el.id && isSame(mark, writtenIn(el));
}

/**
 * Takes what is going of the tutor's `drawings` off a board. What the learner wrote or put in them is
 * their work and stays, on its own from then on: in no drawing, or the tutor would replace it with
 * that.
 *
 * Only words that also come with `coming` go, as they are still there then. `saidBy` has what says
 * them now, which is the learner's as well.
 */
export function takeOut<T extends Element>(
  elements: readonly T[],
  isGoing: (el: T) => boolean,
  drawings: ReadonlySet<string>,
  coming: readonly Element[],
): { stays: T[]; saidBy: Set<string> } {
  const saidBy = new Set<string>();
  const stays: T[] = [];
  for (const el of elements) {
    if (isGoing(el)) {
      if (isTutors(el)) continue;
      const { words } = writtenIn(el);
      const same = coming.find(
        // What is the tutor's own there goes again with its drawing.
        (other) => words && saysTheSame(other, el) && !isTutors(other) && !saidBy.has(other.id),
      );
      if (same) {
        saidBy.add(same.id);
        continue;
      }
    }
    stays.push({ ...el, groupIds: (el.groupIds ?? []).filter((id) => !drawings.has(id)) });
  }
  return { stays, saidBy };
}

/** Unties what is on a board from what is not there any more. */
export function untie<T extends Element>(elements: readonly T[]): T[] {
  const ids = new Set(elements.map(({ id }) => id));
  const isGone = (id: string | null | undefined) => id != null && !ids.has(id);
  return elements.map((el) => ({
    ...el,
    ...(el.boundElements && { boundElements: el.boundElements.filter(({ id }) => ids.has(id)) }),
    ...(isGone(el.startBinding?.elementId) && { startBinding: null }),
    ...(isGone(el.endBinding?.elementId) && { endBinding: null }),
    ...(isGone(el.containerId) && { containerId: null }),
    ...(isGone(el.frameId) && { frameId: null }),
  }));
}

/**
 * Takes a drawing of the tutor's out of a board or puts it back, and leaves alone what the learner
 * drew since. The tool only adds elements, and takes out those of an older drawing that it replaces,
 * so what differs between `from` and `to` is whole elements.
 *
 * What the learner only moved or coloured in the tutor's drawing goes with it. What they wrote in it,
 * a link included, is their work and stays, see `takeOut`.
 */
export function carryOver(data: ItemData, from: ItemData | null, to: ItemData | null): ItemData {
  const [now, was, is] = [elementsOf(data), elementsOf(from), elementsOf(to)];
  const [old, wanted, here] = [byId(was), byId(is), byId(now)];
  const isGoing = (el: Element) => old.has(el.id) && !wanted.has(el.id);
  // Also one of which only something of the learner's was left.
  const kept = drawingsIn(is);
  const drawings = [...drawingsIn(was)].filter((id) => !kept.has(id));
  const comes = is.filter((el) => !old.has(el.id) && !here.has(el.id));
  const { stays, saidBy } = takeOut(now, isGoing, new Set(drawings), comes);
  // Words of the learner's that both versions have, each in a drawing of its own. Where they took
  // them out since, they don't come back with the other one: then only that would have them.
  const wasTakenOut = (el: Element) =>
    !isTutors(el) &&
    !saidBy.has(el.id) &&
    was.some((other) => isGoing(other) && saysTheSame(other, el));
  return {
    ...data,
    elements: untie([...stays, ...comes.filter((el) => !wasTakenOut(el))]),
    files: { ...filesOf(to), ...filesOf(data) },
  };
}
