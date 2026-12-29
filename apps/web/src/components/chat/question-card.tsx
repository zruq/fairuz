import { Trans, useLingui } from '@lingui/react/macro';
import {
  addDays,
  type AnswerRef,
  hasAnswer,
  type LearnerQuestion,
  optionsOf,
  readAnswer,
} from '@fairuz/contracts';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import {
  type AnswerDraft,
  answersToDrafts,
  draftsToAnswers,
  EMPTY_DRAFT,
  isAskingDay,
  nextUnanswered,
  pickDay,
  pickOption,
  takesMoreWords,
  toggleWeekday,
  typeAnswer,
} from '../../lib/question-answers.ts';
import { useToday } from '../../lib/day-format.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { RichMarkdown } from '../rich-markdown.tsx';
import { Button } from '../ui/button.tsx';
import { DayPicker } from '../ui/day-picker.tsx';
import { ANSWER_ROWS, AnswerRow, OwnWords } from './questions/answer-rows.tsx';
import { moveFocus } from './questions/focus.ts';
import { StudyTimeField } from './questions/study-time-field.tsx';
import { useAnswerText } from './questions/use-answer-text.ts';

type Answers = AnswerRef['answers'];

interface QuestionCardProps {
  questions: readonly LearnerQuestion[];
  /** What the learner answered here; null when they have not, or replied in their own words. */
  answers: Answers | null;
  /** Answers picked here earlier and not sent yet. */
  unsent: Answers | null;
  /** The questions can be answered: no message followed them, or the answers are being changed. */
  open: boolean;
  disabled: boolean;
  onAnswer: (answers: Answers) => void;
  /** Each change to them before they are sent. */
  onDraft: (answers: Answers) => void;
  /** Reopens the card to change the answers. */
  onChange?: () => void;
  onCancelChange?: () => void;
}

/**
 * The questions a tutor reply ends with, in the flow of the chat. One is open at a time and
 * an answer moves on to the next; the others are a line each, with what was answered.
 */
export function QuestionCard({
  questions,
  answers,
  unsent,
  open,
  disabled,
  onAnswer,
  onDraft,
  onChange,
  onCancelChange,
}: QuestionCardProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  return (
    // Takes the focus once answered, since the button that had it is gone.
    <div ref={ref} tabIndex={-1} className="outline-none">
      {open ? (
        <QuestionForm
          questions={questions}
          initial={answers}
          unsent={unsent}
          disabled={disabled}
          onCancel={onCancelChange}
          onAnswer={(given) => {
            ref.current?.focus({ preventScroll: true });
            onAnswer(given);
          }}
          onDraft={onDraft}
        />
      ) : (
        <AnsweredQuestions
          questions={questions}
          answers={answers}
          disabled={disabled}
          onChange={onChange}
        />
      )}
    </div>
  );
}

