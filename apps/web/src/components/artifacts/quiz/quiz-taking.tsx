import type { MessageDescriptor } from '@lingui/core';
import { msg, ph, plural } from '@lingui/core/macro';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import {
  answerTo,
  type AssessmentItem,
  type AssessmentPayload,
  type AssessmentRun,
  EMPTY_ANSWER,
  isAnswered,
  isChoiceItem,
  isWithHelp,
  type RunAnswer,
  type RunSketches,
  withSketchPicture,
} from '@fairuz/contracts';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { useAutosave } from '../../../state/autosave.ts';
import type { PictureFile } from '../../../lib/pictures.ts';
import type { ImageAttachResult } from '../../composer/image-utils.ts';
import { useLayoutPreferences } from '../../../state/layout-preferences.ts';
import { Button } from '../../ui/button.tsx';
import { formatClock } from './quiz-logic.ts';
import { QuizQuestion } from './quiz-question.tsx';
import { focusOnce, isFocusLost } from './use-focus-result.ts';
import { type SketchServer, useAnswerDesk } from './use-answer-desk.ts';
import { ItemCover } from '../item/item-cover.tsx';
import { ItemMap, type MapEntry } from '../item/item-map.tsx';
import { QuizWords, SummaryCard, scrollBehavior, useQuestionCards } from './worksheet-frame.tsx';

const AUTOSAVE_MS = 700;
const ELAPSED_SAVE_EVERY_S = 30;
/** Longer without a change is a break, not work on the question. */
const LONGEST_THOUGHT_S = 300;
/** What makes a change an answer to the question on screen. */
const ANSWERS = ['response', 'unknown', 'checked'] as const;

const NO_SKETCHES: RunSketches = {};

/** What the mode lets the learner do, said once above the questions instead of as a label. */
const MODE_RULES = {
  practice: msg`Practice: check answers and use hints as you go.`,
  diagnostic: msg`This shows what you know without help. Marks and help from Fairuz come once you submit.`,
  timed: msg`Marks and help from Fairuz come once you submit.`,
} satisfies Record<AssessmentPayload['mode'], MessageDescriptor>;

export interface QuizTakingProps {
  artifactId: string;
  title: string;
  payload: AssessmentPayload;
  /** `questionId` once there is a run: the wording that an answer is to. */
  items: Array<AssessmentItem & { questionId?: string }>;
  /** The run in progress, or `null` before the first answer (a run starts lazily). */
  run: AssessmentRun | null;
  totalQuestions: number;
  /** The sitting was started by a button of the results, which are gone now. */
  isJustStarted?: boolean;
  startRun: () => Promise<AssessmentRun>;
  saveAnswers: (input: {
    runId: string;
    answers: Record<string, RunAnswer>;
    elapsedSeconds: number;
  }) => Promise<unknown>;
  submitRun: (input: {
    runId: string;
    answers: Record<string, RunAnswer>;
    elapsedSeconds: number;
  }) => Promise<void>;
  submitting: boolean;
  submitError: string | null;
  /** The quiz's options (pin, delete), at the end of the header title row. */
  menu?: ReactNode;
  /**
   * Practice mode: has the tutor check one written answer. Resolves once the check is under way;
   * the result arrives on the run.
   */
  checkWritten?: (input: {
    runId: string;
    itemId: string;
    questionId: string | null;
    response: string;
  }) => Promise<unknown>;
  /** Puts one question in the message box of a chat, attached to this run. */
  onToChat?: (question: { runId: string; itemId: string }) => void;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  onSaveDrawing?: (
    payload: PictureFile | ImageAttachResult,
    kind: 'ink' | 'attachment',
  ) => Promise<string | null>;
  drawingUrl?: (drawingId: string) => string | null;
  /** What was drawn so far, and where it is saved. Without that, answers are only written. */
  sketches?: RunSketches;
  sketchServer?: SketchServer;
}

