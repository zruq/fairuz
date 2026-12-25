import {
  type AnswerRef,
  answersToMessage,
  hasAnswer,
  isUnspoken,
  optionsOf,
  type ProjectStart,
  questionsAsked,
  type SetupProposal,
  setupProposed,
  standingProposal,
  type StepTarget,
  type ThreadMessage,
} from '@fairuz/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, type Ref, useEffect, useEffectEvent, useRef, useState } from 'react';
import { inlineQuestion, onlyQuestion } from '../../lib/question-answers.ts';
import { saying } from '../../lib/saying.ts';
import { useNewProject } from '../../state/new-project.ts';
import { useChatAi } from '../../state/chat-ai.ts';
import {
  clearQuestionDraft,
  getQuestionDraft,
  setQuestionDraft,
} from '../../state/question-drafts.ts';
import {
  useResourcesData,
  useRpcReady,
  useSendMessageMutation,
  useThreadDetailData,
} from '../../state/use-workbench-data.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { AboutFileRows } from '../chat/about-file-rows.tsx';
import { MessageSteps } from '../chat/message-steps.tsx';
import { MessageText } from '../chat/message-text.tsx';
import { QuestionCard } from '../chat/question-card.tsx';
import { useAnswerText } from '../chat/questions/use-answer-text.ts';
import { QuestionReplies, StartReplies } from '../chat/replies.tsx';
import { SetupLabel, SetupSummary } from '../chat/setup-card.tsx';
import { withoutCards } from '../chat/step-rows.ts';
import { ChatItemsProvider } from '../chat/tokens/chat-items.tsx';
import { TutorSign } from '../chat/tutor-sign.tsx';
import { useAnswerDraft } from '../chat/use-answer-draft.ts';
import { useLiveSteps } from '../chat/use-live-steps.ts';
import { useStickToBottom } from '../chat/use-stick-to-bottom.ts';
import { RichMarkdown } from '../rich-markdown.tsx';
import { Button } from '../ui/button.tsx';
import { OwnWords } from './own-words.tsx';

export type AcceptSetup = (
  replyId: string,
  proposal: SetupProposal,
  start: ProjectStart | null,
) => Promise<void>;

/** Whether the tutor is at work on the new project's setup, for the mark. */
export function useIsSettingUp(): boolean {
  const { step, threadId } = useNewProject();
  const isReplying = useWorkbenchStore(
    ({ streamingTurns, sendingChats }) =>
      threadId !== null && (threadId in streamingTurns || threadId in sendingChats),
  );
  return step === 'setup' && isReplying;
}

/** The way out of the setup: with what the tutor proposes once it does, as it is before that. */
export function SetupExit({ onSkip, onAccept }: { onSkip: () => void; onAccept: AcceptSetup }) {
  const { threadId, opening } = useNewProject();
  const { messages } = useThreadDetailData(threadId ?? undefined);
  const standing = standingProposal(messages);
  return standing ? (
    <Button
      disabled={opening}
      onClick={() => void onAccept(standing.reply.id, standing.proposal, null)}
    >
      <Trans>Open project</Trans>
    </Button>
  ) : (
    <Button disabled={opening} onClick={onSkip}>
      <Trans comment="Button: opens the new project without the tutor setting it up">Skip</Trans>
    </Button>
  );
}

/**
 * The conversation in which the tutor sets the project up, all of it. What the learner can
 * say is under the question, and there is one place to write. It ends with what they can do next,
 * which opens in a chat of its own; this one stays the project's first chat.
 */
