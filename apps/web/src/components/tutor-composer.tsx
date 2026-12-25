import {
  type AnswerRef,
  type Crop,
  type Drawing,
  type PluginReport,
  quizAttachment,
  withoutAttachments,
} from '@fairuz/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { settingsAt } from '../lib/workbench-search.ts';
import { forgetDraftAi, useChatAi } from '../state/chat-ai.ts';
import {
  useEffectiveProvider,
  useSaveDrawingMutation,
  useSendMessageMutation,
  useThreadDetailData,
} from '../state/use-workbench-data.ts';
import { newsWaiting, reportsOnScreen, resolveActiveView } from '../state/active-view.ts';
import { useOpenItemsData } from '../state/plugin-items.ts';
import { useStudyAids } from '../state/use-study-aids.ts';
import type { Opener } from '../lib/openers.ts';
import {
  type AttachedQuiz,
  newChatKey,
  type QueuedMessage,
  useWorkbenchStore,
  workbenchStore,
} from '../state/workbench-store.ts';
import { QueuedMessages } from './chat/queued-messages.tsx';
import { isQueuePaused } from '../lib/chat-queue.ts';
import type { SentWith } from './chat/tokens/chat-items.tsx';
import { ComposerTokensProvider } from './chat/tokens/with-preview.tsx';
import { useComposerAttachments } from './chat/use-composer-attachments.ts';
import { attachmentKey, attachmentKeysIn, capturesToSend } from '../lib/composer-attachments.ts';
import { ModelSelector } from './composer/model-selector.tsx';
import { SmartComposer } from './composer/smart-composer.tsx';
import {
  CHAT_SLASH_GROUPS,
  useChatCommands,
  useMentionOptions,
} from './chat/chat-field-options.ts';
import { Button } from './ui/button.tsx';

const NO_DRAWINGS: Drawing[] = [];
const NO_REPORTS: readonly PluginReport[] = [];
const NO_QUEUE: QueuedMessage[] = [];
const isNews = ({ about }: PluginReport) => about === 'happened';
const joined = (...texts: string[]) => texts.filter((text) => text.trim()).join('\n\n');

interface OutgoingMessage {
  content: string;
  drawings: Drawing[];
  quiz: AttachedQuiz | null;
  /** What plugins say, also about what is on screen. */
  reports: readonly PluginReport[];
  /** The study aid it starts. */
  skillId?: string;
  answerRef?: AnswerRef;
  /** What was in the box for it, which goes back there if it can't be sent. */
  box?: string;
  /** What goes in the box if it can't be sent, though it was not there before. */
  orInBox?: string;
}

/** Says something for the learner that they picked instead of writing it. */
export interface TutorComposerHandle {
  say: (said: Opener) => void;
  /** Puts words of a reply in the text, where the cursor is. */
  quote: (messageId: string, text: string, place?: string) => void;
}

interface TutorComposerProps {
  projectId: string | undefined;
  activeThreadId: string | undefined;
  ref?: Ref<TutorComposerHandle>;
  /** It stands over the text of the chat. */
  isFloating?: boolean;
  onThreadCreated: (threadId: string) => void;
  /** Passages and areas captured from a PDF that wait to go out with a message. */
  captures: readonly Crop[];
  /** Whether `captures` is all of them. */
  capturesReady: boolean;
  /** How to send a passage with or without its picture; undefined when it can't change. */
  onPicture?: (crop: Crop) => ((picture: boolean) => void) | undefined;
  /** The answers ticked for the tutor's question with these words: they go out as one message. */
  withTicked?: (words: string) => { content: string; answerRef: AnswerRef };
}

