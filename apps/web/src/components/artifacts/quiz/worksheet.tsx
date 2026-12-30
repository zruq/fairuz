import type { MessageDescriptor } from '@lingui/core';
import { msg, ph, plural } from '@lingui/core/macro';
import {
  type AssessmentItem,
  choiceLetter,
  CORRECT_SCORE_THRESHOLD,
  type ErrorType,
  markChoices,
  PARTIAL_SCORE_THRESHOLD,
  type RubricCriterionResult,
  takesSeveral,
} from '@fairuz/contracts';
import { type KeyboardEvent, type ReactNode, type Ref, useId } from 'react';
import { useLingui, Trans } from '@lingui/react/macro';
import { LIKELY_CAUSE_LABELS } from '../../../lib/labels.ts';
import { directionOfText } from '../../../lib/text-direction.ts';
import { useFormatters } from '../../../i18n/format.ts';
import { RichMarkdown } from '../../rich-markdown.tsx';
import { LargerButton } from '../../ui/larger-picture.tsx';
import { Button } from '../../ui/button.tsx';
import { BulbIcon } from '../../ui/icons.tsx';
import { type ChoiceMark, ChoiceDisc } from './choice-disc.tsx';
import { CrossGlyph, TickGlyph } from './ink.tsx';
import type { ItemOutcome } from './quiz-logic.ts';
import { QuizText, usePicturesIn } from './quiz-text.tsx';
import { Stone } from '../../ui/stone.tsx';

/** What a question has under it starts where its words start, past the number. */
export const QUESTION_COLUMN = 'ps-13 pe-5';
/** What belongs to it is on its side: a choice can be only a number, or in another language. */
export const directionOfQuestion = ({
  prompt,
  choices,
}: Pick<AssessmentItem, 'prompt' | 'choices'>) =>
  directionOfText(prompt) ?? directionOfText(choices.map(({ text }) => text).join(' '));
/** Where a question stands, read out after its number ("Question 3: Correct"). */
export const OUTCOME_LABELS = {
  correct: msg({ message: 'Correct', context: 'quiz outcome' }),
  partial: msg({ message: 'Partially correct', context: 'quiz outcome' }),
  incorrect: msg({ message: 'Incorrect', context: 'quiz outcome' }),
  unanswered: msg({ message: 'No answer', context: 'quiz outcome' }),
  grading: msg({ message: 'Being graded', context: 'quiz outcome' }),
  grading_failed: msg({ message: 'Grading failed', context: 'quiz outcome' }),
  unmarked: msg({
    message: 'Not graded',
    context: 'quiz outcome',
    comment: 'The answer was never graded (not a failure)',
  }),
} satisfies Record<ItemOutcome, MessageDescriptor>;

/** A note about a marked answer: right (green), partly right (neutral) or wrong (red). */
type NoteTone = 'right' | 'partial' | 'wrong';
const NOTE = 'mt-4 rounded-lg px-3.5 py-3 text-sm leading-relaxed';
const NOTE_TONE: Record<NoteTone, { box: string; label: string }> = {
  right: { box: 'bg-correct-tint text-stone-900', label: 'text-correct-words' },
  partial: { box: 'bg-stone-100 text-stone-900', label: 'text-stone-700' },
  wrong: { box: 'bg-danger-tint text-stone-900', label: 'text-danger-words' },
};
/** A marked choice's row: green for the right answer, red for a wrong pick. */
const ROW_MARK: Record<ChoiceMark, string> = {
  right: 'bg-correct-tint',
  wrong: 'bg-danger-tint',
};
const NOTE_LABEL = 'mb-0.5 flex items-center gap-1.5 text-xs font-medium';

export interface QuestionShellProps {
  item: Pick<AssessmentItem, 'id' | 'prompt' | 'choices'>;
  number: number;
  /** Marks a question left blank once the learner is about to submit. */
  missing?: boolean;
  ariaLabel?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLLIElement>) => void;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  /** How high the card stays while what is on it is somewhere else, so that the others don't move. */
  heldHeight?: number;
  ref?: Ref<HTMLLIElement>;
  children: ReactNode;
}

