/** A marked choice: the right answer, or the learner's wrong pick. */
export type ChoiceMark = 'right' | 'wrong';

function discTone(picked: boolean, mark: ChoiceMark | undefined): string {
  if (mark === 'right') {
    return picked ? 'border-correct bg-correct text-stone-50' : 'border-correct text-correct-words';
  }
  if (mark === 'wrong') return 'border-danger-words bg-danger-words text-stone-50';
  return picked ? 'border-chosen-edge bg-chosen text-chosen-words' : 'border-edge text-stone-600';
}

/**
 * A choice's letter in a circle, which is also its radio, or in a square where several can be picked:
 * filled once picked, and green or red once marked (a practice check or submitted result).
 */
export function ChoiceDisc({
  letter,
  picked,
  isBox = false,
  mark,
  interactive = false,
}: {
  letter: string;
  picked: boolean;
  /** One of several that can be picked. */
  isBox?: boolean;
  mark?: ChoiceMark;
  /** Darkens the outline while the row is hovered (rows use `group/choice`). */
  interactive?: boolean;
}) {
  return (
    <span
      className={`relative grid size-5 shrink-0 place-items-center border-[1.5px] text-2xs font-semibold ${
        isBox ? 'rounded-[0.3125rem]' : 'rounded-full'
      } ${discTone(picked, mark)} ${interactive && !picked ? 'group-hover/choice:border-stone-700' : ''}`}
    >
      {/* Trimmed to the capital's height, so that the letter itself is in the middle. */}
      <span aria-hidden className="block [text-box:trim-both_cap_alphabetic]">
        {letter}
      </span>
    </span>
  );
}
