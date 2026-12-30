import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  type AnswerConfidence,
  asResponse,
  type AssessmentItem,
  choiceLetter,
  isAnswered,
  isChoiceItem,
  partsOfAnswer,
  picksIn,
  rightChoices,
  type RunAnswer,
  type RunSketches,
  takesSeveral,
} from '@fairuz/contracts';
import { serverMessageText } from '../../../lib/server-messages.ts';
import { type KeyboardEvent, type ReactNode, useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PictureFile } from '../../../lib/pictures.ts';
import { MovablePlace, useMovable } from '../../frame/movable.tsx';
import { type FieldPictures } from '../../rich-field/rich-field.tsx';
import { type PictureInField, PictureView } from '../../rich-field/picture-view.ts';
import { AnswerCanvas } from './answer-canvas.tsx';
import { AnswerDesk } from './answer-desk.tsx';
import { AnswerPicture } from './answer-picture.tsx';
import type { AnswerDeskState } from './use-answer-desk.ts';
import type { ImageAttachResult } from '../../composer/image-utils.ts';
import { isTextInputTarget } from '../../composer/composer-keys.ts';
import { useCitationText } from '../../use-citation-text.ts';
import { SmartComposer } from '../../composer/smart-composer.tsx';
import { MOD } from '../../notes/note-toolbar.tsx';
import { QuizText } from './quiz-text.tsx';
import { BookIcon, BulbIcon, ExpandIcon } from '../../ui/icons.tsx';
import { PencilLoop, TickGlyph } from './ink.tsx';
import {
  areChoicesPictures,
  CONFIDENCE_LABELS,
  checkedOutcome,
  hasPictures,
  quizKeyAction,
  writtenCheckOutcome,
} from './quiz-logic.ts';
import {
  AfterAnswer,
  ChoiceList,
  ChoiceRow,
  AnswerVerdict,
  HintList,
  OUTCOME_LABELS,
  QUESTION_COLUMN,
  QuestionActions,
  QuestionShell,
  TutorGradeNote,
  WrittenAnswer,
} from './worksheet.tsx';
import { ToChatButton } from '../../chat/to-chat.tsx';
import { Button } from '../../ui/button.tsx';
import { useFocusResult } from './use-focus-result.ts';

export interface QuizQuestionProps {
  item: AssessmentItem;
  number: number;
  answer: RunAnswer;
  onChange: (patch: Partial<RunAnswer>) => void;
  /**
   * Practice helps on the way: hints, the page, answers checked before submitting, and Fairuz to ask.
   * Elsewhere they only ask what a question means, as in an exam.
   */
  helps: boolean;
  /** Has the tutor check a written answer (practice mode). */
  onCheckWritten?: () => void;
  /** Why asking for a written answer's check just failed, if it did. */
  checkError?: string | null;
  /** Offers “I don’t know yet” as an answer (diagnostic quizzes), so nobody has to guess. */
  offersUnknown?: boolean;
  disabled?: boolean;
  /** Marks a question left blank once the learner is about to submit. */
  missing?: boolean;
  /** Puts this question in the message box of a chat. */
  onToChat?: () => void;
  onJumpToPage?: (pageNum: number, resourceId?: string) => void;
  onSaveDrawing?: (
    payload: PictureFile | ImageAttachResult,
    kind: 'ink' | 'attachment',
  ) => Promise<string | null>;
  drawingUrl?: (drawingId: string) => string | null;
  /** For more room than there is on the card, and for drawing the answer. */
  desk?: AnswerDeskState;
  /** Those of this answer that they can go on with. */
  sketches?: RunSketches[string];
  runId?: string | null;
  /** The time that is left, for while they draw. */
  clock?: ReactNode;
}

const CONFIDENCE_ORDER: AnswerConfidence[] = ['sure', 'unsure', 'guess'];

/**
 * One question of a quiz on its card, with everything it needs: choices or space to write, hints,
 * confidence, asking the tutor. Nothing on it may give the answer away before it is in. The
 * learner's marks are pencil, hints are amber, a checked answer is green or red, and the tutor is
 * turquoise.
 */
