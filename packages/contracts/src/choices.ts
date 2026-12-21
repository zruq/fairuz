import type { AssessmentChoice, AssessmentItem } from './artifacts.ts';

/** A question with choices: one of them is right, or several, which are all to be found then. */
export const isChoiceItem = ({ kind, choices }: Pick<AssessmentItem, 'kind' | 'choices'>) =>
  kind === 'mcq' && choices.length > 0;

/** A, B, C… by its place, as on the card. */
export const choiceLetter = (index: number): string =>
  index < 26 ? String.fromCharCode(65 + index) : String(index + 1);

/** Those that are right. None when nobody said. */
export const rightChoices = (item: Pick<AssessmentItem, 'kind' | 'choices'>): AssessmentChoice[] =>
  isChoiceItem(item) ? item.choices.filter(({ right }) => right) : [];

export const takesSeveral = (item: Pick<AssessmentItem, 'kind' | 'choices'>): boolean =>
  rightChoices(item).length > 1;

/** What was picked. An answer keeps the ids, each on a line of its own. */
export function picksIn(
  { choices }: Pick<AssessmentItem, 'choices'>,
  response: string,
): AssessmentChoice[] {
  const ids = new Set(response.split('\n').map((id) => id.trim()));
  return choices.filter(({ id }) => ids.has(id));
}

export const asResponse = (picks: readonly Pick<AssessmentChoice, 'id'>[]): string =>
  picks.map(({ id }) => id).join('\n');

export interface ChoiceMarks {
  /** All that are right were picked, and nothing else. */
  isCorrect: boolean;
  /** The share that was found. Each wrong pick takes one away, so picking everything earns little. */
  score: number;
  found: number;
  toFind: number;
  wrong: number;
}

/** How picks went. Null when the quiz does not say what is right. */
export function markChoices(
  item: Pick<AssessmentItem, 'kind' | 'choices'>,
  response: string,
): ChoiceMarks | null {
  const toFind = rightChoices(item).length;
  if (toFind === 0) return null;
  const picks = picksIn(item, response);
  const found = picks.filter(({ right }) => right).length;
  const wrong = picks.length - found;
  return {
    isCorrect: found === toFind && wrong === 0,
    score: Math.max(0, found - wrong) / toFind,
    found,
    toFind,
    wrong,
  };
}