/** The number of a question and its words, on its card and beside what is drawn for it. */
export function QuestionWords({
  item,
  number,
  missing = false,
  onJumpToPage,
  className = '',
}: Pick<QuestionShellProps, 'item' | 'number' | 'missing' | 'onJumpToPage'> & {
  className?: string;
}) {
  return (
    <div
      dir={directionOfQuestion(item)}
      className={`fairuz-beside flex gap-2 ps-4 pe-5 ${className}`}
    >
      <span
        className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums ${
          missing ? 'text-amber-800 outline-2 outline-amber-500 outline-dashed' : 'text-stone-500'
        }`}
      >
        {number}
      </span>
      <QuizText
        content={item.prompt}
        onJumpToPage={onJumpToPage}
        className="fairuz-prose-question min-w-0 flex-1"
      />
    </div>
  );
}

/** One question on a card of its own: its number and words, then all that belongs to it. */
export function QuestionShell({
  item,
  number,
  missing = false,
  ariaLabel,
  onKeyDown,
  onJumpToPage,
  heldHeight,
  ref,
  children,
}: QuestionShellProps) {
  const { t } = useLingui();
  return (
    <li
      ref={ref}
      style={{ minHeight: heldHeight }}
      data-question={item.id}
      onKeyDown={onKeyDown}
      aria-label={ariaLabel ?? t`Question ${number}`}
      className="item-card pt-5 pb-3"
    >
      <QuestionWords item={item} number={number} missing={missing} onJumpToPage={onJumpToPage} />
      {children}
    </li>
  );
}

/**
 * The list container for multiple-choice options: radios or check boxes while answering, a list when
 * submitted. Where several are right it says so, and never how many.
 */
export function ChoiceList({
  item,
  isSeveral = false,
  arePictures = false,
  ariaLabel,
  children,
}: {
  item: Pick<AssessmentItem, 'prompt' | 'choices'>;
  isSeveral?: boolean;
  /** To look at next to each other, where there is room for two. */
  arePictures?: boolean;
  /** What is answered with them. Absent when they are only read. */
  ariaLabel?: string;
  children: ReactNode;
}) {
  const noteId = useId();
  const className = `${isSeveral ? 'mt-1.5' : 'mt-3'} px-3 ${arePictures ? 'grid gap-1 @xl:grid-cols-2' : 'space-y-0.5'}`;
  const dir = directionOfQuestion(item);
  return (
    <div className="@container">
      {isSeveral ? (
        <p
          id={noteId}
          dir={dir}
          className={`mt-2 text-[0.8125rem] text-stone-600 ${QUESTION_COLUMN}`}
        >
          <bdi>
            <Trans comment="Under a quiz question of which several choices can be right">
              Choose all that apply.
            </Trans>
          </bdi>
        </p>
      ) : null}
      {ariaLabel ? (
        <div
          role={isSeveral ? 'group' : 'radiogroup'}
          aria-label={ariaLabel}
          aria-describedby={isSeveral ? noteId : undefined}
          dir={dir}
          className={className}
        >
          {children}
        </div>
      ) : (
        <ul dir={dir} className={className}>
          {children}
        </ul>
      )}
    </div>
  );
}

export interface ChoiceRowProps {
  letter: string;
  text: string;
  /** “I don’t know yet”, which is an answer but not one of the choices. */
  isAside?: boolean;
  selected: boolean;
  /** One of several that can be picked. */
  isSeveral?: boolean;
  /** Once marked (practice-checked or submitted), the right answer and wrong pick are tinted. */
  marked: boolean;
  /** Whether this choice is the right answer (only meaningful when `marked`). */
  isRight?: boolean;
  /** Right, and left out by somebody who picked others. */
  isMissed?: boolean;
  /** Optional reason shown under the choice (caller decides when to pass it). */
  why?: string | null;
  /** Makes it a radio or a check box, while answering/practising. When omitted, renders a static `<li>`. */
  control?: {
    ref?: Ref<HTMLDivElement>;
    disabled: boolean;
    tabIndex: number;
    onClick: () => void;
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  };
}

/** One choice row on the worksheet, shared between answering, practice checks, and results. */
export function ChoiceRow({
  letter,
  text,
  isAside = false,
  selected,
  isSeveral = false,
  marked,
  isRight = false,
  isMissed = false,
  why,
  control,
}: ChoiceRowProps) {
  const interactive = Boolean(control) && !control!.disabled && !marked;
  const mark: ChoiceMark | undefined = !marked
    ? undefined
    : isRight
      ? 'right'
      : selected
        ? 'wrong'
        : undefined;
  const rowTone = mark
    ? ROW_MARK[mark]
    : selected
      ? 'bg-chosen-wide'
      : interactive
        ? 'hover:bg-tint'
        : '';
  // In a choice that can be pressed, those of the reason are no buttons either.
  const pictures = usePicturesIn(control && why ? `${text}\n\n${why}` : text);
  const row = `rounded-control text-[0.875rem] leading-normal text-stone-900 ${rowTone} ${isAside ? 'col-span-full' : ''}`;
  const className = `group/choice flex min-w-0 flex-1 items-start gap-3 rounded-control px-2 py-2 ${
    interactive ? 'cursor-pointer' : 'cursor-default'
  }`;
  // Beside the choice and not in it: a radio hides from a screen reader that there is a button in it.
  const larger = pictures.map((picture, i) => (
    <LargerButton key={i} picture={picture} className="mt-1 me-1" />
  ));

  const body = (
    <>
      <ChoiceDisc
        letter={letter}
        picked={selected}
        isBox={isSeveral}
        mark={mark}
        interactive={interactive}
      />
      <div className="min-w-0 flex-1">
        <div
          className={`fairuz-beside [--drawing-height:14rem] ${isAside && !selected ? 'text-stone-600' : ''}`}
        >
          <QuizText content={text} picturesStay className="fairuz-prose-inherit" />
        </div>
        {mark === 'right' ? (
          <span className="sr-only">
            {' '}
            {selected ? <Trans>(your answer, correct)</Trans> : <Trans>(correct answer)</Trans>}
          </span>
        ) : mark === 'wrong' ? (
          <span className="sr-only">
            {' '}
            <Trans>(your answer, incorrect)</Trans>
          </span>
        ) : null}
        {why ? (
          <div
            className={`mt-1 text-[0.8125rem] leading-relaxed ${
              isRight ? 'text-correct-words' : 'text-danger-words'
            }`}
          >
            <QuizText
              content={why}
              picturesStay={Boolean(control)}
              className="fairuz-prose-inherit"
            />
          </div>
        ) : null}
      </div>
      {isMissed ? (
        <span className="shrink-0 text-xs leading-5.25 font-medium text-correct-words">
          <Trans context="quiz choice" comment="At a right choice that the learner did not pick">
            Missed
          </Trans>
        </span>
      ) : mark ? (
        <OutcomeGlyph isRight={mark === 'right'} />
      ) : null}
    </>
  );

  if (control) {
    const choice = (
      <div
        ref={control.ref}
        role={isSeveral ? 'checkbox' : 'radio'}
        aria-checked={selected}
        aria-disabled={control.disabled || undefined}
        tabIndex={control.tabIndex}
        onClick={control.onClick}
        onKeyDown={control.onKeyDown}
        className={className}
      >
        {body}
      </div>
    );
    return (
      <div className={`flex items-start ${row}`}>
        {choice}
        {larger}
      </div>
    );
  }
  return (
    <li className={`flex items-start ${row}`}>
      <div className={className}>{body}</div>
      {larger}
    </li>
  );
}

/** Says right and wrong without the color of the row. */
function OutcomeGlyph({ isRight }: { isRight: boolean }) {
  return (
    <span
      className={`mt-1 flex size-4 shrink-0 items-center justify-center ${
        isRight ? 'text-correct-words' : 'text-danger-words'
      }`}
    >
      {isRight ? <TickGlyph className="h-3 w-3.5" /> : <CrossGlyph className="size-3" />}
    </span>
  );
}

/**
 * How a question went, in words. The rows of a choice question show it when something was picked, so
 * then it is only read out. Where several were right, it says how many of them were found.
 */
export function AnswerVerdict({
  outcome,
  item,
  response,
}: {
  /**
   * `unknown`: “I don’t know yet” in a diagnostic quiz, which is an answer and not a miss.
   * `unmarked`: the quiz does not say which choice is right.
   */
  outcome: 'correct' | 'partial' | 'incorrect' | 'unanswered' | 'unknown' | 'unmarked';
  item: AssessmentItem;
  response: string;
}) {
  const { t } = useLingui();
  if (outcome === 'unknown') {
    return (
      <p className="mb-1 text-stone-600">
        <bdi>
          <Trans>You didn’t know this yet.</Trans>
        </bdi>
      </p>
    );
  }
  if (outcome === 'unanswered') {
    return (
      <p className="mb-1 text-stone-600">
        <bdi>
          <Trans>No answer.</Trans>
        </bdi>
      </p>
    );
  }
  if (outcome === 'unmarked') {
    return <p className="mb-1 text-stone-600">{t(OUTCOME_LABELS.unmarked)}</p>;
  }
  const marks = takesSeveral(item) ? markChoices(item, response) : null;
  if (outcome !== 'correct' && marks) {
    return (
      <p className="mb-1 text-stone-600">
        <bdi>
          {outcome === 'partial' ? <Trans>Partially correct.</Trans> : <Trans>Incorrect.</Trans>}{' '}
          <Trans comment="A quiz question with several right choices, of which the learner picked some">
            You found {ph({ found: marks.found })} of the {ph({ toFind: marks.toFind })} right
            answers.
          </Trans>{' '}
          {marks.wrong > 0
            ? t({
                message: plural(
                  { wrong: marks.wrong },
                  { one: 'You picked # wrong one.', other: 'You picked # wrong ones.' },
                ),
                comment:
                  'After “You found 2 of the 3 right answers.”: wrong choices they picked too',
              })
            : null}
        </bdi>
      </p>
    );
  }
  const right = item.choices.findIndex((choice) => choice.right);
  const rightLetter = choiceLetter(right);
  return (
    <p className="sr-only">
      {outcome === 'correct' ? (
        <Trans context="quiz outcome">Correct</Trans>
      ) : right === -1 ? (
        <Trans>Incorrect.</Trans>
      ) : (
        <Trans comment="The learner picked a wrong choice; the letter is the right one, e.g. B">
          Incorrect. The answer is {rightLetter}.
        </Trans>
      )}
    </p>
  );
}

/** What is said about a question once it was answered. */
export function AfterAnswer({
  item,
  ref,
  role,
  children,
}: {
  item: AssessmentItem;
  /** Takes the focus from the button that led to it. */
  ref?: Ref<HTMLDivElement>;
  role?: 'status';
  children: ReactNode;
}) {
  return (
    <div
      dir={directionOfQuestion(item)}
      className={`mt-3 text-[0.875rem] leading-relaxed text-stone-900 ${QUESTION_COLUMN}`}
    >
      <div ref={ref} tabIndex={ref ? -1 : undefined} role={role} className="rounded-sm">
        {children}
      </div>
    </div>
  );
}

/** A tinted note box under an answer: right (emerald), partly right (stone) or wrong (red). */
function TutorNote({
  tone = 'partial',
  label,
  role,
  children,
}: {
  tone?: NoteTone;
  label?: ReactNode;
  role?: 'status' | 'alert';
  children?: ReactNode;
}) {
  return (
    <div role={role} className={`${NOTE} ${NOTE_TONE[tone].box}`}>
      {label ? <p className={`${NOTE_LABEL} ${NOTE_TONE[tone].label}`}>{label}</p> : null}
      {children}
    </div>
  );
}

/**
 * The hints asked for so far, at the foot of the card: nothing that was there moves, so the button
 * stays under the pointer for the next one. Each has its bulb where a choice has its letter.
 */
export function HintList({
  item,
  hints,
  onJumpToPage,
}: {
  item: AssessmentItem;
  hints: readonly string[];
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
}) {
  const { t } = useLingui();
  return (
    <div aria-live="polite">
      {hints.length > 0 ? (
        <ul
          dir={directionOfQuestion(item)}
          aria-label={t`Hints`}
          className="fairuz-beside mt-2.5 mb-1.5 space-y-2 ps-5 pe-5"
        >
          {hints.map((hint, index) => (
            <li key={index} className="flex gap-3 text-[0.875rem] leading-normal text-stone-800">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center text-amber-700">
                <BulbIcon size={15} />
              </span>
              <QuizText
                content={hint}
                onJumpToPage={onJumpToPage}
                className="fairuz-prose-inherit min-w-0 flex-1"
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A read-only written answer (and optional sketch), used after sending to the tutor and on results. */
export function WrittenAnswer({
  text,
  sketchUrl,
  showEmpty = true,
}: {
  text: string;
  sketchUrl?: string | null;
  /** Show "No written answer." when neither text nor sketch is present. */
  showEmpty?: boolean;
}) {
  const { t } = useLingui();
  const hasText = Boolean(text.trim());
  if (!hasText && !sketchUrl) {
    return showEmpty ? (
      <p className="text-xs text-stone-500">
        <Trans>No written answer.</Trans>
      </p>
    ) : null;
  }
  return (
    <div className="space-y-2">
      {hasText ? (
        <div className="fairuz-answer-text rounded-control px-3.5 py-2.5 ring-1 ring-stone-200">
          <span className="sr-only">
            <Trans comment="Screen-reader label before the learner's written answer">
              Your answer:
            </Trans>{' '}
          </span>
          <RichMarkdown content={text} className="fairuz-prose-inherit" />
        </div>
      ) : null}
      {sketchUrl ? (
        <img
          src={sketchUrl}
          alt={t`Your sketch`}
          className="max-h-48 rounded-lg border border-stone-200 bg-white object-contain"
        />
      ) : null}
    </div>
  );
}

export interface TutorGradeNoteProps {
  status: 'pending' | 'done' | 'failed';
  outcome?: 'correct' | 'partial' | 'incorrect' | null;
  score: number | null;
  criteria: RubricCriterionResult[];
  feedback: string;
  error: string | null;
  errorType?: ErrorType | null;
  rubric?: string;
  expectedAnswer?: string;
  onRetry?: () => void;
  retryLabel?: string;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
}

/** The tutor's grade of a written answer, shared between practice checks and submitted results. */
export function TutorGradeNote({
  status,
  outcome,
  score,
  criteria,
  feedback,
  error,
  errorType,
  rubric,
  expectedAnswer,
  onRetry,
  retryLabel,
  onJumpToPage,
}: TutorGradeNoteProps) {
  const { t } = useLingui();
  const format = useFormatters();
  if (status === 'pending') {
    return (
      <div className={`${NOTE} ${NOTE_TONE.partial.box}`} role="status">
        <span className="flex items-center gap-2 text-stone-700">
          <Stone />
          <Trans>Grading this answer…</Trans>
        </span>
      </div>
    );
  }
  if (status === 'failed') {
    return (
      <div
        className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-danger-words"
        role="alert"
      >
        <span className="min-w-0 flex-1">
          {error ? (
            <Trans comment="The reason is one or more whole sentences; technical details in it may be in English">
              This answer couldn’t be graded: {ph({ reason: error })}
            </Trans>
          ) : (
            <Trans>This answer couldn’t be graded.</Trans>
          )}
        </span>
        {onRetry ? (
          <Button variant="secondary" onClick={onRetry}>
            {retryLabel ?? t`Grade again`}
          </Button>
        ) : null}
      </div>
    );
  }

  const effectiveOutcome =
    outcome ??
    (score === null
      ? null
      : score >= CORRECT_SCORE_THRESHOLD
        ? 'correct'
        : score >= PARTIAL_SCORE_THRESHOLD
          ? 'partial'
          : 'incorrect');
  const tone: NoteTone =
    effectiveOutcome === 'correct' ? 'right' : effectiveOutcome === 'partial' ? 'partial' : 'wrong';
  const percent = score === null ? null : Math.round(score * 100);
  const hasModelAnswer = Boolean(expectedAnswer?.trim());
  const hasRubric = Boolean(rubric?.trim());

  return (
    <TutorNote
      tone={tone}
      role="status"
      label={
        <>
          {effectiveOutcome === 'correct' ? (
            <TickGlyph className="h-3 w-3.5" />
          ) : effectiveOutcome === 'partial' ? (
            <span aria-hidden className="h-0.5 w-2.5 rounded-full bg-current" />
          ) : (
            <CrossGlyph className="size-3" />
          )}
          {effectiveOutcome === 'correct' ? (
            <Trans context="quiz outcome">Correct</Trans>
          ) : effectiveOutcome === 'partial' ? (
            <Trans context="quiz outcome">Partially correct</Trans>
          ) : (
            <Trans context="quiz outcome">Incorrect</Trans>
          )}
          {percent !== null ? (
            <span className="font-normal tabular-nums">
              <Trans comment="The tutor's score for a written answer, in brackets">
                ({ph({ percent: format.number(percent / 100, { style: 'percent' }) })})
              </Trans>
            </span>
          ) : null}
        </>
      }
    >
      {feedback ? (
        <RichMarkdown
          content={feedback}
          onJumpToPage={onJumpToPage}
          className="fairuz-prose-inherit"
        />
      ) : null}
      {criteria.length > 0 ? (
        <ul className="mt-2 space-y-1 text-[0.8125rem]">
          {criteria.map((c, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="mt-1 flex w-3.5 shrink-0 justify-center" aria-hidden>
                {c.verdict === 'met' ? (
                  <TickGlyph className="h-2.5 w-3" />
                ) : c.verdict === 'partial' ? (
                  <span className="mt-1 h-0.5 w-2.5 rounded-full bg-current" />
                ) : (
                  <CrossGlyph className="size-2.5" />
                )}
              </span>
              <span className="sr-only">
                {c.verdict === 'met' ? (
                  <Trans context="rubric criterion">Met:</Trans>
                ) : c.verdict === 'partial' ? (
                  <Trans context="rubric criterion">Partly met:</Trans>
                ) : (
                  <Trans context="rubric criterion">Missed:</Trans>
                )}{' '}
              </span>
              <span className="min-w-0" dir="auto">
                <RichMarkdown content={c.criterion} className="fairuz-prose-inherit" />
                {c.note ? (
                  <span className="opacity-80">
                    <RichMarkdown content={c.note} className="fairuz-prose-inherit" />
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {errorType ? (
        <p className="mt-2 text-2xs opacity-80">{t(LIKELY_CAUSE_LABELS[errorType])}</p>
      ) : null}
      {hasModelAnswer ? (
        <details className="mt-2 text-[0.8125rem]">
          <summary className="cursor-pointer font-medium select-none">
            <Trans>Model answer</Trans>
          </summary>
          <div className="mt-1">
            <QuizText
              content={expectedAnswer!}
              onJumpToPage={onJumpToPage}
              className="fairuz-prose-inherit"
            />
          </div>
        </details>
      ) : null}
      {hasRubric ? (
        <details className="mt-2 text-[0.8125rem]">
          <summary className="cursor-pointer font-medium select-none">
            <Trans>Grading rubric</Trans>
          </summary>
          <div className="mt-1">
            <QuizText
              content={rubric!}
              onJumpToPage={onJumpToPage}
              className="fairuz-prose-inherit"
            />
          </div>
        </details>
      ) : null}
    </TutorNote>
  );
}

/** The last row of every question: how it stands at the start, what helps with it at the end. */
export function QuestionActions({ left, children }: { left?: ReactNode; children: ReactNode }) {
  return (
    <div
      className={`mt-2 flex min-h-7 flex-wrap items-center gap-x-5 gap-y-1 text-sm ${QUESTION_COLUMN} not-has-[button]:hidden`}
    >
      {left}
      {/* The words of the last button end where the card's text does. */}
      <span className="ms-auto -me-3 flex max-w-[calc(100%+0.75rem)] flex-wrap items-center justify-end gap-1">
        {children}
      </span>
    </div>
  );
}