function QuestionForm({
  questions,
  initial,
  unsent,
  disabled,
  onAnswer,
  onDraft,
  onCancel,
}: {
  questions: readonly LearnerQuestion[];
  initial: Answers | null;
  unsent: Answers | null;
  disabled: boolean;
  onAnswer: (answers: Answers) => void;
  onDraft: (answers: Answers) => void;
  onCancel?: () => void;
}) {
  const { t } = useLingui();
  const form = useRef<HTMLFormElement | null>(null);
  const [drafts, setDrafts] = useState(() => answersToDrafts(questions, unsent ?? initial));
  const alone = questions.length === 1;
  // Answers that are being changed all show first, to pick which one.
  const [opened, setOpened] = useState<number | null>(() => {
    if (alone) return 0;
    return initial ? null : unsent ? nextUnanswered(unsent, -1) : 0;
  });
  /** Counts the moves the learner made, each of which takes the focus along. */
  const [moves, setMoves] = useState(0);
  const answers = draftsToAnswers(questions, drafts);
  const complete = nextUnanswered(answers, 0) === null;
  const changed = initial === null || JSON.stringify(answers) !== JSON.stringify(initial);

  useEffect(() => {
    if (moves === 0) return;
    const target = form.current?.querySelector<HTMLElement>(
      complete && opened === null
        ? '[type="submit"]'
        : // The day of a calendar, not the buttons above it (React Aria marks its own).
          '[data-open] :is([tabindex="0"]:not(button[data-rac]), textarea)',
    );
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
    // Only a move takes the focus, not each letter that changes the answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves]);

  function open(index: number | null) {
    setOpened(index);
    setMoves((n) => n + 1);
  }

  function update(index: number, draft: AnswerDraft): Answers {
    const next = drafts.map((d, i) => (i === index ? draft : d));
    setDrafts(next);
    const given = draftsToAnswers(questions, next);
    onDraft(given);
    return given;
  }

  /** On to the next question without an answer; with none left, to the button that sends them. */
  function moveOn(index: number, given = answers) {
    if (!alone) open(nextUnanswered(given, index));
    else form.current?.querySelector<HTMLElement>('[type="submit"]')?.focus();
  }

  return (
    <form
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled && changed && hasAnswer(answers)) onAnswer(answers);
      }}
      className="-mx-1 space-y-0.5"
    >
      {questions.map((question, i) => {
        const draft = drafts[i] ?? EMPTY_DRAFT;
        const answer = answers[i] ?? [];
        // With one question and one possible answer, clicking it is enough.
        const sendsOnClick =
          alone && question.kind === 'choice' && !question.multiple && question.dateOption === null;
        if (opened !== i) {
          return (
            <QuestionLine
              key={question.question}
              question={question}
              answer={answer}
              onOpen={disabled ? undefined : () => open(i)}
            />
          );
        }
        const waits = takesMoreWords(question) || draft.typed.trim() !== '';
        const othersLeft = nextUnanswered(answers.with(i, ['']), i) !== null;
        return (
          <OpenQuestion key={question.question} question={question} unfolds={moves > 0}>
            <AnswerFields
              question={question}
              draft={draft}
              disabled={disabled}
              onDraft={(next) => update(i, next)}
              onDone={(next) => {
                const given = update(i, next);
                if (sendsOnClick) onAnswer(given);
                else moveOn(i, given);
              }}
              onEnter={() => {
                if (alone) form.current?.requestSubmit();
                else moveOn(i);
              }}
            />
            {waits && othersLeft ? (
              <div className="mt-2 flex justify-end">
                <Button onClick={() => moveOn(i)} disabled={disabled || answer.length === 0}>
                  {t({ message: 'Next', comment: 'Goes on to the tutor’s next question' })}
                </Button>
              </div>
            ) : null}
          </OpenQuestion>
        );
      })}
      {onCancel || hasAnswer(answers) ? (
        <div className="flex justify-end gap-1 px-3 pt-2">
          {onCancel ? (
            <Button variant="ghost" onClick={onCancel} disabled={disabled}>
              <Trans>Cancel</Trans>
            </Button>
          ) : null}
          {hasAnswer(answers) ? (
            <Button
              type="submit"
              variant={complete ? 'primary' : 'secondary'}
              disabled={disabled || !changed}
            >
              {t({ message: 'Send', context: 'answers to the tutor’s questions' })}
            </Button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

/** The question's place in the reply's margin, like a step the tutor took. */
function QuestionDot({ open = false }: { open?: boolean }) {
  return (
    <span
      aria-hidden
      className={`absolute -start-4.5 flex h-5 w-4 items-center justify-center ${open ? 'top-3' : 'top-1.5'}`}
    >
      <span className={`size-1.25 rotate-32 ${open ? 'bg-nuqta' : 'bg-stone-400'}`} />
    </span>
  );
}

function OpenQuestion({
  question,
  unfolds,
  children,
}: {
  question: LearnerQuestion;
  unfolds: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div data-open role="group" aria-labelledby={id} className="relative">
      <QuestionDot open />
      <div className="rounded-xl bg-stone-100/70 p-3">
        <div id={id} className="text-sm font-semibold text-stone-950">
          <RichMarkdown content={question.question} />
        </div>
        <div className={unfolds ? 'fairuz-unfold' : undefined}>
          <div className="pt-2">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** A question that is not open: what was asked, and what was answered. */
function QuestionLine({
  question,
  answer,
  onOpen,
  blank,
}: {
  question: LearnerQuestion;
  answer: readonly string[];
  onOpen?: () => void;
  /** What to say of a question that was left out. */
  blank?: ReactNode;
}) {
  const id = useId();
  const answerText = useAnswerText();
  const { day, minutes, weekdays, words } = readAnswer(question, answer);
  const options = optionsOf(question);
  const written =
    !day && minutes === null && weekdays.length === 0 && !words.some((w) => options.includes(w));
  return (
    <div
      className={`relative rounded-control px-3 py-1.5 text-sm ${onOpen ? 'hover:bg-tint' : ''}`}
    >
      <QuestionDot />
      <div id={`${id}-q`} className="text-stone-600">
        <RichMarkdown content={question.question} />
      </div>
      {answer.length > 0 ? (
        <p
          id={`${id}-a`}
          dir="auto"
          className={`break-words text-stone-950 ${written ? 'fairuz-answer-text' : 'font-medium'}`}
        >
          {answerText(question, answer)}
        </p>
      ) : blank ? (
        <p className="text-stone-500">{blank}</p>
      ) : null}
      {onOpen ? (
        // Over the text, which can hold formulas and links that do not belong inside a button.
        <button
          type="button"
          aria-expanded={false}
          aria-labelledby={`${id}-q ${id}-a`}
          onClick={onOpen}
          className="absolute inset-0 cursor-pointer rounded-control focus-visible:-outline-offset-2"
        />
      ) : null}
    </div>
  );
}

function AnswerFields({
  question,
  draft,
  disabled,
  onDraft,
  onDone,
  onEnter,
}: {
  question: LearnerQuestion;
  draft: AnswerDraft;
  disabled: boolean;
  onDraft: (draft: AnswerDraft) => void;
  /** This was the whole answer: go on. */
  onDone: (draft: AnswerDraft) => void;
  /** Enter in the field for the learner's own words. */
  onEnter: () => void;
}) {
  const { t } = useLingui();
  const today = useToday();
  const { kind, multiple, dateOption } = question;
  const options = optionsOf(question);
  const mark = takesMoreWords(question) ? 'several' : 'one';
  const picked = options.some((o) => draft.picked.includes(o));
  // The days of a month are the window's, also under an answer in another script.
  const calendar = (
    <div dir={document.documentElement.dir} className="-mx-2 @container">
      <div
        className={`py-1 ${
          // Under its option, in line with the option's text.
          dateOption ? '@min-[18rem]:ms-7' : ''
        }`}
      >
        <DayPicker
          value={draft.day}
          min={addDays(today, 1)}
          label={t`Pick a date`}
          disabled={disabled}
          onPick={(day) => onDone(pickDay(draft, day, question))}
        />
        {dateOption ? (
          <Button
            variant="ghost"
            disabled={disabled}
            className="mt-1"
            onClick={() => onDone({ ...draft, day: null })}
          >
            <Trans>I don’t know the date yet</Trans>
          </Button>
        ) : null}
      </div>
    </div>
  );
  return (
    <>
      {kind === 'date' ? <div className="pb-1">{calendar}</div> : null}
      {kind === 'study_time' ? (
        <StudyTimeField
          minutes={draft.minutes}
          weekdays={draft.weekdays}
          disabled={disabled}
          onMinutes={(minutes) => onDraft({ ...draft, minutes })}
          onToggleDay={(weekday) => onDraft(toggleWeekday(draft, weekday))}
        />
      ) : null}
      <div
        role={multiple || options.length === 0 ? undefined : 'radiogroup'}
        aria-label={multiple || options.length === 0 ? undefined : t`Answers`}
        onKeyDown={(e) => moveFocus(e, ANSWER_ROWS)}
        dir={directionOfText(question.question) ?? directionOfText(options.join(' '))}
        className="-mx-2"
      >
        {options.map((option, i) => {
          const on = draft.picked.includes(option);
          return (
            <div key={option}>
              <AnswerRow
                mark={mark}
                on={on}
                disabled={disabled}
                tabStop={mark === 'several' || on || (!picked && i === 0)}
                onPick={() => {
                  const next = pickOption(draft, option, question);
                  if (multiple || option === dateOption) onDraft(next);
                  else onDone(next);
                }}
              >
                {option}
              </AnswerRow>
              {option === dateOption && on ? (
                <div className="fairuz-unfold">
                  <div className="px-2 pt-1 pb-2">{calendar}</div>
                </div>
              ) : null}
            </div>
          );
        })}
        <OwnWords
          mark={kind === 'study_time' || isAskingDay(question, draft) ? 'more' : mark}
          typed={draft.typed}
          disabled={disabled}
          alone={kind === 'choice' && options.length === 0}
          onType={(typed) => onDraft(typeAnswer(draft, typed, question))}
          onEnter={onEnter}
        />
      </div>
    </>
  );
}

function AnsweredQuestions({
  questions,
  answers,
  disabled,
  onChange,
}: {
  questions: readonly LearnerQuestion[];
  answers: Answers | null;
  disabled: boolean;
  onChange?: () => void;
}) {
  const { t } = useLingui();
  return (
    <div className="-mx-1">
      {questions.map((question, i) => (
        <QuestionLine
          key={question.question}
          question={question}
          answer={answers?.[i] ?? []}
          blank={
            answers ? (
              <Trans comment="A question from the tutor that the learner left blank">
                Not answered
              </Trans>
            ) : null
          }
        />
      ))}
      {onChange ? (
        <button
          type="button"
          onClick={onChange}
          disabled={disabled}
          aria-label={t`Change your answer`}
          className="mx-3 mt-1 cursor-pointer rounded-sm text-xs font-medium text-indigo-700 hover:text-indigo-900 hover:underline disabled:cursor-default disabled:text-off-words"
        >
          <Trans context="answer to the tutor's question">Change</Trans>
        </button>
      ) : null}
    </div>
  );
}