export function TutorComposer({
  projectId,
  activeThreadId,
  ref,
  isFloating = false,
  onThreadCreated,
  captures,
  capturesReady,
  onPicture,
  withTicked,
}: TutorComposerProps) {
  const { t } = useLingui();
  // This composer's chat: other chats can be sending or replying at the same time.
  const chatKey = activeThreadId ?? newChatKey(projectId);
  // Text not sent yet is with its chat and nowhere else, so that a message that comes back when it
  // could not be sent is seen wherever the chat is open by then.
  const composerInput = useWorkbenchStore((s) => s.composerTexts[chatKey] ?? '');
  const setComposerText = useWorkbenchStore((s) => s.setComposerText);
  const setComposerInput = useCallback(
    (text: string) => setComposerText(chatKey, text),
    [chatKey, setComposerText],
  );
  const [focusToken, setFocusToken] = useState(0);
  const navigate = useNavigate();

  const connectionStatus = useWorkbenchStore((s) => s.connection.status);
  const rpcReady = useWorkbenchStore(
    (s) => s.rpcClient !== null && s.connection.status === 'connected',
  );
  const sendingTurn = useWorkbenchStore((s) => Boolean(s.sendingChats[chatKey]));
  const streamingTurn = useWorkbenchStore((s) =>
    activeThreadId ? (s.streamingTurns[activeThreadId] ?? null) : null,
  );
  const composerDraft = useWorkbenchStore((s) =>
    s.composerDraft?.chatKey === chatKey ? s.composerDraft.text : null,
  );
  const setComposerDraft = useWorkbenchStore((s) => s.setComposerDraft);
  const cancelTurn = useWorkbenchStore((s) => s.cancelTurn);
  const queuedDrawings = useWorkbenchStore((s) => s.composerDrawings[chatKey] ?? NO_DRAWINGS);
  const setComposerDrawings = useWorkbenchStore((s) => s.setComposerDrawings);
  const addComposerDrawing = useWorkbenchStore((s) => s.addComposerDrawing);
  const addQueuedDrawing = (drawing: Drawing) => addComposerDrawing(drawing, chatKey);
  const attachedQuiz = useWorkbenchStore((s) => s.composerQuizzes[chatKey] ?? null);
  const setComposerQuiz = useWorkbenchStore((s) => s.setComposerQuiz);
  const waitingReports = useWorkbenchStore((s) => s.composerReports[chatKey] ?? NO_REPORTS);
  const setComposerReports = useWorkbenchStore((s) => s.setComposerReports);
  // What is on screen is asked again when a message goes out.
  const giveBackReports = useWorkbenchStore((s) => s.giveBackReports);
  const takeNews = useWorkbenchStore((s) => s.takeNews);
  const { items, isReady: itemsReady } = useOpenItemsData(projectId);
  // Nothing is said about an item that is gone, or whose plugin is off.
  const isThere = useCallback(
    // One from beside a passage is about no item.
    ({ itemId }: PluginReport) =>
      itemId === null || !itemsReady || items.some(({ id }) => id === itemId),
    [items, itemsReady],
  );
  const reports = useMemo(() => waitingReports.filter(isThere), [waitingReports, isThere]);
  // News goes along by itself, like a finished quiz: only what they sent here is in the box.
  const attachedReports = useMemo(() => reports.filter((report) => !isNews(report)), [reports]);
  const sentWith = useMemo<SentWith>(
    () => ({ quizRef: attachedQuiz?.ref ?? null, reports: attachedReports }),
    [attachedQuiz, attachedReports],
  );

  const queued = useWorkbenchStore((s) =>
    activeThreadId ? (s.queuedMessages[activeThreadId] ?? NO_QUEUE) : NO_QUEUE,
  );
  const setQueuedMessages = useWorkbenchStore((s) => s.setQueuedMessages);
  const attachments = useComposerAttachments({
    chatKey,
    threadId: activeThreadId,
    text: composerInput,
    onText: setComposerInput,
    captures,
    capturesReady,
    drawings: queuedDrawings,
    quiz: attachedQuiz,
    reports: attachedReports,
    queued,
    suggestion: composerDraft,
    onSuggested: (filled) => {
      if (filled) setFocusToken((n) => n + 1);
      setComposerDraft(null);
    },
  });

  const isFocusAsked = useWorkbenchStore((s) => s.composerFocus === chatKey);
  const focusComposer = useWorkbenchStore((s) => s.focusComposer);
  useEffect(() => {
    if (!isFocusAsked) return;
    focusComposer(null);
    setFocusToken((n) => n + 1);
  }, [isFocusAsked, focusComposer]);

  const { needsProviderSetup } = useEffectiveProvider();
  const { ai, choose: chooseAi } = useChatAi({ threadId: activeThreadId, projectId });
  const sendMessage = useSendMessageMutation();
  const saveDrawing = useSaveDrawingMutation();

  const sayRef = useRef<(said: Opener) => void>(() => {});
  const onStudyAid = useCallback((aid: Opener) => sayRef.current(aid), []);
  const studyAids = useStudyAids();
  const mentions = useMentionOptions(projectId);
  const commands = useChatCommands({
    studyAids,
    onStudyAid,
    hasImages: true,
    hasMentions: mentions.length > 0,
  });

  const threadError = useWorkbenchStore((s) =>
    activeThreadId ? (s.threadErrors[activeThreadId] ?? null) : null,
  );
  const { messages } = useThreadDetailData(activeThreadId);
  const last = messages.at(-1) ?? null;
  const replying = Boolean(sendingTurn || streamingTurn);
  const canSend = rpcReady && Boolean(projectId) && ai !== null;

  /** Sends a message now. When it can't be sent it is in the box again, with the error on the chat. */
  async function deliver(message: OutgoingMessage): Promise<void> {
    if (!projectId || !ai) return;
    const written = message.box ?? message.content;
    // One can still be on its way out of the chat, or back in.
    const takenOut = workbenchStore.getState().takenOutCaptures[chatKey] ?? [];
    let sentTo = chatKey;
    return attachments.sending(written, async () => {
      try {
        await sendMessage.mutateAsync({
          content: message.content,
          answerRef: message.answerRef,
          skillId: message.skillId,
          projectId,
          activeThreadId,
          ai,
          ...capturesToSend(written, [...captures, ...takenOut]),
          drawingIds: message.drawings.map((d) => d.id),
          activeView: resolveActiveView(projectId),
          quizRef: message.quiz?.ref,
          reports: message.reports,
          onThreadCreated: (createdThreadId) => {
            sentTo = createdThreadId;
            forgetDraftAi(projectId);
            onThreadCreated(createdThreadId);
          },
        });
      } catch {
        putBack(message, sentTo);
      }
    });
  }

  /** What was in the box for a message that could not be sent goes back in the box of its chat. */
  function putBack({ box, orInBox, drawings, quiz, reports }: OutgoingMessage, key: string) {
    giveBackReports(key, reports);
    const back = box || orInBox;
    if (!back) return;
    const { composerDrawings, composerTexts } = workbenchStore.getState();
    setComposerDrawings(key, [...drawings, ...(composerDrawings[key] ?? [])]);
    if (quiz) setComposerQuiz(key, quiz);
    setComposerText(key, joined(back, composerTexts[key] ?? ''));
  }

  // A question from the search palette goes out at once, with the page on screen. When it can't,
  // it waits in the composer.
  const newChatRequest = useWorkbenchStore((s) => s.newChatRequest);
  const takeNewChatRequest = useWorkbenchStore((s) => s.takeNewChatRequest);
  useEffect(() => {
    if (!newChatRequest || activeThreadId || !projectId) return;
    const question = takeNewChatRequest('ask', projectId)?.question;
    if (!question) return;
    setFocusToken((n) => n + 1);
    if (!canSend || replying) {
      setComposerInput(joined(composerInput, question));
      return;
    }
    send({ content: question, drawings: [], quiz: null, reports: [], orInBox: question });
    // `send` reads the latest props when it runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newChatRequest, activeThreadId, projectId, takeNewChatRequest]);

  /** The images, the quiz and what plugins said that stand in a text. */
  function attachedIn(text: string): Pick<OutgoingMessage, 'drawings' | 'quiz' | 'reports'> {
    const placed = attachmentKeysIn(text);
    return {
      drawings: queuedDrawings.filter((d) =>
        placed.has(attachmentKey({ kind: 'drawing', id: d.id })),
      ),
      quiz:
        attachedQuiz && placed.has(attachmentKey(quizAttachment(attachedQuiz.ref)))
          ? attachedQuiz
          : null,
      reports: attachedReports.filter(({ id }) =>
        placed.has(attachmentKey({ kind: 'report', id })),
      ),
    };
  }
  // A picture can be sent as it is; a passage needs a question.
  const hasMessage =
    Boolean(withoutAttachments(composerInput)) || attachedIn(composerInput).drawings.length > 0;

  /**
   * Sends it, or has it wait for its turn above the composer while the tutor is replying. What
   * plugins say is on screen goes along, as it is by now, and so does what happened: also with
   * something they picked, which is about that.
   */
  function send(said: OutgoingMessage): void {
    if (!projectId) return;
    const news = newsWaiting(chatKey, projectId).filter(isThere);
    const message = { ...said, reports: [...reportsOnScreen(projectId), ...news, ...said.reports] };
    const clear = () => {
      takeNews(news);
      if (!message.box) return;
      setComposerInput('');
      setComposerDrawings(chatKey, []);
      setComposerQuiz(chatKey, null);
      const left = workbenchStore.getState().composerReports[chatKey] ?? [];
      setComposerReports(chatKey, left.filter(isNews));
    };
    if (!replying) {
      void deliver(message);
      clear();
      return;
    }
    if (!activeThreadId) return;
    clear();
    const { content, drawings, quiz, skillId } = message;
    setQueuedMessages(activeThreadId, [
      ...queued,
      {
        id: crypto.randomUUID(),
        content,
        drawings,
        quiz,
        reports: message.reports,
        skillId,
        sendNow: false,
        activeView: resolveActiveView(projectId) ?? null,
      },
    ]);
  }

  function handleSubmit() {
    const content = composerInput.trim();
    if (!hasMessage || !canSend) return;
    const answered = replying ? undefined : withTicked?.(content);
    send({ content, ...answered, ...attachedIn(content), box: content });
  }

  /**
   * Says something the learner picked. What is attached goes along, as it is what they mean, unless
   * they have begun to write about it: then it stays with their words.
   */
  function say({ message, skillId }: Opener) {
    if (!projectId || !rpcReady) return;
    if (!ai) {
      void navigate({ ...settingsAt('ai'), search: (prev) => prev });
      return;
    }
    const text = attachments.text().trim();
    const box = withoutAttachments(text) ? '' : text;
    const content = box ? `${box} ${message}` : message;
    send({ content, ...attachedIn(box), skillId, box });
  }
  sayRef.current = say;
  const { quote } = attachments;
  useImperativeHandle(ref, () => ({ say: (said) => sayRef.current(said), quote }), [quote]);

  // A study aid picked in the search palette is made in a new chat, as if picked here. One picked for
  // a passage waits until that is in the box, and takes it along.
  const hasAttached = attachmentKeysIn(composerInput).size > 0;
  useEffect(() => {
    if (newChatRequest?.kind !== 'study_aid' || !projectId || !rpcReady) return;
    if (newChatRequest.threadId !== activeThreadId) return;
    if (newChatRequest.threadId && !hasAttached) return;
    const aid = takeNewChatRequest('study_aid', projectId);
    if (aid) sayRef.current(aid);
  }, [newChatRequest, activeThreadId, projectId, rpcReady, hasAttached, takeNewChatRequest]);

  const waiting = queued.filter(({ isGoing }) => !isGoing);
  const nextQueued = waiting[0] ?? null;
  const queueState = { replying, last, hasError: Boolean(threadError) };

  function sendQueuedNow(id: string) {
    if (!activeThreadId) return;
    const item = queued.find((q) => q.id === id);
    if (!item) return;
    setQueuedMessages(activeThreadId, [
      { ...item, sendNow: true },
      // The rest follow, one after each reply.
      ...queued.filter((q) => q.id !== id).map((q) => ({ ...q, held: false })),
    ]);
    if (streamingTurn) void cancelTurn(activeThreadId);
  }

  function editQueued(id: string) {
    if (!activeThreadId) return;
    const item = queued.find((q) => q.id === id);
    if (!item) return;
    setQueuedMessages(
      activeThreadId,
      queued.filter((q) => q.id !== id),
    );
    setComposerInput(joined(item.content, composerInput));
    if (item.drawings.length > 0) {
      setComposerDrawings(chatKey, [...item.drawings, ...queuedDrawings]);
    }
    if (item.quiz && !attachedQuiz) setComposerQuiz(chatKey, item.quiz);
    giveBackReports(chatKey, item.reports);
    setFocusToken((n) => n + 1);
  }

  return (
    <div data-message-box className="mx-auto w-full max-w-[39.5rem] p-3 pt-1">
      {needsProviderSetup ? (
        <div className="fairuz-on-amber mb-2 flex flex-wrap items-center justify-end gap-x-2 rounded-sheet bg-amber-50 p-1 ps-3 text-xs text-amber-950">
          <span className="flex-1 basis-44 py-1.5">
            <Trans>Connect an AI provider to start chatting.</Trans>
          </span>
          <Button onClick={() => void navigate({ ...settingsAt('ai'), search: (prev) => prev })}>
            <Trans>Open settings</Trans>
          </Button>
        </div>
      ) : null}

      {activeThreadId && waiting.length > 0 ? (
        <QueuedMessages
          messages={waiting}
          paused={isQueuePaused(queueState, nextQueued)}
          onSendNow={sendQueuedNow}
          onEdit={editQueued}
          onRemove={(id) => {
            const item = queued.find((q) => q.id === id);
            if (item) {
              attachments.discard(item.content);
              // It still happened, also when they were done with it.
              const past = item.reports.map((report) =>
                report.about === 'finished' ? { ...report, about: 'happened' as const } : report,
              );
              giveBackReports(chatKey, past.filter(isNews));
            }
            setQueuedMessages(
              activeThreadId,
              queued.filter((q) => q.id !== id),
            );
          }}
        />
      ) : null}

      <ComposerTokensProvider sent={sentWith} onPicture={onPicture}>
        <SmartComposer
          richText
          formatting={false}
          value={composerInput}
          onChange={attachments.change}
          attachmentsRef={attachments.fieldRef}
          onSubmit={handleSubmit}
          ariaLabel={
            activeThreadId
              ? t({ message: 'Reply', context: 'composer placeholder' })
              : t({ message: 'Ask', context: 'ask the tutor' })
          }
          mentions={mentions}
          slashCommands={commands}
          slashGroups={CHAT_SLASH_GROUPS}
          menuButton={t`Ask for or add something (or type /)`}
          iconSubmit
          focusToken={focusToken}
          submitOnEnter
          disabled={!rpcReady || !projectId || !ai}
          canSubmit={canSend && hasMessage && (Boolean(activeThreadId) || !replying)}
          submitLabel={replying ? t`Send after this reply` : t`Send`}
          isStreaming={Boolean(streamingTurn)}
          onCancelStreaming={() => {
            if (activeThreadId) void cancelTurn(activeThreadId);
          }}
          placeholder={
            connectionStatus === 'error'
              ? t`Server disconnected`
              : !rpcReady
                ? t`Connecting…`
                : !projectId
                  ? t`Open a project to ask…`
                  : needsProviderSetup
                    ? t`Connect an AI provider in Settings to chat`
                    : activeThreadId
                      ? t`Reply, or type / for more`
                      : t`Ask a question, or type / for more`
          }
          minRows={isFloating ? 1 : 2}
          isFloating={isFloating}
          maxHeightClass="max-h-[40vh]"
          footerRight={
            ai ? (
              <ModelSelector
                ai={ai}
                onChoose={chooseAi}
                disabled={!rpcReady || sendingTurn || Boolean(streamingTurn)}
              />
            ) : null
          }
          savingAttachment={saveDrawing.isPending}
          onAttachImage={async (res) => {
            if (!projectId) return;
            const saved = await saveDrawing.mutateAsync({
              projectId,
              kind: 'attachment',
              mimeType: res.mimeType,
              fileBase64: res.fileBase64,
              width: res.width,
              height: res.height,
            });
            addQueuedDrawing(saved);
          }}
        />
      </ComposerTokensProvider>
    </div>
  );
}
