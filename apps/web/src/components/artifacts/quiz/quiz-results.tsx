import { ph, plural } from '@lingui/core/macro';
import type {
  AssessmentItem,
  AssessmentRun,
  AssessmentRunSummary,
  Attempt,
} from '@fairuz/contracts';
import {
  attachmentLink,
  choiceLetter,
  isChoiceItem,
  picksIn,
  quizAttachment,
  rightChoices,
  takesSeveral,
} from '@fairuz/contracts';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { useLingui, Trans } from '@lingui/react/macro';
import { useFormatters } from '../../../i18n/format.ts';
import { serverMessageText } from '../../../lib/server-messages.ts';
import { QuizText } from './quiz-text.tsx';
import { focusOnce, useFocusResult } from './use-focus-result.ts';
import { useCitationText } from '../../use-citation-text.ts';
import type { QuizNext } from './use-quiz-return.ts';
import { Button } from '../../ui/button.tsx';
import { BookIcon, ChatIcon } from '../../ui/icons.tsx';
import { InkScore } from './ink.tsx';
import {
  areChoicesPictures,
  formatClock,
  helpSummary,
  inkTiming,
  outcomeOf,
  resultHeadline,
  retryItemIds,
  tallyRun,
  quizRefLabel,
} from './quiz-logic.ts';
import { ItemCover } from '../item/item-cover.tsx';
import { ItemMap, type MapEntry, type MapTone } from '../item/item-map.tsx';
import { QuizWords, useQuestionCards } from './worksheet-frame.tsx';
import {
  AfterAnswer,
  ChoiceList,
  ChoiceRow,
  AnswerVerdict,
  OUTCOME_LABELS,
  QUESTION_COLUMN,
  QuestionActions,
  QuestionShell,
  TutorGradeNote,
  WrittenAnswer,
} from './worksheet.tsx';

interface QuizResultsProps {
  title: string;
  instructions?: string;
  items: AssessmentItem[];
  run: AssessmentRun;
  attempts: Attempt[];
  history: AssessmentRunSummary[];
  totalQuestions: number;
  busy: boolean;
  /** What the quiz was made for, when that still has to happen: it comes before another try. */
  next: QuizNext | null;
  /** The tutor goes on from this result, so trying again is only offered on the side. */
  isAwaited: boolean;
  /** It was handed in here and now, by a button that is gone. */
  isJustIn?: boolean;
  /** What it was made for starts from this result, such as a study plan. */
  isStart: boolean;
  onDiscuss: (text: string, itemId?: string) => void;
  onRetry: (itemIds: string[]) => void;
  onRetake: () => void;
  onRegrade: (attemptId: string) => void;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  drawingUrl?: (drawingId: string) => string | null;
  /** The quiz's options (pin, delete), at the end of the title row. */
  menu?: ReactNode;
}

/** The letters of what was picked, which is what stands on the card. */
const pickedLetters = (item: AssessmentItem, response: string): string[] =>
  picksIn(item, response).map((choice) => choiceLetter(item.choices.indexOf(choice)));

/**
 * A submitted quiz, handed back marked. The same cards as before, with green/red tinted rows
 * matching practice checks, and reasons and rubric marks directly under the answer they explain.
 */
