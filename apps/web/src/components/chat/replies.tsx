import { Trans, useLingui } from '@lingui/react/macro';
import { addDays, type LearnerQuestion, optionsOf, type ProjectStart } from '@fairuz/contracts';
import { type ReactNode, useRef, useState } from 'react';
import { type AnswerDraft, isAskingDay, pickDay, pickOption } from '../../lib/question-answers.ts';
import { saying } from '../../lib/saying.ts';
import { useToday } from '../../lib/day-format.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { DayPicker } from '../ui/day-picker.tsx';
import { TutorSign } from './tutor-sign.tsx';
import './replies.css';

/** Something the learner can say: once picked, it goes to their side as their message. */
function Reply({
  main = false,
  ticked,
  leadsTo,
  disabled,
  takesFocus = false,
  onPick,
  children,
}: {
  /** What the tutor recommends. */
  main?: boolean;
  /** Set when several can be picked. */
  ticked?: boolean;
  leadsTo?: string;
  disabled: boolean;
  /** As it appears. */
  takesFocus?: boolean;
  onPick: (bubble: HTMLElement) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role={ticked === undefined ? undefined : 'checkbox'}
      aria-checked={ticked}
      data-main={main || undefined}
      disabled={disabled}
      autoFocus={takesFocus}
      onClick={(e) => onPick(e.currentTarget)}
      className="chat-bubble chat-reply"
    >
      {leadsTo ? (
        <span className="min-w-0">
          <strong dir="auto">{children}</strong>
          <small dir="auto">{leadsTo}</small>
        </span>
      ) : (
        <span dir="auto" className="min-w-0">
          {children}
        </span>
      )}
      {ticked === undefined ? null : (
        <span
          aria-hidden
          data-checked={ticked || undefined}
          className="chat-tick fairuz-checkbox"
        />
      )}
    </button>
  );
}

/** The answers offered to a question that is asked alone. Words of one's own go in the message box. */
export function QuestionReplies({
  question,
  draft,
  disabled,
  onDraft,
  onAnswer,
}: {
  question: LearnerQuestion;
  draft: AnswerDraft;
  disabled: boolean;
  onDraft: (draft: AnswerDraft) => void;
  /** This was the whole answer. `bubble` is what was picked. */
  onAnswer: (draft: AnswerDraft, bubble: HTMLElement | null) => void;
}) {
  const { t } = useLingui();
  const { kind, multiple, dateOption } = question;
  const options = optionsOf(question);
  const today = useToday();
  /** The keyboard follows what is clicked here, and stays where it is when this only appears. */
  const [isFollowed, setIsFollowed] = useState(false);
  if (options.length === 0 && kind !== 'date') return null;
  const days = (bubble: () => HTMLElement | null, takesFocus: boolean) => (
    <DayPicker
      value={draft.day}
      min={addDays(today, 1)}
      label={t`Pick a date`}
      disabled={disabled}
      takesFocus={takesFocus}
      onPick={(day) => onAnswer(pickDay(draft, day, question), bubble())}
    />
  );
  if (dateOption && isAskingDay(question, draft)) {
    return (
      <DayQuestion
        said={dateOption}
        disabled={disabled}
        onBack={() => {
          onDraft({ ...draft, picked: [], day: null });
        }}
        onNoDay={(bubble) => onAnswer({ ...draft, day: null }, bubble)}
      >
        {(bubble) => days(bubble, isFollowed)}
      </DayQuestion>
    );
  }
  return (
    <div
      role="group"
      aria-label={t`Answers`}
      // Under the question, on its side. The days of a month are the window's.
      dir={
        kind === 'date'
          ? undefined
          : (directionOfText(question.question) ?? directionOfText(options.join(' ')))
      }
      className="chat-replies"
    >
      {kind === 'date' ? days(() => null, false) : null}
      {options.map((option) => {
        const isPicked = draft.picked.includes(option);
        return (
          <Reply
            key={option}
            ticked={multiple ? isPicked : undefined}
            disabled={disabled}
            takesFocus={isFollowed && option === dateOption}
            onPick={(bubble) => {
              const next = pickOption(draft, option, question);
              if (option === dateOption) {
                setIsFollowed(true);
                saying(bubble, () => onDraft(next));
              } else if (multiple) onDraft(next);
              else onAnswer(next, bubble);
            }}
          >
            {option}
          </Reply>
        );
      })}
    </div>
  );
}

/**
 * An answer with a day is said like any other, and the day is asked for at once. Nothing has
 * been sent yet: the answer goes out with its day, and a click on it takes it back.
 */
function DayQuestion({
  said,
  disabled,
  onBack,
  onNoDay,
  children,
}: {
  said: string;
  disabled: boolean;
  onBack: () => void;
  onNoDay: (bubble: HTMLElement | null) => void;
  children: (bubble: () => HTMLElement | null) => ReactNode;
}) {
  const { t } = useLingui();
  const bubble = useRef<HTMLButtonElement>(null);
  return (
    <div className="day-question">
      <button
        ref={bubble}
        type="button"
        dir="auto"
        disabled={disabled}
        title={t`Change this answer`}
        onClick={onBack}
        className="chat-bubble chat-said"
      >
        {said}
      </button>
      <div className="day-asked">
        <TutorSign />
        <p>
          <Trans comment="After the learner said that they have an exam, or something else on a day">
            When is it?
          </Trans>
        </p>
      </div>
      {children(() => bubble.current)}
      <div className="chat-replies">
        <Reply disabled={disabled} onPick={() => onNoDay(bubble.current)}>
          <Trans comment="Answer to “When is it?”">I don’t know yet</Trans>
        </Reply>
      </div>
    </div>
  );
}

/** What the learner can do next in a new project, the one the tutor recommends first. */
export function StartReplies({
  starts,
  disabled,
  onStart,
}: {
  starts: readonly ProjectStart[];
  disabled: boolean;
  onStart: (start: ProjectStart) => void;
}) {
  const { t } = useLingui();
  return (
    <div role="group" aria-label={t`What you can do next`} className="chat-replies">
      <p className="start-question">
        <Trans>Where do you want to start?</Trans>
      </p>
      {starts.map((start, i) => (
        <Reply
          key={start.message}
          main={i === 0}
          leadsTo={start.leadsTo}
          disabled={disabled}
          onPick={() => onStart(start)}
        >
          {start.message}
        </Reply>
      ))}
    </div>
  );
}