/** Polls the elapsed-time ref so only the clock re-renders every second. */
function Clock({ elapsedRef, limit }: { elapsedRef: { current: number }; limit: number }) {
  const { t } = useLingui();
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const remaining = Math.max(0, limit - elapsedRef.current);
  return (
    <span
      className={`text-sm font-semibold tabular-nums ${
        remaining <= 60 ? 'text-danger-words' : 'text-stone-900'
      }`}
      aria-label={t({
        message: `${ph({ time: formatClock(remaining) })} left`,
        comment: 'Time left on a timed quiz, as minutes:seconds',
      })}
    >
      {formatClock(remaining)}
    </span>
  );
}

/** On the cover of a timed quiz that is closed: its clock, which stands still, and how it goes on. */
function ClosedClock({
  seconds,
  questionCount,
  isNew,
  closes,
}: {
  seconds: number;
  questionCount: number;
  /** Nobody has started it yet. */
  isNew: boolean;
  /** It was open until now. */
  closes: boolean;
}) {
  const { t } = useLingui();
  const time = formatClock(seconds);
  return (
    <div className={closes ? 'fairuz-unfold' : undefined}>
      <div className="item-closed-words">
        <p className="item-closed-time">
          {isNew ? (
            <Trans comment="The time for a timed quiz, as minutes:seconds in large digits">
              <span>{time}</span>{' '}
              <Plural value={questionCount} one="for # question" other="for # questions" />
            </Trans>
          ) : (
            <Trans comment="Time left on a paused quiz, as minutes:seconds in large digits">
              <span>{time}</span> left
            </Trans>
          )}
        </p>
        {isNew ? (
          <>
            <p>
              <Trans>You can pause anytime. When the time is up, your answers are submitted.</Trans>
            </p>
            <p>{t(MODE_RULES.timed)}</p>
          </>
        ) : (
          <p>
            <Trans>Paused. The questions are hidden until you resume.</Trans>
          </p>
        )}
      </div>
    </div>
  );
}

/** Whether something was done in a sitting. One from Retake is there before its clock runs. */
const isBegun = (run: AssessmentRun) =>
  run.elapsedSeconds > 0 || Object.values(run.answers).some(isAnswered);

/**
 * A quiz being taken: every question on one worksheet, answered in any order and submitted at
 * the end. Answers autosave to the run, so a reload resumes where the learner was. The tutor can
 * be asked about any question: for help in practice, and elsewhere what it means.
 */