export function SetupStep({
  isChoosing,
  onFailed,
  onAccept,
}: {
  /** The model picker is open, and has the keyboard. */
  isChoosing: boolean;
  /** The project opens on the chat, which says what went wrong and can try again. */
  onFailed: () => void;
  onAccept: AcceptSetup;
}) {
  const { t } = useLingui();
  const { projectId, threadId, opening, goTo } = useNewProject();
  const { resources } = useResourcesData(projectId ?? undefined);
  const { messages } = useThreadDetailData(threadId ?? undefined);
  const turn = useWorkbenchStore((s) => (threadId ? s.streamingTurns[threadId] : undefined));
  const isSending = useWorkbenchStore((s) => threadId !== null && threadId in s.sendingChats);
  const error = useWorkbenchStore((s) => (threadId ? s.threadErrors[threadId] : undefined));
  const { liveSteps } = useLiveSteps(turn);
  const { ai } = useChatAi({ threadId, projectId });
  const canSend = useRpcReady() && ai !== null && !opening;
  const sendMessage = useSendMessageMutation();
  const answerText = useAnswerText();
  // What is typed is the chat's unsent message: it stays for a look elsewhere, and in the project.
  const words = useWorkbenchStore((s) => (threadId ? (s.composerTexts[threadId] ?? '') : ''));
  const setComposerText = useWorkbenchStore((s) => s.setComposerText);
  const setComposerDraft = useWorkbenchStore((s) => s.setComposerDraft);
  const dismissThreadError = useWorkbenchStore((s) => s.dismissThreadError);
  const setGlobalError = useWorkbenchStore((s) => s.setGlobalError);
  /** Said a moment ago: it is on screen before the server has it. */
  const [said, setSaid] = useState<{ after: string | undefined; content: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const talk = useRef<HTMLDivElement>(null);
  const ownWords = useRef<HTMLDivElement>(null);
  /** The last answer was written, so the next one probably is. */
  const [wrote, setWrote] = useState(false);
  const [isCut, setIsCut] = useState(false);
  const newest = useRef<HTMLElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const { atBottom, scrollToBottom, release } = useStickToBottom(scroller, talk, threadId);

  const last = messages.findLast((message) => !isUnspoken(message));
  const saidNow = said && said.after === last?.id ? said.content : null;
  const reply = last?.role === 'assistant' && !turn && !isSending && saidNow === null ? last : null;
  const answering = useAnswerDraft(reply);
  const asksDay = answering?.asksDay === true;
  // It stays open to change and to accept while the tutor looks at files that came in since.
  const standing = saidNow === null ? standingProposal(messages) : null;

  const failed = useEffectEvent(() => {
    if (!standing || !threadId || !error) return onFailed();
    // It still stands without them.
    dismissThreadError(threadId);
    setGlobalError(error.text);
  });
  useEffect(() => {
    if (error) failed();
  }, [error]);

  // A new reply comes into view, from its start when it does not fit. One about files that came in
  // answers nothing the learner just said, so it does not pull the card away while they change it.
  const isNewest = reply !== null && reply === messages.at(-1);
  useEffect(() => {
    const [view, start] = [scroller.current, newest.current];
    if (!isNewest || !view || !start) return;
    if (view.querySelector('.setup-label:focus-within')) return;
    const top =
      start.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop;
    if (view.scrollHeight - top <= view.clientHeight) {
      scrollToBottom();
      return;
    }
    release();
    view.scrollTo({ top: top - 16 });
  }, [reply?.id, isNewest, release, scrollToBottom]);

  // What was picked is gone, and the keyboard's place with it. It goes on at the next answers.
  useEffect(() => {
    if (isNewest && document.activeElement === document.body) {
      choices.current?.focus({ preventScroll: true });
    }
  }, [reply?.id, isNewest]);
  // The days need room: they come into view with their question.
  useEffect(() => {
    if (asksDay) scrollToBottom();
  }, [asksDay, scrollToBottom]);

  /**
   * `from` is what was picked, or the bubble it was written in. `typed` are the words in it that
   * were written here. Others stay in their field.
   */
  function send(
    content: string,
    {
      from,
      typed = '',
      answerRef,
    }: { from: HTMLElement | null; typed?: string; answerRef?: AnswerRef },
  ) {
    if (!projectId || !threadId || !ai || !content) return;
    setWrote(typed !== '');
    saying(from, () => {
      setSaid({ after: last?.id, content });
      if (typed) setComposerText(threadId, '');
    });
    scrollToBottom();
    // What was left out has been read by now.
    goTo('setup');
    sendMessage
      .mutateAsync({
        content,
        projectId,
        activeThreadId: threadId,
        ai,
        answerRef,
        onThreadCreated: () => {},
      })
      .then(
        () => {
          if (answerRef) clearQuestionDraft(answerRef.messageId);
        },
        () => {
          // The chat says what went wrong, with the words still in its message box.
          setSaid(null);
          if (typed) setComposerDraft(typed, threadId);
        },
      );
  }
  function answer(
    { steps }: ThreadMessage,
    answerRef: AnswerRef,
    how: { from: HTMLElement | null; typed?: string },
  ) {
    const content = answersToMessage(questionsAsked(steps), answerRef.answers, answerText);
    send(content, { ...how, answerRef });
  }

  const typed = words.trim();
  const written = answering?.withWords(typed);
  const canSendWords = canSend && reply !== null && (typed !== '' || answering?.hasPicked === true);
  function sendWords() {
    if (!reply) return;
    const how = { from: ownWords.current, typed };
    if (written && hasAnswer(written.answers)) answer(reply, written, how);
    else send(typed, how);
  }

  const itemTitle = ({ kind, id }: StepTarget) =>
    kind === 'pdf' ? resources.find((r) => r.id === id)?.title : undefined;
  const question = answering?.question;
  // The only option there can be is a way to skip it. Without a question, all there is to do is talk.
  const isOpen = question
    ? question.kind === 'choice' && optionsOf(question).length < 2
    : reply !== null && !standing && questionsAsked(reply.steps).length === 0;
  const answers =
    reply && answering ? (
      <QuestionReplies
        question={answering.question}
        draft={answering.draft}
        disabled={!canSend}
        onDraft={answering.change}
        onAnswer={(draft, bubble) => {
          // What is written beside the days goes along.
          const isDay = asksDay || answering.question.kind === 'date';
          const said = isDay ? { ...draft, typed } : draft;
          // When it cannot be sent, the words are back in their field and must not be in here too.
          answering.change(draft);
          answer(reply, answering.with(said), { from: bubble, typed: said.typed });
        }}
      />
    ) : null;

  if (!threadId || !projectId) return null;
  return (
    <ChatItemsProvider projectId={projectId} crops={[]} onOpen={() => {}}>
      <div
        ref={scroller}
        className="setup-scroll"
        data-cut={isCut || undefined}
        data-more={!atBottom || undefined}
        onScroll={(e) => setIsCut(e.currentTarget.scrollTop > 4)}
      >
        <div ref={talk} className="setup-talk" aria-live="polite" aria-busy={reply === null}>
          {messages.map((message) =>
            isUnspoken(message) ? null : message.role === 'user' ? (
              <Said key={message.id}>{message.content}</Said>
            ) : (
              <TutorSays
                key={message.id}
                ref={message === reply ? newest : undefined}
                isNew={isNewest && message === reply}
              >
                <Reply
                  message={message}
                  isLast={message === reply}
                  isAsked={message === reply && !asksDay}
                  isStanding={message === standing?.reply}
                  itemTitle={itemTitle}
                  namesFiles={resources.length > 1}
                />
                <AboutFileRows steps={message.steps} resources={resources} />
                {message === standing?.reply ? (
                  <SetupLabel
                    replyId={message.id}
                    proposal={standing.proposal}
                    messages={messages}
                    resources={resources}
                    disabled={opening}
                  />
                ) : null}
                {message === reply && !answering && questionsAsked(message.steps).length > 0 ? (
                  <QuestionCard
                    questions={questionsAsked(message.steps)}
                    answers={null}
                    unsent={getQuestionDraft(message.id)}
                    open
                    disabled={!canSend}
                    onAnswer={(answers) =>
                      answer(message, { messageId: message.id, answers }, { from: null })
                    }
                    onDraft={(answers) => setQuestionDraft(threadId, message.id, answers)}
                  />
                ) : null}
              </TutorSays>
            ),
          )}
          {saidNow === null ? null : <Said>{saidNow}</Said>}
          {reply ? null : (
            <TutorSays working>
              <MessageSteps
                steps={liveSteps}
                live={!turn?.text}
                itemTitle={itemTitle}
                namesFiles={resources.length > 1}
              />
              {turn?.text ? (
                <MessageText content={turn.text} isStreaming />
              ) : liveSteps.length === 0 ? (
                <p className="text-stone-500">
                  <Trans comment="Shown while the tutor works on a reply">Thinking</Trans>
                </p>
              ) : null}
            </TutorSays>
          )}
          {(answers && !isOpen) || standing ? (
            <div ref={choices} tabIndex={-1} className="setup-choices">
              {isOpen ? null : answers}
              {standing ? (
                <StartReplies
                  starts={standing.proposal.starts}
                  disabled={!canSend}
                  onStart={(start) => void onAccept(standing.reply.id, standing.proposal, start)}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      {/* While the tutor works there is nothing to answer, and nowhere to write. */}
      {reply || standing ? (
        <OwnWords
          bubbleRef={ownWords}
          words={words}
          canSend={canSendWords}
          isMain={isOpen}
          takesFocus={!isChoosing && (isOpen || (reply !== null && !standing && wrote))}
          placeholder={
            answering?.hasPicked
              ? t({
                  message: 'Add something, or just send',
                  comment: 'Placeholder of the message box while answers to a question are ticked',
                })
              : standing
                ? t({
                    message: 'Or say what to change',
                    comment:
                      'Placeholder of a field under what the tutor proposes for a new project',
                  })
                : isOpen
                  ? t`Type your answer`
                  : t({
                      message: 'Or in your own words',
                      comment:
                        'Placeholder of a field that is the last of the answers to a question',
                    })
          }
          onWords={(next) => setComposerText(threadId, next)}
          onSend={sendWords}
        >
          {isOpen ? answers : null}
        </OwnWords>
      ) : null}
    </ChatItemsProvider>
  );
}

function Said({ children }: { children: string }) {
  return (
    <p dir="auto" className="chat-bubble chat-said">
      {children}
    </p>
  );
}

function TutorSays({
  ref,
  isNew = false,
  working = false,
  children,
}: {
  ref?: Ref<HTMLElement>;
  isNew?: boolean;
  working?: boolean;
  children: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <article
      ref={ref}
      aria-label={t({ message: 'Fairuz', context: 'message author' })}
      className="setup-turn"
      data-new={isNew || undefined}
    >
      <TutorSign working={working} />
      {children}
    </article>
  );
}

/** What the tutor did and said, with its question. */
function Reply({
  message,
  isLast,
  isAsked,
  isStanding,
  itemTitle,
  namesFiles,
}: {
  message: ThreadMessage;
  isLast: boolean;
  /** Its question waits for an answer. */
  isAsked: boolean;
  /** What it proposes is shown under it, open to change. */
  isStanding: boolean;
  itemTitle: (target: StepTarget) => string | undefined;
  namesFiles: boolean;
}) {
  const { steps, content, citedResourceId } = message;
  const question = isLast ? inlineQuestion(steps) : onlyQuestion(steps);
  // One that was changed since.
  const earlier = isStanding ? null : setupProposed(steps);
  return (
    <>
      <MessageSteps steps={withoutCards(steps)} itemTitle={itemTitle} namesFiles={namesFiles} />
      {content ? <MessageText content={content} citedResourceId={citedResourceId} /> : null}
      {question ? (
        <div className={isAsked ? 'setup-question' : undefined}>
          <RichMarkdown content={question.question} />
        </div>
      ) : null}
      {earlier ? <SetupSummary {...earlier} /> : null}
    </>
  );
}