export function QuizQuestion({
  item,
  number,
  answer,
  onChange,
  helps,
  onCheckWritten,
  checkError = null,
  offersUnknown = false,
  disabled = false,
  missing = false,
  onToChat,
  onJumpToPage,
  onSaveDrawing,
  drawingUrl,
  desk,
  sketches = {},
  runId = null,
  clock,
}: QuizQuestionProps) {
  const { t } = useLingui();
  const citationText = useCitationText();
  const choiceRefs = useRef<Array<HTMLDivElement | null>>([]);
  // The pencil loop is drawn in only when made here and now; on a reload it is simply there.
  const [justLooped, setJustLooped] = useState<AnswerConfidence | null>(null);
  const cardRef = useRef<HTMLLIElement>(null);
  const [heldHeight, setHeldHeight] = useState<number>();
  /** It has the window. All that is on the card is there then. */
  const isOnDesk = desk?.onDesk?.itemId === item.id;
  /** The field is the same one on the card and on the desk. */
  const fieldNode = useMovable();
  const [insertNode, setInsertNode] = useState<HTMLElement | null>(null);
  const checked = checkedOutcome(item, answer);
  const locked = disabled || checked !== null;
  const isChoice = isChoiceItem(item);
  // Under the choices it is one more of them; under a written answer it is a switch.
  const unknownIndex = offersUnknown && isChoice ? item.choices.length : -1;
  const rowCount = item.choices.length + (unknownIndex === -1 ? 0 : 1);
  const isSeveral = takesSeveral(item);
  const picks = isChoice ? picksIn(item, answer.response) : [];
  const selectedIndex = answer.unknown
    ? unknownIndex
    : item.choices.findIndex((c) => picks.includes(c));
  const written = answer.writtenCheck;
  const writtenOutcome = writtenCheckOutcome(written);
  // A written answer is locked while the tutor checks it and once it has.
  const writtenChecked = written !== null && written.status !== 'failed';
  const writtenLocked = disabled || writtenChecked;
  // With the solution in sight, a hint helps nobody and "sure" says nothing.
  const isChecked = checked !== null || writtenChecked;
  const hintsShown = helps ? Math.min(answer.hintsUsed, item.hints.length) : 0;
  const offersHints = helps && !isChecked && item.hints.length > 0;
  // How sure only means something once there is an answer to be sure about.
  const askConfidence =
    !answer.unknown && isAnswered(answer) && (answer.confidence !== null || !isChecked);
  const canCheckNow = isChoice
    ? helps && rightChoices(item).length > 0 && checked === null && picks.length > 0
    : helps &&
      Boolean(onCheckWritten) &&
      isAnswered(answer) &&
      (written === null || written.status === 'failed');

  const rowOutcome = isChoice
    ? checked
    : written?.status === 'pending'
      ? 'grading'
      : written?.status === 'done'
        ? writtenOutcome
        : null;
  // The page has the answer: it is help in practice, and elsewhere it waits until the answer is in. A
  // picture can be cut out of it, without the words that say what it shows, so there it always waits.
  const showsPage = isChecked || (helps && !hasPictures(item));
  /** What the card holds the room for, while the answer is on the desk. */
  const holdHeight = () => {
    if (!isOnDesk) setHeldHeight(cardRef.current?.offsetHeight);
  };
  const pictures = useRef<FieldPictures | null>(null);
  const setFieldRef = useRef(desk?.setField);
  setFieldRef.current = desk?.setField;
  const picturesRef = useCallback(
    (field: FieldPictures | null) => {
      pictures.current = field;
      setFieldRef.current?.(item.id, field);
    },
    [item.id],
  );
  const hasWords = partsOfAnswer(answer.response).some((part) => typeof part === 'string');
  function showPicture({ isSelected, remove, ...picture }: PictureInField) {
    const { drawingId, sketchId } = picture;
    const sketch = sketchId ? { itemId: item.id, sketchId } : null;
    if (desk && sketch && isOnDesk && desk.onDesk?.sketchId === sketchId) {
      return (
        <AnswerCanvas
          key={sketchId}
          sketch={sketch}
          title={t`Sketch for question ${number}`}
          runId={runId}
          isPictured={drawingId !== null && sketches[sketchId!]?.drawingId === drawingId}
          desk={desk}
        />
      );
    }
    // One that came with words from another answer is only a picture.
    const isTheirs = sketch && sketches[sketchId!] && desk?.canDraw && !writtenLocked;
    return (
      <AnswerPicture
        picture={picture}
        urlOf={drawingUrl}
        answer={answer.response}
        isSelected={isSelected}
        onOpen={
          isTheirs
            ? () => {
                holdHeight();
                void desk.goOn(sketch);
              }
            : undefined
        }
        onRemove={writtenLocked ? undefined : remove}
      />
    );
  }

  /**
   * Picking one again takes it back. Where only one is right, another one takes its place, and “I don’t
   * know yet” takes the place of all.
   */
  function toggle(index: number) {
    if (locked) return;
    if (index === unknownIndex) {
      onChange({ response: '', unknown: !answer.unknown, confidence: null });
      return;
    }
    const choice = item.choices[index];
    if (!choice) return;
    const others = isSeveral ? picks : [];
    const next = picks.includes(choice)
      ? others.filter((pick) => pick !== choice)
      : item.choices.filter((one) => one === choice || others.includes(one));
    onChange({ response: asResponse(next), unknown: false });
  }

  const controlAt = (index: number) => ({
    ref: (el: HTMLDivElement | null) => {
      choiceRefs.current[index] = el;
    },
    disabled: locked,
    // A group of radios is one stop of the keyboard; each check box is one of its own.
    tabIndex: (isSeveral && !locked) || index === Math.max(selectedIndex, 0) ? 0 : -1,
    onClick: () => toggle(index),
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => onChoiceKeyDown(e, index),
  });

  const { resultRef, followResult } = useFocusResult();
  function check() {
    followResult();
    if (isChoice) onChange({ checked: true });
    else onCheckWritten?.();
  }

  function showNextHint() {
    onChange({ hintsUsed: hintsShown + 1 });
  }

  // The arrows move the selection within a group of radios (WAI-ARIA pattern), and only the focus
  // between check boxes.
  function onChoiceKeyDown(e: KeyboardEvent<HTMLDivElement>, index: number) {
    const isRtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const [ahead, back] = isRtl ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
    const delta =
      e.key === 'ArrowDown' || e.key === ahead ? 1 : e.key === 'ArrowUp' || e.key === back ? -1 : 0;
    if (delta !== 0) {
      e.preventDefault();
      const next = (index + delta + rowCount) % rowCount;
      if (!isSeveral && next !== selectedIndex) toggle(next);
      choiceRefs.current[next]?.focus();
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      // A key held down would go back and forth.
      if (!e.repeat) toggle(index);
    }
  }

  // While focus is in this question (outside a text field), a letter or digit picks a choice.
  function onQuestionKeyDown(e: KeyboardEvent<HTMLLIElement>) {
    if (!isChoice || locked || e.altKey || e.ctrlKey || e.metaKey || isTextInputTarget(e.target)) {
      return;
    }
    const action = quizKeyAction(e.key, item.choices.length);
    if (action?.kind !== 'choose') return;
    e.preventDefault();
    if (!e.repeat) toggle(action.index);
    choiceRefs.current[action.index]?.focus();
  }

  const checkButton = canCheckNow ? (
    <Button
      // In the row the words of the last button end with the text; this one has an edge of its own.
      className={isChoice ? 'ms-2 me-3' : undefined}
      icon={<TickGlyph className="h-3 w-3.5" />}
      disabled={disabled}
      onClick={check}
      title={
        isChoice
          ? undefined
          : t({
              message: `Grade this answer against its rubric (${ph({ shortcut: `${MOD}Enter` })})`,
              comment: 'The shortcut is a key combination such as Ctrl+Enter',
            })
      }
      aria-keyshortcuts={isChoice ? undefined : 'Control+Enter Meta+Enter'}
    >
      {isChoice ? (
        <Trans comment="Compares the chosen option with the quiz's answer key">Check answer</Trans>
      ) : (
        <Trans comment="The AI tutor grades a written answer against its rubric">
          Grade answer
        </Trans>
      )}
    </Button>
  ) : null;

  const canExpand = desk && item.kind === 'free_response' && !isOnDesk && !writtenLocked;
  const expandName = t({
    message: 'Write in the whole window',
    comment: 'Makes the field of an answer large, with the question beside it',
  });
  /** Always at the same place in here, or it would be another field after each move. */
  const editor =
    isChoice || writtenChecked
      ? null
      : createPortal(
          <PictureView value={showPicture}>
            <SmartComposer
              richText
              frame="answer"
              ariaLabel={t`Answer to question ${number}`}
              value={answer.response}
              onChange={(next) =>
                onChange(next.trim() ? { response: next, unknown: false } : { response: next })
              }
              // Ctrl/Cmd+Enter checks the answer, the same as Grade answer in its corner.
              onSubmit={check}
              canSubmit={canCheckNow}
              submitOnEnter={false}
              hideSubmitButton
              disabled={writtenLocked}
              minRows={item.kind === 'free_response' ? 4 : 2}
              maxHeightClass="max-h-none"
              placeholder={t`Write your answer, or type / for more`}
              // On the card a picture with words is an answer, and does not ask for more of them.
              underPicture={isOnDesk || !hasWords ? t`Add words if you like` : undefined}
              menuButton={t`Add something (or type /)`}
              footerRight={
                <>
                  {canExpand ? (
                    <Button
                      variant="ghost"
                      className="answer-expand"
                      icon={<ExpandIcon size={16} />}
                      aria-label={expandName}
                      title={expandName}
                      onClick={() => {
                        holdHeight();
                        desk?.write(item.id);
                      }}
                    />
                  ) : null}
                  {isOnDesk ? null : checkButton}
                </>
              }
              menuPlace={
                insertNode
                  ? {
                      node: insertNode,
                      words: t({ message: 'Insert', context: 'note toolbar' }),
                    }
                  : undefined
              }
              isPage={isOnDesk}
              onCancel={isOnDesk ? () => void desk?.done() : undefined}
              picturesRef={picturesRef}
              onAttachImage={
                onSaveDrawing
                  ? async (res) => {
                      const id = await onSaveDrawing(res, 'attachment');
                      if (id) pictures.current?.insert({ drawingId: id });
                    }
                  : undefined
              }
              onSketch={
                desk?.canDraw
                  ? () => {
                      holdHeight();
                      void desk.draw(item.id);
                    }
                  : undefined
              }
            />
          </PictureView>,
          fieldNode,
        );
  const field = writtenChecked ? (
    // Sent to the tutor: shown as written (maths typeset), no longer editable.
    <WrittenAnswer text={answer.response} drawingUrl={drawingUrl} showEmpty={false} />
  ) : (
    <MovablePlace node={fieldNode} className="answer-field" />
  );

  const confidence = askConfidence ? (
    <div
      role="group"
      aria-label={t`How sure are you?`}
      className="flex flex-wrap items-center gap-x-3 text-stone-500"
    >
      <span>
        <Trans comment="Followed by the choices Sure, Unsure, Guessing">How sure?</Trans>
      </span>
      <span className="flex items-center gap-2">
        {CONFIDENCE_ORDER.map((level) => {
          const on = answer.confidence === level;
          return (
            <button
              key={level}
              type="button"
              aria-pressed={on}
              disabled={disabled || isChecked}
              onClick={() => {
                onChange({ confidence: on ? null : level });
                setJustLooped(on ? null : level);
              }}
              className={`relative cursor-pointer rounded-sm px-1.5 py-0.5 font-medium disabled:cursor-default ${
                on ? 'text-stone-900' : 'text-quiet enabled:hover:text-stone-900'
              }`}
            >
              {on ? <PencilLoop draw={justLooped === level} /> : null}
              {t(CONFIDENCE_LABELS[level])}
            </button>
          );
        })}
      </span>
    </div>
  ) : offersUnknown && !isChoice ? (
    <Button
      variant="ghost"
      className="-ms-3"
      aria-pressed={answer.unknown}
      disabled={disabled}
      onClick={() => onChange({ unknown: !answer.unknown })}
    >
      {t`I don’t know yet`}
    </Button>
  ) : null;
  const tools = (
    <>
      {item.citation && showsPage ? (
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
      {offersHints ? (
        <Button
          variant="ghost"
          icon={<BulbIcon size={16} />}
          // Once all are shown it stays, so that nothing slides under the pointer.
          focusableWhenDisabled
          disabled={disabled || hintsShown === item.hints.length}
          onClick={showNextHint}
        >
          {hintsShown === 0 ? (
            <Trans context="quiz hint button">Hint</Trans>
          ) : (
            <Trans context="quiz hint button">Next hint</Trans>
          )}
        </Button>
      ) : null}
      {onToChat ? (
        <ToChatButton hasWords={isOnDesk} disabled={disabled} onClick={onToChat} />
      ) : null}
    </>
  );
  const rest = (
    <>
      {isChoice ? (
        <ChoiceList
          item={item}
          isSeveral={isSeveral}
          arePictures={areChoicesPictures(item)}
          ariaLabel={t`Answers to question ${number}`}
        >
          {item.choices.map((choice, index) => {
            const selected = picks.includes(choice);
            // Once checked, the reason sits under the choice it explains: a wrong pick, and the answer.
            const why =
              checked !== null &&
              ((selected && !choice.right) || (choice.right && checked !== 'correct')) &&
              choice.why;
            return (
              <ChoiceRow
                key={choice.id}
                letter={choiceLetter(index)}
                text={choice.text}
                selected={selected}
                isSeveral={isSeveral}
                marked={checked !== null}
                isRight={choice.right}
                isMissed={isSeveral && checked !== null && choice.right && !selected}
                why={why || null}
                control={controlAt(index)}
              />
            );
          })}
          {unknownIndex !== -1 ? (
            <ChoiceRow
              letter="?"
              text={t`I don’t know yet`}
              isAside
              selected={answer.unknown}
              isSeveral={isSeveral}
              marked={false}
              control={controlAt(unknownIndex)}
            />
          ) : null}
        </ChoiceList>
      ) : null}

      {checked !== null ? (
        <AfterAnswer item={item} ref={resultRef} role="status">
          <AnswerVerdict outcome={checked} item={item} response={answer.response} />
          {item.explanation ? (
            <QuizText
              content={item.explanation}
              onJumpToPage={onJumpToPage}
              className="fairuz-prose-inherit"
            />
          ) : null}
        </AfterAnswer>
      ) : null}

      {!isChoice && (written || checkError) ? (
        <div className={QUESTION_COLUMN}>
          <div ref={resultRef} tabIndex={-1} className="rounded-lg">
            {written ? (
              <TutorGradeNote
                status={written.status}
                outcome={writtenOutcome}
                score={written.score}
                criteria={written.criteria}
                feedback={written.feedback}
                error={
                  written.status === 'failed'
                    ? (checkError ?? (written.error ? serverMessageText(written.error) : null))
                    : null
                }
                errorType={written.errorType}
                rubric={item.rubric}
                expectedAnswer={item.expectedAnswer}
                onRetry={canCheckNow ? check : undefined}
                retryLabel={t`Grade again`}
                onJumpToPage={onJumpToPage}
              />
            ) : (
              <TutorGradeNote
                status="failed"
                score={null}
                criteria={[]}
                feedback=""
                error={checkError}
                onRetry={canCheckNow ? check : undefined}
                retryLabel={t`Grade again`}
              />
            )}
          </div>
        </div>
      ) : null}

      {isOnDesk ? null : (
        <QuestionActions left={confidence}>
          {tools}
          {isChoice ? checkButton : null}
        </QuestionActions>
      )}

      {item.hints.length > 0 ? (
        <HintList item={item} hints={item.hints.slice(0, hintsShown)} onJumpToPage={onJumpToPage} />
      ) : null}
    </>
  );

  return (
    <QuestionShell
      ref={cardRef}
      heldHeight={isOnDesk ? heldHeight : undefined}
      item={item}
      number={number}
      missing={missing}
      onKeyDown={onQuestionKeyDown}
      ariaLabel={
        rowOutcome
          ? t({
              message: `Question ${ph({ number })}: ${ph({ outcome: t(OUTCOME_LABELS[rowOutcome]) })}`,
              comment: 'Screen-reader label of a quiz question; the outcome is e.g. "Correct"',
            })
          : undefined
      }
      onJumpToPage={onJumpToPage}
    >
      {editor}
      {desk && isOnDesk ? (
        <AnswerDesk
          item={item}
          number={number}
          desk={desk}
          onJumpToPage={onJumpToPage}
          clock={clock}
          field={field}
          confidence={confidence}
          tools={
            <>
              {/* The `+` of the field, which has a row of its own everywhere else. */}
              <span ref={setInsertNode} className="contents" />
              {tools}
            </>
          }
          grade={checkButton}
        >
          {rest}
        </AnswerDesk>
      ) : (
        <>
          {isChoice ? null : <div className={`mt-3 ${QUESTION_COLUMN}`}>{field}</div>}
          {rest}
        </>
      )}
    </QuestionShell>
  );
}