export function QuizTaking({
  artifactId,
  title,
  payload,
  items,
  run,
  totalQuestions,
  isJustStarted = false,
  startRun,
  saveAnswers,
  submitRun,
  submitting,
  submitError,
  onToChat,
  checkWritten,
  onJumpToPage,
  onSaveDrawing,
  drawingUrl,
  sketches = NO_SKETCHES,
  sketchServer,
  menu,
}: QuizTakingProps) {
  const { t } = useLingui();
  const timed = payload.mode === 'timed';
  const helps = isWithHelp(payload);
  const limit = payload.timeLimitSeconds ?? (timed ? 900 : null);
  const [answers, setAnswers] = useState<Record<string, RunAnswer>>(() => run?.answers ?? {});
  // Once the learner heads for submitting, blank questions are outlined.
  const [reviewing, setReviewing] = useState(false);
  const [checkError, setCheckError] = useState<{ itemId: string; message: string } | null>(null);
  // A timed quiz starts on request; one resumed later waits paused so time does not run unseen.
  const [started, setStarted] = useState(!timed || (run !== null && isBegun(run)));
  const [paused, setPaused] = useState(timed && started);
  // The cover closes before their eyes when they pause, and is closed already when they come back.
  const [closes, setCloses] = useState(false);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const runIdRef = useRef<string | null>(run?.id ?? null);
  const startingRef = useRef<Promise<string> | null>(null);
  const elapsedRef = useRef(run?.elapsedSeconds ?? 0);
  /** Seconds since the last change to any answer: thinking about the one that changes next. */
  const thinkingRef = useRef(0);
  const submittedRef = useRef(false);
  const finishRef = useRef<HTMLElement>(null);
  const clockButtonRef = useRef<HTMLButtonElement>(null);
  const finishHeadingId = useId();

  // Another sitting replaced this one (started elsewhere): take its answers.
  useEffect(() => {
    if (!run || run.id === runIdRef.current) return;
    if (startingRef.current) {
      runIdRef.current = run.id;
      return;
    }
    runIdRef.current = run.id;
    setAnswers(run.answers);
    elapsedRef.current = run.elapsedSeconds;
    setReviewing(false);
  }, [run]);

  // The same sitting, updated by the server: take what only it sets (a written answer's check,
  // asking the tutor) without touching what is being typed.
  useEffect(() => {
    if (!run || run.id !== runIdRef.current) return;
    setAnswers((prev) => {
      let next: Record<string, RunAnswer> | null = null;
      for (const [itemId, server] of Object.entries(run.answers)) {
        const local = prev[itemId] ?? EMPTY_ANSWER;
        const sameCheck =
          JSON.stringify(local.writtenCheck) === JSON.stringify(server.writtenCheck);
        if (sameCheck && local.askedTutor === server.askedTutor) continue;
        const lockedCheck = server.writtenCheck !== null && server.writtenCheck.status !== 'failed';
        next ??= { ...prev };
        next[itemId] = lockedCheck
          ? { ...local, ...server }
          : {
              ...local,
              askedTutor: server.askedTutor,
              writtenCheck: server.writtenCheck,
              checked: server.writtenCheck ? false : local.checked,
            };
      }
      return next ?? prev;
    });
  }, [run]);

  /** Now, not only on the next render: the window can close before it. */
  const change = useCallback(
    (apply: (prev: Record<string, RunAnswer>) => Record<string, RunAnswer>) => {
      answersRef.current = apply(answersRef.current);
      setAnswers(apply);
    },
    [],
  );

  const ensureRun = useCallback(async (): Promise<string> => {
    if (runIdRef.current) return runIdRef.current;
    startingRef.current ??= startRun()
      .then((created) => {
        runIdRef.current = created.id;
        // What was answered before it had a run is about the questions it starts with.
        change((prev) =>
          Object.fromEntries(
            Object.entries(prev).map(([itemId, answer]) => {
              const asked = created.items.find(({ id }) => id === itemId);
              return [itemId, { ...answer, questionId: asked?.questionId ?? null }];
            }),
          ),
        );
        return created.id;
      })
      .finally(() => {
        startingRef.current = null;
      });
    return startingRef.current;
  }, [startRun, change]);

  const autosave = useAutosave(
    `quiz:${artifactId}`,
    async () => {
      const runId = await ensureRun();
      if (submittedRef.current) return;
      await saveAnswers({ runId, answers: answersRef.current, elapsedSeconds: elapsedRef.current });
    },
    AUTOSAVE_MS,
  );

  const { cardsRef, cardOf, scrollToQuestion } = useQuestionCards();
  const desk = useAnswerDesk({
    run,
    items,
    answers,
    sketches,
    server: sketchServer,
    savePicture: onSaveDrawing,
    ensureRun,
    putPicture: async ({ itemId, sketchId }, drawingId) => {
      // The field keeps where they are in the text, and what they can undo.
      const field = desk.fieldOf(itemId);
      if (field) field.update(sketchId, drawingId);
      else {
        const { response } = answersRef.current[itemId] ?? EMPTY_ANSWER;
        update(itemId, { response: withSketchPicture(response, sketchId, drawingId) });
      }
      await autosave.flush();
    },
    cardOf,
  });
  const unseenRef = useRef(desk.unseen);
  unseenRef.current = desk.unseen;
  /** The number of a question in whose answer a sketch has no picture that could be handed in. */
  const [unseen, setUnseen] = useState<number | null>(null);
  const sayUnseen = (number: number) =>
    t`A sketch in question ${number} can’t be handed in. Open it and close it again, or take it out.`;

  const submit = useCallback(
    async (isTimeUp = false) => {
      if (submittedRef.current) return;
      const runId = await ensureRun();
      submittedRef.current = true;
      autosave.cancel();
      try {
        // The time can be up while they draw. Then what is there has to do.
        const [without] = await unseenRef.current({ isTimeUp });
        setUnseen(null);
        if (without !== undefined && !isTimeUp) {
          submittedRef.current = false;
          autosave.touch();
          setUnseen(items.findIndex(({ id }) => id === without) + 1);
          return;
        }
        await submitRun({ runId, answers: answersRef.current, elapsedSeconds: elapsedRef.current });
      } catch {
        submittedRef.current = false;
        autosave.touch();
      }
    },
    [autosave, ensureRun, submitRun, items],
  );

  const submitRef = useRef(submit);
  submitRef.current = submit;
  const running = started && !paused && !submitting;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      elapsedRef.current += 1;
      thinkingRef.current += 1;
      if (limit !== null && timed && elapsedRef.current >= limit) {
        void submitRef.current(true);
        return;
      }
      if (runIdRef.current && elapsedRef.current % ELAPSED_SAVE_EVERY_S === 0) autosave.touch();
    }, 1000);
    return () => clearInterval(id);
  }, [running, limit, timed, autosave]);

  // After Start, Resume and Retake, the keyboard goes to the first question to do. A timed quiz that
  // is taken again is closed first: there it goes to what starts it.
  const isGoingOn = useRef(isJustStarted);
  useLayoutEffect(() => {
    if (!isGoingOn.current || paused) return;
    if (!started) {
      if (isFocusLost()) clockButtonRef.current?.focus();
      return;
    }
    isGoingOn.current = false;
    const next = items.find(({ id }) => !isAnswered(answersRef.current[id])) ?? items[0];
    if (next) focusOnce(cardOf(next.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, paused]);

  function update(itemId: string, patch: Partial<RunAnswer>) {
    const thought = Math.min(thinkingRef.current, LONGEST_THOUGHT_S);
    thinkingRef.current = 0;
    const read = items.find((item) => item.id === itemId)?.questionId;
    change((prev) => {
      const before = answerTo({ questionId: read }, prev[itemId]);
      // “Sure” on an answer to what was asked before the quiz changed does not make it one to this.
      const isSameAnswer = isAnswered(before) && !ANSWERS.some((part) => patch[part] !== undefined);
      const questionId = (isSameAnswer ? before.questionId : null) ?? read ?? before.questionId;
      const seconds = before.seconds + thought;
      const next = { ...before, questionId, seconds, ...patch };
      // Nobody is sure of an answer they took back, or do not know.
      const isGiven = isAnswered(next) && !next.unknown;
      return { ...prev, [itemId]: isGiven ? next : { ...next, confidence: null } };
    });
    autosave.touch();
    void ensureRun();
  }

  async function checkWrittenAnswer(itemId: string) {
    if (!checkWritten) return;
    setCheckError(null);
    try {
      const runId = await ensureRun();
      if ((await desk.unseen({ itemId })).length > 0) {
        const number = items.findIndex(({ id }) => id === itemId) + 1;
        setCheckError({ itemId, message: sayUnseen(number) });
        return;
      }
      desk.leave();
      // The check locks the answer with what the server has of it: how sure they are, and hints.
      await autosave.flush();
      const answer = answersRef.current[itemId] ?? EMPTY_ANSWER;
      await checkWritten({
        runId,
        itemId,
        questionId: answer.questionId,
        response: answer.response,
      });
    } catch (err) {
      setCheckError({
        itemId,
        message: err instanceof Error ? err.message : t`Try again.`,
      });
    }
  }

  async function toChat(itemId: string) {
    if (!onToChat) return;
    // The message is attached to this run, which starts now if nothing was answered yet.
    const runId = await ensureRun();
    if (desk.onDesk) flushSync(() => useLayoutPreferences.getState().setDeskChat(true));
    onToChat({ runId, itemId });
  }

  function pause() {
    setCloses(true);
    setPaused(true);
    // The time on the cover is the one they find when they come back.
    autosave.touch();
  }

  /** Starts it, or goes on after a pause. */
  function open() {
    // The button goes on being there as Pause, but the keyboard goes to the questions.
    clockButtonRef.current?.blur();
    isGoingOn.current = true;
    setStarted(true);
    setPaused(false);
    void ensureRun();
  }

  function goToFinish() {
    setReviewing(true);
    finishRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'end' });
  }

  const answeredCount = items.filter((i) => isAnswered(answers[i.id])).length;
  const blank = items
    .map((item, index) => ({ item, number: index + 1 }))
    .filter(({ item }) => !isAnswered(answers[item.id]));
  const allAnswered = blank.length === 0;
  const isOpen = started && !paused;
  const showClock = timed && limit !== null && isOpen;
  const entries: MapEntry[] = items.map((item, index) => {
    const answer = answers[item.id];
    const done = isAnswered(answer);
    return {
      id: item.id,
      face: index + 1,
      tone: done ? 'full' : reviewing ? 'wanted' : 'open',
      label: t(questionMapLabel(index + 1, done)),
    };
  });

  const submitNote = markingNote(items);
  const status = run?.itemIds
    ? t({
        message: plural(
          { questionCount: items.length },
          {
            one: `${ph({ answeredCount })} of # answered (retrying ${ph({ retried: items.length })} of ${ph({ totalQuestions })})`,
            other: `${ph({ answeredCount })} of # answered (retrying ${ph({ retried: items.length })} of ${ph({ totalQuestions })})`,
          },
        ),
        comment: 'Progress through a retry quiz covering only previously missed questions',
      })
    : t({
        message: plural(
          { questionCount: items.length },
          {
            one: `${ph({ answeredCount })} of # answered`,
            other: `${ph({ answeredCount })} of # answered`,
          },
        ),
        comment: 'Progress through a quiz',
      });

  return (
    <div>
      <ItemCover
        isAlone
        title={title}
        about={
          <QuizWords instructions={payload.instructions} onJumpToPage={onJumpToPage}>
            {timed ? null : <p>{t(MODE_RULES[payload.mode])}</p>}
          </QuizWords>
        }
        menu={menu}
        closed={
          !isOpen && limit !== null ? (
            <ClosedClock
              seconds={Math.max(0, limit - elapsedRef.current)}
              questionCount={items.length}
              isNew={!started}
              closes={closes}
            />
          ) : null
        }
        tools={
          <>
            <ItemMap
              label={t({ message: 'Questions', context: 'quiz question map' })}
              entries={entries}
              onGo={isOpen ? scrollToQuestion : undefined}
            />
            {/* Before the start, the cover says how many there are. */}
            {started || run?.itemIds ? <p className="item-tools-note">{status}</p> : null}
            <div className="item-tools-end">
              {showClock ? <Clock elapsedRef={elapsedRef} limit={limit} /> : null}
              {/* One button in one place, so that the keyboard stays on it when they pause. */}
              {timed ? (
                <Button
                  ref={clockButtonRef}
                  variant={isOpen ? 'ghost' : 'primary'}
                  onClick={isOpen ? pause : open}
                  disabled={submitting}
                >
                  {isOpen ? (
                    <Trans>Pause</Trans>
                  ) : started ? (
                    <Trans>Resume</Trans>
                  ) : (
                    <Trans>Start quiz</Trans>
                  )}
                </Button>
              ) : null}
              {isOpen ? (
                <Button variant={allAnswered ? 'primary' : 'ghost'} onClick={goToFinish}>
                  <Trans context="finish a quiz">Finish</Trans>
                </Button>
              ) : null}
            </div>
          </>
        }
      />

      {isOpen ? (
        <>
          <ol ref={cardsRef} className="mt-4 space-y-4">
            {items.map((item, index) => (
              <QuizQuestion
                key={item.id}
                item={item}
                number={index + 1}
                answer={answerTo(item, answers[item.id])}
                onChange={(patch) => update(item.id, patch)}
                helps={helps}
                offersUnknown={payload.mode === 'diagnostic'}
                onCheckWritten={checkWritten ? () => void checkWrittenAnswer(item.id) : undefined}
                checkError={checkError?.itemId === item.id ? checkError.message : null}
                disabled={submitting}
                missing={reviewing && !isAnswered(answers[item.id])}
                onToChat={onToChat ? () => void toChat(item.id) : undefined}
                onJumpToPage={onJumpToPage}
                onSaveDrawing={onSaveDrawing}
                drawingUrl={drawingUrl}
                desk={desk}
                sketches={sketches[item.id]}
                runId={run?.id ?? null}
                clock={showClock ? <Clock elapsedRef={elapsedRef} limit={limit} /> : null}
              />
            ))}
          </ol>

          <SummaryCard ref={finishRef} ariaLabelledBy={finishHeadingId} className="scroll-mb-4">
            <h2 id={finishHeadingId} className="text-base font-semibold text-stone-900">
              {allAnswered
                ? t({
                    message: plural(
                      { questionCount: items.length },
                      {
                        one: 'Question answered',
                        other: 'All # questions answered',
                      },
                    ),
                  })
                : t({
                    message: plural(
                      { questionCount: items.length },
                      {
                        one: `${ph({ answeredCount })} of # answered`,
                        other: `${ph({ answeredCount })} of # answered`,
                      },
                    ),
                    comment: 'Progress through a quiz',
                  })}
            </h2>
            {blank.length > 0 ? (
              <div className="mt-4 space-y-2">
                <p className="text-sm text-stone-700">
                  {t({
                    message: plural(
                      { blankCount: blank.length },
                      {
                        one: 'This question has no answer and will be graded as missed:',
                        other: 'These questions have no answer and will be graded as missed:',
                      },
                    ),
                    comment: 'Followed by the numbers of the unanswered questions',
                  })}
                </p>
                <QuestionChips entries={blank} onGo={scrollToQuestion} />
              </div>
            ) : null}
            {submitError || unseen !== null ? (
              <p className="mt-4 text-sm text-red-700" role="alert">
                {unseen === null ? submitError : sayUnseen(unseen)}
              </p>
            ) : null}
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button
                variant="primary"
                busy={submitting}
                disabled={submitting}
                onClick={() => void submit()}
              >
                {submitting ? <Trans>Submitting…</Trans> : <Trans>Submit answers</Trans>}
              </Button>
              {submitNote ? (
                <p className="min-w-48 flex-1 text-xs leading-relaxed text-stone-500">
                  {t(submitNote)}
                </p>
              ) : null}
            </div>
          </SummaryCard>
        </>
      ) : null}
    </div>
  );
}

/** Says what happens on submitting when the quiz includes written answers. */
function markingNote(items: AssessmentItem[]): MessageDescriptor | null {
  const written = items.some((item) => !isChoiceItem(item));
  return written ? msg`Written answers are graded by Fairuz against the rubric.` : null;
}

/** A number of the question map, read out: "Question 3, answered". */
function questionMapLabel(number: number, answered: boolean): MessageDescriptor {
  return answered ? msg`Question ${number}, answered` : msg`Question ${number}, no answer yet`;
}

/**
 * The numbers of blank questions to jump back to, drawn as they are on their cards.
 */
function QuestionChips({
  entries,
  onGo,
}: {
  entries: Array<{ item: AssessmentItem; number: number }>;
  onGo: (itemId: string) => void;
}) {
  const { t } = useLingui();
  return (
    <ul className="flex flex-wrap gap-2">
      {entries.map(({ item, number }) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => onGo(item.id)}
            aria-label={t`Go to question ${number}`}
            className="flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-full border-2 border-dashed border-amber-500 px-2 text-sm font-semibold text-amber-800 tabular-nums hover:bg-amber-50"
          >
            {number}
          </button>
        </li>
      ))}
    </ul>
  );
}