export function QuizResults({
  title,
  instructions,
  items,
  run,
  attempts,
  history,
  totalQuestions,
  busy,
  next,
  isAwaited,
  isJustIn = false,
  isStart,
  onDiscuss,
  onRetry,
  onRetake,
  onRegrade,
  onJumpToPage,
  drawingUrl,
  menu,
}: QuizResultsProps) {
  const { t } = useLingui();
  const format = useFormatters();
  const byItem = new Map(attempts.map((a) => [a.itemId, a]));
  const tally = tallyRun(items, attempts);
  const toRetry = retryItemIds(items, attempts);
  const previous = history[0];
  const [ink] = useState(() => inkTiming(run.submittedAt));
  const coverRef = useRef<HTMLElement>(null);
  const { cardsRef, scrollToQuestion } = useQuestionCards();
  useLayoutEffect(() => {
    if (isJustIn) focusOnce(coverRef.current);
  }, [isJustIn]);

  // What the score does not already say, one short sentence each.
  const details: string[] = [];
  if (tally.partial > 0) {
    details.push(
      t({
        message: plural(
          { partialCount: tally.partial },
          {
            one: '# partially correct.',
            other: '# partially correct.',
          },
        ),
        comment: 'Number of answers on a quiz result that were partly right',
      }),
    );
  }
  if (run.itemIds) {
    details.push(
      t({
        message: plural(totalQuestions, {
          one: `Retry (${ph({ retried: tally.total })} of # question).`,
          other: `Retry (${ph({ retried: tally.total })} of # questions).`,
        }),
        comment:
          'Describes this quiz run: a retry of only some questions. "Retry" is a noun here, not a button. {retried} questions retried out of # in the quiz',
      }),
    );
  }
  if (run.elapsedSeconds > 0) {
    details.push(
      t({
        message: `Took ${ph({ duration: formatClock(run.elapsedSeconds) })}.`,
        comment: 'Time the learner spent on this quiz run, as minutes:seconds ("Took 12:30.")',
      }),
    );
  }
  if (previous) {
    details.push(
      t({
        message: `Last time ${ph({ correct: previous.correct })}/${ph({ total: previous.total })}.`,
        comment: 'The score on the previous attempt at this quiz, e.g. "Last time 3/5."',
      }),
    );
  }
  // With nothing missed, partly right or guessed, going over it is optional, not the next step.
  const settled = tally.correct === tally.total && tally.luckyGuesses === 0 && tally.grading === 0;
  const canRetryMissed = !next && toRetry.length > 0 && toRetry.length < items.length;
  const tryAgain = isAwaited ? 'secondary' : 'primary';
  const retryLabel = t({
    message: plural(
      { missedCount: toRetry.length },
      {
        one: 'Retry # missed',
        other: 'Retry # missed',
      },
    ),
    comment: 'Button: retake only the questions that were missed',
  });
  const scoreLabel = t({
    message: plural(
      { total: tally.total },
      {
        one: `${ph({ correct: tally.correct })} of # correct`,
        other: `${ph({ correct: tally.correct })} of # correct`,
      },
    ),
    comment: 'Quiz score: {correct} questions right out of # questions',
  });

  /** The question, or the whole quiz, as an attachment in the sentence. */
  const quizLink = (itemId?: string) =>
    attachmentLink(
      quizAttachment({ artifactId: run.artifactId, itemId }),
      quizRefLabel(title, items, itemId),
    );

  function discussText(item: AssessmentItem, attempt: Attempt | undefined): string {
    const question = quizLink(item.id);
    const outcome = outcomeOf(attempt);
    const confidentMiss = attempt?.confidence === 'sure' && outcome !== 'correct';
    const luckyGuess = attempt?.confidence === 'guess' && outcome === 'correct';
    if (attempt && outcome !== 'unanswered' && isChoiceItem(item)) {
      const answer = format.list(pickedLetters(item, attempt.responseText));
      if (confidentMiss) {
        return t({
          message: `Can we go over ${ph({ question })}? I answered ${answer}, and I was sure about it.`,
          comment:
            'Drafted in the chat box; the learner sends it to the tutor as their own message. {question} is the question itself, {answer} a choice letter such as B, or several',
        });
      }
      if (luckyGuess) {
        return t({
          message: `Can we go over ${ph({ question })}? I answered ${answer}, though it was a guess.`,
          comment:
            'Drafted in the chat box; the learner sends it to the tutor as their own message. {question} is the question itself, {answer} a choice letter such as B, or several',
        });
      }
      return t({
        message: `Can we go over ${ph({ question })}? I answered ${answer}.`,
        comment:
          'Drafted in the chat box; the learner sends it to the tutor as their own message. {question} is the question itself, {answer} a choice letter such as B, or several',
      });
    }
    if (outcome === 'unanswered' && !attempt?.saidUnknown) {
      return t({
        message: `Can we go over ${ph({ question })}? I left it blank.`,
        comment:
          'Drafted in the chat box; the learner sends it to the tutor as their own message. {question} is the question itself',
      });
    }
    if (confidentMiss) {
      return t({
        message: `Can we go over ${ph({ question })}? I was sure about my answer.`,
        comment:
          'Drafted in the chat box; the learner sends it to the tutor as their own message. {question} is the question itself',
      });
    }
    if (luckyGuess) {
      return t({
        message: `Can we go over ${ph({ question })}? My answer was a guess.`,
        comment:
          'Drafted in the chat box; the learner sends it to the tutor as their own message. {question} is the question itself',
      });
    }
    return t({
      message: `Can we go over ${ph({ question })}?`,
      comment:
        'Drafted in the chat box; the learner sends it to the tutor as their own message. {question} is the question itself',
    });
  }

  function discussAll() {
    onDiscuss(
      t({
        message: `Can we go over my results on ${ph({ quiz: quizLink() })}?`,
        comment:
          'Drafted in the chat box; the learner sends it to the tutor as their own message. {quiz} is the quiz’s title',
      }),
    );
  }

  const entries: MapEntry[] = items.map((item, index) => {
    const attempt = byItem.get(item.id);
    const outcome = outcomeOf(attempt);
    const unknown = attempt?.saidUnknown ?? false;
    const tone: MapTone =
      unknown || outcome === 'grading' || outcome === 'unmarked'
        ? 'open'
        : outcome === 'correct'
          ? 'good'
          : outcome === 'partial'
            ? 'half'
            : 'bad';
    return {
      id: item.id,
      face: index + 1,
      tone,
      label: t({
        message: `Question ${ph({ number: index + 1 })}: ${ph({ outcome: unknown ? t`I don’t know yet` : t(OUTCOME_LABELS[outcome]) })}`,
        comment: 'Screen-reader label of a quiz question; the outcome is e.g. "Correct"',
      }),
    };
  });

  return (
    <div>
      <ItemCover
        ref={coverRef}
        isAlone
        label={t`Quiz results`}
        title={title}
        about={
          <QuizWords instructions={instructions} onJumpToPage={onJumpToPage}>
            <p className="mt-1.5" aria-live="polite">
              <span className="font-medium text-quiet">
                {isStart && tally.grading === 0 ? (
                  <Trans comment="After a quiz that shows where to begin with something, such as a study plan">
                    What comes next starts from here.
                  </Trans>
                ) : (
                  resultHeadline(tally)
                )}
              </span>{' '}
              <span className="tabular-nums">{details.join(' ')}</span>
            </p>
          </QuizWords>
        }
        end={
          <InkScore label={scoreLabel} draw={ink.draw}>
            {tally.correct}/{tally.total}
          </InkScore>
        }
        menu={menu}
        tools={
          <>
            <ItemMap
              label={t({ message: 'Questions', context: 'quiz question map' })}
              entries={entries}
              onGo={scrollToQuestion}
            />
            <div className="item-tools-end">
              {next ? null : (
                <Button variant="ghost" disabled={busy} onClick={onRetake}>
                  {run.itemIds ? <Trans>Retake full quiz</Trans> : <Trans>Retake quiz</Trans>}
                </Button>
              )}
              <Button
                icon={<ChatIcon size={13} />}
                variant={next || canRetryMissed || settled ? 'ghost' : tryAgain}
                onClick={discussAll}
              >
                <Trans>Discuss</Trans>
              </Button>
              {canRetryMissed ? (
                <Button variant={tryAgain} disabled={busy} onClick={() => onRetry(toRetry)}>
                  {retryLabel}
                </Button>
              ) : null}
              {next ? (
                <Button
                  variant="primary"
                  busy={next.busy}
                  disabled={next.busy}
                  onClick={next.onClick}
                >
                  {next.label}
                </Button>
              ) : null}
            </div>
          </>
        }
      />

      <ol ref={cardsRef} className="mt-4 space-y-4">
        {items.map((item, index) => (
          <MarkedQuestion
            key={item.id}
            item={item}
            number={index + 1}
            attempt={byItem.get(item.id)}
            onDiscuss={() => {
              onDiscuss(discussText(item, byItem.get(item.id)), item.id);
            }}
            onRegrade={onRegrade}
            onJumpToPage={onJumpToPage}
            drawingUrl={drawingUrl}
          />
        ))}
      </ol>
    </div>
  );
}

function MarkedQuestion({
  item,
  number,
  attempt,
  onDiscuss,
  onRegrade,
  onJumpToPage,
  drawingUrl,
}: {
  item: AssessmentItem;
  number: number;
  attempt: Attempt | undefined;
  onDiscuss: () => void;
  onRegrade: (attemptId: string) => void;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  drawingUrl?: (drawingId: string) => string | null;
}) {
  const { t } = useLingui();
  const citationText = useCitationText();
  const outcome = outcomeOf(attempt);
  const unknown = attempt?.saidUnknown ?? false;
  // A sure, right answer needs no reasoning on the page; it stays one click away.
  const settled = outcome === 'correct' && attempt?.confidence !== 'guess';
  const [showWhy, setShowWhy] = useState(!settled);
  const { resultRef, followResult } = useFocusResult();
  const response = attempt?.responseText ?? '';
  const isChoice = isChoiceItem(item);
  const isSeveral = takesSeveral(item);
  const picks = picksIn(item, response);
  const isMarked = rightChoices(item).length > 0;
  const grading = attempt?.grading;
  const help = helpSummary(attempt);
  const sureMiss = outcome === 'incorrect' && attempt?.confidence === 'sure';
  const lucky = outcome === 'correct' && attempt?.confidence === 'guess';
  const hasTutorGrade = grading?.method === 'tutor' && Boolean(attempt);
  const hasModelAnswerInGrade =
    hasTutorGrade && grading?.status === 'done' && Boolean(item.expectedAnswer?.trim());
  const writtenModelAnswer =
    !isChoice && !hasModelAnswerInGrade && Boolean(item.expectedAnswer?.trim());
  const hasWhy = Boolean(item.explanation) || writtenModelAnswer;
  const markedAs =
    outcome === 'correct' || outcome === 'partial' || outcome === 'incorrect' ? outcome : null;
  // The answer is the model answer word for word, so nobody had to grade it.
  const isMatch = !isChoice && !hasTutorGrade && outcome === 'correct';
  const verdict = unknown
    ? 'unknown'
    : outcome === 'unmarked' || (isChoice && outcome === 'unanswered')
      ? outcome
      : isChoice
        ? markedAs
        : null;
  const sketchSrc = attempt?.drawingId ? (drawingUrl?.(attempt.drawingId) ?? null) : null;

  return (
    <QuestionShell
      item={item}
      number={number}
      ariaLabel={t({
        message: `Question ${ph({ number })}: ${ph({ outcome: t(OUTCOME_LABELS[outcome]) })}`,
        comment: 'Screen-reader label of a quiz question; the outcome is e.g. "Correct"',
      })}
      onJumpToPage={onJumpToPage}
    >
      {isChoice ? (
        <ChoiceList item={item} isSeveral={isSeveral} arePictures={areChoicesPictures(item)}>
          {item.choices.map((choice, index) => {
            const isChosen = picks.includes(choice);
            const wrongPick = isChosen && !choice.right;
            // The reason sits under the choice it explains: your wrong pick, and the answer.
            const why = (wrongPick || (choice.right && outcome !== 'correct')) && choice.why;
            return (
              <ChoiceRow
                key={choice.id}
                letter={choiceLetter(index)}
                text={choice.text}
                selected={isChosen}
                isSeveral={isSeveral}
                marked={isMarked}
                isRight={choice.right}
                isMissed={isSeveral && picks.length > 0 && choice.right && !isChosen}
                why={why || null}
              />
            );
          })}
        </ChoiceList>
      ) : unknown ? null : (
        <div className={`mt-3 ${QUESTION_COLUMN}`}>
          <div ref={resultRef} tabIndex={-1} className="rounded-lg">
            <WrittenAnswer text={response} sketchUrl={sketchSrc} />
            {hasTutorGrade && attempt && grading ? (
              <TutorGradeNote
                status={grading.status}
                outcome={markedAs}
                score={attempt.score ?? null}
                criteria={grading.criteria}
                feedback={attempt.feedback}
                error={grading.error ? serverMessageText(grading.error) : null}
                errorType={attempt.errorType}
                rubric={item.rubric}
                expectedAnswer={item.expectedAnswer}
                onRetry={() => {
                  followResult();
                  onRegrade(attempt.id);
                }}
                retryLabel={t`Grade again`}
                onJumpToPage={onJumpToPage}
              />
            ) : isMatch ? (
              <TutorGradeNote
                status="done"
                outcome="correct"
                score={null}
                criteria={[]}
                feedback=""
                error={null}
              />
            ) : null}
          </div>
        </div>
      )}

      <AfterAnswer item={item}>
        {sureMiss || lucky ? (
          <p className="mb-1 text-xs font-medium text-indigo-700">
            <bdi>
              {sureMiss ? (
                <Trans>Confident miss. Worth discussing.</Trans>
              ) : (
                <Trans>Guessed correctly. Make sure you can explain why.</Trans>
              )}
            </bdi>
          </p>
        ) : null}
        {verdict ? <AnswerVerdict outcome={verdict} item={item} response={response} /> : null}
        {hasWhy && showWhy ? (
          <div>
            {item.explanation || settled ? (
              <QuizText
                content={item.explanation || item.expectedAnswer!}
                onJumpToPage={onJumpToPage}
                className="fairuz-prose-inherit"
              />
            ) : (
              <details className="text-[0.8125rem]">
                <summary className="cursor-pointer font-medium select-none">
                  <Trans>Model answer</Trans>
                </summary>
                <div className="mt-1">
                  <QuizText
                    content={item.expectedAnswer!}
                    onJumpToPage={onJumpToPage}
                    className="fairuz-prose-inherit"
                  />
                </div>
              </details>
            )}
          </div>
        ) : null}
      </AfterAnswer>
      <QuestionActions left={help ? <span className="text-stone-500">{help}</span> : undefined}>
        {item.citation ? (
          <Button
            variant="ghost"
            icon={<BookIcon size={13} />}
            className="max-w-full"
            onClick={() => onJumpToPage?.(item.citation!.pageNum, item.citation!.resourceId)}
          >
            {/* Cut off at its own end, whatever the interface reads like. */}
            <bdi className="block truncate">{citationText(item.citation)}</bdi>
          </Button>
        ) : null}
        {hasWhy && settled ? (
          <Button variant="ghost" aria-expanded={showWhy} onClick={() => setShowWhy(!showWhy)}>
            {item.explanation ? (
              <Trans context="explanation of a quiz answer">Why</Trans>
            ) : (
              <Trans>Model answer</Trans>
            )}
          </Button>
        ) : null}
        <Button variant="ghost" icon={<ChatIcon size={13} />} onClick={onDiscuss}>
          <Trans context="ask the tutor">Ask</Trans>
        </Button>
      </QuestionActions>
    </QuestionShell>
  );
}
