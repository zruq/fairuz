import type {
  AnswerRef,
  AttachmentRef,
  Crop,
  Drew,
  MentionRef,
  NotePage,
  StepTarget,
  StepTargetKind,
  Thread,
  ThreadMessage,
} from '@fairuz/contracts';
import {
  type ProjectStart,
  answersToMessage,
  isCutOff,
  attachmentsAsWords,
  withoutItems,
  extractAttachmentRefs,
  isMentionKind,
  bringsResult,
  isUnspoken,
  quizOfPart,
  messageText,
  questionsAsked,
  quizAttachment,
  recipesGot,
  SAVE_QUIZ_TOOL,
  setupProposed,
  startsSuggested,
  standingProposal,
  SIDE_CHAT_TITLE,
} from '@fairuz/contracts';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  useAcceptSetupMutation,
  useAppendNodesToNotePageMutation,
  useArtifactsData,
  useCreateThreadMutation,
  useSetCapturePictureMutation,
  useEffectiveProvider,
  useAddToHighlightMutation,
  useNotePagesData,
  useProjectsData,
  useResourcesData,
  useThreadDetailData,
  useUnsentCaptures,
  useThreadsData,
  useRestartTurnMutation,
  useSendMessageMutation,
  type RestartTurnRequest,
  useSkillsData,
} from '../state/use-workbench-data.ts';
import { forgetDraftAi, useChatAi } from '../state/chat-ai.ts';
import {
  answersByReply,
  inlineQuestion,
  isShownInCard,
  onlyQuestion,
} from '../lib/question-answers.ts';
import { resolveActiveView } from '../state/active-view.ts';
import {
  clearQuestionDraft,
  getQuestionDraft,
  setQuestionDraft,
} from '../state/question-drafts.ts';
import { endMessageEdit, startMessageEdit, useMessageEdits } from '../state/message-edits.ts';
import { findRegeneratableReply, findUnansweredMessage } from '../lib/chat-restart.ts';
import { MessageEditor } from './chat/message-editor.tsx';
import { newChatKey, useWorkbenchStore, workbenchStore } from '../state/workbench-store.ts';
import { markdownToProseMirrorNodes } from './notes/note-markdown.ts';
import {
  hasItems,
  isOnePassage,
  itemAlone,
  type WaitingAttachment,
  withAllAttachments,
} from '../lib/composer-attachments.ts';
import { messageDisplayContent, threadDisplayTitle } from '../lib/default-titles.ts';
import { usePageNames } from '../lib/page-names.ts';
import { usePluginOffText } from '../plugins/use-plugins.ts';
import { useOpenItemsData, usePluginItemsData } from '../state/plugin-items.ts';
import { useReaderFocus } from '../state/reader-focus.ts';
import { MessageText } from './chat/message-text.tsx';
import {
  ChatItemsProvider,
  type ItemRef,
  reportName,
  useAttachmentNames,
} from './chat/tokens/chat-items.tsx';
import { MessageSteps, ReplySteps } from './chat/message-steps.tsx';
import { withoutCards } from './chat/step-rows.ts';
import { useLiveSteps } from './chat/use-live-steps.ts';
import { askedQuizIn, itemsIn } from './chat/use-quizzes-taken.ts';
import { AiPicker } from './ai/ai-picker.tsx';
import { QuestionReplies } from './chat/replies.tsx';
import { DrawnRows } from './chat/drawn-rows.tsx';
import { MarkedRows } from './chat/marked-rows.tsx';
import { ReplyText } from './chat/reply-text.tsx';
import { MergedTopics } from './chat/merged-topics.tsx';
import { AboutFileRows } from './chat/about-file-rows.tsx';
import { PurposeRow } from './chat/purpose-row.tsx';
import { RememberOffer } from './chat/remember-offer.tsx';
import { isTold, NewsLines, ResultLine } from './chat/result-line.tsx';
import { MadeItems, madeOf, SavedItems, WrittenNotes } from './chat/saved-items.tsx';
import { NewStarts, SetupCard } from './chat/setup-card.tsx';
import { TitleOffer } from './chat/title-offer.tsx';
import { useAnswerDraft } from './chat/use-answer-draft.ts';
import { ReplyActions } from './chat/reply-actions.tsx';
import { usePaneImageDrop } from './chat/use-pane-image-drop.ts';
import { ChatHeader } from './chat/chat-header.tsx';
import { type Mark, ScrollMarks } from './chat/scroll-marks.tsx';
import { SelectionBar } from './chat/selection-bar.tsx';
import { CHAT_LINES, topIn } from './chat/chat-lines.ts';
import { useLastSent } from './chat/last-sent.ts';
import { useChatPlace } from './chat/use-chat-place.ts';
import { type Plot, showQuoted, useCopyFromChat } from './chat/use-quotes.ts';
import { useReadingLine } from './chat/use-reading-line.ts';
import { useSlide } from './chat/use-slide.ts';
import { isContentEditableTarget } from './composer/composer-keys.ts';
import { useNoteTargets } from './notes/use-note-targets.ts';
import { artifactIcon } from './primitive-icons.ts';
import { toExchanges } from '../lib/exchanges.ts';
import { isMac } from '../lib/shortcuts.ts';
import { useShowMatch } from '../state/shown-match.ts';
import { useSetupLaterMutation } from '../state/setup-chat.ts';
import { useTopic } from '../state/use-topic.ts';
import { openersFor, type Topic } from '../lib/openers.ts';
import { type Look, LookingMark, Openers } from './chat/openers.tsx';
import { ITEM_MISSING_LABELS } from '../lib/labels.ts';
import { TutorComposer, type TutorComposerHandle } from './tutor-composer.tsx';
import { Button } from './ui/button.tsx';
import { ArrowDownIcon, RetryIcon } from './ui/icons.tsx';
import { useTabActions, useTabsOnScreen } from '../state/use-workbench-tabs.ts';
import { quizRefLabel } from './artifacts/quiz/quiz-logic.ts';
import { QuestionCard } from './chat/question-card.tsx';
import { useAnswerText } from './chat/questions/use-answer-text.ts';
import {
  activeTab,
  chatInUse,
  DRAFT_CHAT_ID,
  findTab,
  keysOnScreen,
  otherGroup,
  shownDocumentTab,
  tabsOnScreen,
  tabKey,
} from '../state/workbench-tabs.ts';
import { chatDisplayTitle, clampQuote } from '../lib/side-chat.ts';
import { type ReplySelection, useReplySelection } from './chat/use-reply-selection.ts';
import { SideChatOriginCard } from './chat/side-chat-origin.tsx';
import { PaneNotice } from './chat/pane-notice.tsx';
import { IncompleteBadge } from './incomplete-badge.tsx';
import { baseToolName, citedBySteps } from '../lib/tool-labels.ts';
import { useLayoutPreferences } from '../state/layout-preferences.ts';
import { ReadingEnd } from './guided/reading-in-chat.tsx';
import { isReadingOn, useReadingOfChat } from './guided/use-guided-reading.ts';
import { ChatOffers, TickedOff } from './guide/chat-offers.tsx';
import { TurnFailure } from './chat/turn-failure.tsx';
import { useNewChat } from './chat/use-new-chat.ts';
import { useWorkOfChat } from './guide/use-work.ts';
import { WorkShelf } from './guide/work-guide.tsx';
import { RichMarkdown } from './rich-markdown.tsx';
import { TUTOR_REPLY, TutorSign } from './chat/tutor-sign.tsx';
import { UserMessageActions } from './chat/user-message-actions.tsx';
import { Opening } from './ui/opening.tsx';
import './chat/chat.css';

interface TutorPaneProps {
  placement?: 'side' | 'tab';
  /** Undefined for a new chat. */
  threadId: string | undefined;
}

/** One chat, or what is in its tab while it is not there. */
export const TutorPane = memo(function TutorPane(props: TutorPaneProps) {
  const { threadId } = props;
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { threads, isReady } = useThreadsData(projectId);
  const isThere = threadId === undefined || threads.some((thread) => thread.id === threadId);
  if (props.placement !== 'tab' || isThere) return <ChatPane {...props} />;
  return <NoChat threadId={threadId} isGone={isReady} />;
});

function NoChat({ threadId, isGone }: { threadId: string; isGone: boolean }) {
  const tabActions = useTabActions();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-xs text-stone-600">
        {isGone ? <Trans>This chat was deleted.</Trans> : <Opening />}
      </p>
      {isGone ? (
        <Button
          variant="secondary"
          onClick={() => tabActions.close(tabKey({ kind: 'chat', id: threadId }), { forget: true })}
        >
          <Trans>Close tab</Trans>
        </Button>
      ) : null}
    </div>
  );
}

/**
 * One chat. Beside the reader (`side`) it is a narrow column with a row over it; in a Center Stage
 * tab it is a page of its own, with larger text, marks to find one's way by, and the message
 * box over the text. Two chats can be on screen and replying at once; each keeps its own
 * composer, turn and errors.
 */
function ChatPane({ placement = 'side', threadId }: TutorPaneProps) {
  const isFull = placement === 'tab';
  const { t } = useLingui();
  const pages = usePageNames();
  const navigate = useNavigate();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const chatKey = threadId ?? newChatKey(projectId);
  const projectTabs = useTabsOnScreen();
  const tabActions = useTabActions();
  const [missingItemNotice, setMissingItemNotice] = useState<string | null>(null);
  /** False only when the item's list has loaded and it is not there (deleted, or never was). */
  const itemExists = (kind: StepTargetKind, id: string): boolean => {
    switch (kind) {
      case 'pdf':
        return !resourcesReady || resources.some((r) => r.id === id);
      case 'plugin_item':
        return !itemsReady || items.some((item) => item.id === id);
      case 'note':
        return !notePagesReady || notePages.some((n) => n.id === id);
      case 'artifact':
        return !artifactsReady || artifacts.some((a) => a.id === id);
      case 'chat':
        return !threadsReady || threads.some((thread) => thread.id === id);
    }
  };
  const openItem = (kind: StepTargetKind, id: string, page?: number) => {
    if (!itemExists(kind, id)) {
      const kept = kind === 'plugin_item' && allItems.find((item) => item.id === id);
      setMissingItemNotice((kept && offText(kept)) || t(ITEM_MISSING_LABELS[kind]));
      return;
    }
    setMissingItemNotice(null);
    holdPlace();
    // A chat goes where one that is picked from the list does.
    tabActions.open(
      { kind, id },
      kind === 'chat' ? {} : page ? { keep: true, page } : { keep: true },
    );
  };
  /** An item's name on screen, for the steps that say what the tutor opened. */
  const itemTitle = ({ kind, id }: StepTarget): string | undefined => {
    switch (kind) {
      case 'pdf':
        return resources.find((r) => r.id === id)?.title;
      case 'plugin_item':
        return allItems.find((item) => item.id === id)?.title;
      case 'note':
        return notePages.find((n) => n.id === id)?.title;
      case 'artifact':
        return artifacts.find((a) => a.id === id)?.title;
      case 'chat': {
        const chat = threads.find((thread) => thread.id === id);
        return chat && chatDisplayTitle(chat);
      }
    }
  };
  const openMention = (ref: MentionRef) => openItem(ref.kind, ref.id);
  /** Like a click in the sidebar: in passing, with this chat staying where it is. */
  const openSavedItem = (artifactId: string) => {
    holdPlace();
    void navigate({ to: '/artifact', search: (prev) => ({ ...prev, artifactId }) });
  };
  /** `turnId`: the reply it is from, whose other drawings on that page stay beside it. */
  const openStepTarget = (target: StepTarget, turnId?: string) => {
    const shows = target.passage ?? target.drawing;
    if (shows && itemExists(target.kind, target.id)) showItem(target, turnId);
    openItem(target.kind, target.id, target.page);
  };
  const showDrawingOf =
    (turnId: string | null) =>
    ({ resourceId, pageNum, drawingId }: Drew) => {
      const target = { kind: 'pdf', id: resourceId, page: pageNum, drawing: drawingId } as const;
      openStepTarget(target, turnId ?? undefined);
    };
  /** Opens the file at a passage that a reply marked, with what can be done with it. */
  const showMark = ({ id, resourceId, pageNum }: Crop) => {
    if (itemExists('pdf', resourceId)) openCrop(id);
    openItem('pdf', resourceId, pageNum);
  };
  const { keep: keepTab } = tabActions;
  const chatRef = { kind: 'chat' as const, id: threadId ?? DRAFT_CHAT_ID };
  /**
   * Shows another chat (`undefined`: a new one) where this pane is: in this tab, or in the panel.
   * Chats elsewhere keep running.
   */
  const showChat = (nextThreadId: string | undefined, replace = false) => {
    const ref = { kind: 'chat' as const, id: nextThreadId ?? DRAFT_CHAT_ID };
    if (placement === 'tab') {
      tabActions.showChatInTab(tabKey(chatRef), ref, replace);
      return;
    }
    tabActions.showChatInPanel(ref, replace);
  };

  const paneDrop = usePaneImageDrop(projectId ?? null, chatKey);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const footRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [footRoom, setFootRoom] = useState(0);
  useLayoutEffect(() => {
    const foot = footRef.current;
    if (!foot) return;
    setFootRoom(foot.offsetHeight);
    const observer = new ResizeObserver(() => setFootRoom(foot.offsetHeight));
    observer.observe(foot);
    return () => observer.disconnect();
  }, []);
  const [replySelection, clearReplySelection] = useReplySelection(
    timelineRef,
    Boolean(threadId && projectId),
  );

  const rpcReady = useWorkbenchStore(
    (s) => s.rpcClient !== null && s.connection.status === 'connected',
  );
  const streamingTurn = useWorkbenchStore((s) =>
    threadId ? (s.streamingTurns[threadId] ?? null) : null,
  );
  const threadErrors = useWorkbenchStore((s) => s.threadErrors);
  const dismissThreadError = useWorkbenchStore((s) => s.dismissThreadError);
  const setComposerDraft = useWorkbenchStore((s) => s.setComposerDraft);
  const sendingThisChat = useWorkbenchStore((s) => Boolean(s.sendingChats[chatKey]));
  const { needsProviderSetup } = useEffectiveProvider();
  const { ai } = useChatAi({ threadId, projectId });
  const restartTurn = useRestartTurnMutation();
  const sendMessage = useSendMessageMutation();
  const editing = useMessageEdits((s) => (threadId ? s[threadId]?.messageId : undefined));

  const { resources, isReady: resourcesReady } = useResourcesData(projectId);
  const { artifacts, isReady: artifactsReady } = useArtifactsData(projectId);
  const { notePages, isReady: notePagesReady } = useNotePagesData(projectId);
  const { items: allItems } = usePluginItemsData(projectId);
  const { items, isReady: itemsReady } = useOpenItemsData(projectId);
  const offText = usePluginOffText();
  const { threads, isReady: threadsReady } = useThreadsData(projectId);
  const {
    threadDetail,
    messages: activeMessages,
    captures: activeCaptures,
  } = useThreadDetailData(threadId);
  // Another window can have taken the message out of the chat.
  const editingMessageId = activeMessages.find(({ id }) => id === editing)?.id ?? null;
  const startEdit = ({ threadId, id, answerRef }: ThreadMessage) => {
    // Its card begins with what was sent.
    if (answerRef) clearQuestionDraft(answerRef.messageId);
    startMessageEdit(threadId, id);
  };
  const endEdit = ({ threadId, answerRef }: ThreadMessage) => {
    if (answerRef) clearQuestionDraft(answerRef.messageId);
    endMessageEdit(threadId);
  };

  const createThread = useCreateThreadMutation();
  const acceptSetup = useAcceptSetupMutation();
  const { projects } = useProjectsData();
  const project = projects.find((p) => p.id === projectId) ?? null;

  const activeThread = threads.find((t) => t.id === threadId) ?? null;
  const questionPdf = activeMessages.findLast((m) => m.role === 'user')?.citedResourceId ?? null;
  const work = useWorkOfChat(threadId);
  const guided = useReadingOfChat(threadId);
  /** It goes before what is worked on here that it is part of, until it is read. */
  const isGuided = isReadingOn(guided);
  const parentThread = activeThread?.parentThreadId
    ? (threads.find((t) => t.id === activeThread.parentThreadId) ?? null)
    : null;
  const { messages: parentMessages } = useThreadDetailData(
    activeThread?.parentThreadId ?? undefined,
  );
  const quotedMessage = parentMessages.find((m) => m.id === activeThread?.parentMessageId);
  const isSideChat = Boolean(activeThread?.parentMessageId);
  const isParentShown =
    parentThread !== null &&
    keysOnScreen(projectTabs).includes(tabKey({ kind: 'chat', id: parentThread.id }));
  const [sideChatError, setSideChatError] = useState<string | null>(null);

  /**
   * Opens a chat that goes with this one: next to it, unless what is read is there. Then it takes
   * its place, and so it does beside the reader.
   */
  function openChatBeside(id: string) {
    const own = isFull ? findTab(projectTabs, tabKey(chatRef)) : null;
    if (!own) {
      showChat(id);
      return;
    }
    const other = otherGroup(own.group);
    const next = activeTab(projectTabs.groups[other]);
    const isReading = next !== null && next.kind !== 'chat';
    tabActions.open({ kind: 'chat', id }, { keep: true, group: isReading ? own.group : other });
  }

  /**
   * Starts a side chat about a tutor reply (and the passage selected in it). It inherits this
   * conversation up to that reply; this chat is left as it is.
   */
  async function startSideChat(messageId: string, quote: string | null) {
    if (!projectId || !threadId || createThread.isPending) return;
    setSideChatError(null);
    try {
      const created = await createThread.mutateAsync({
        projectId,
        title: SIDE_CHAT_TITLE,
        sideChat: { parentThreadId: threadId, parentMessageId: messageId, quote },
      });
      clearReplySelection();
      // In use from here on, not only looked at.
      if (isFull) keepTab(tabKey(chatRef));
      openChatBeside(created.id);
      // Put the caret in the side chat's composer, ready for the question.
      setComposerDraft('', created.id);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      setSideChatError(t`Could not open a side chat: ${reason}`);
    }
  }
  const artifactsById = useMemo(() => new Map(artifacts.map((art) => [art.id, art])), [artifacts]);
  const quizzesAmong = useCallback(
    (ids: readonly string[]) =>
      // Of a reply that made nothing, that is known at once.
      artifactsReady || ids.length === 0
        ? [...new Set(ids)].filter((id) => artifactsById.get(id)?.primitive === 'assessment')
        : null,
    [artifactsById, artifactsReady],
  );
  const workQuizId = work && quizOfPart(work.part, work.place);
  const chatQuizIds = useMemo(
    () =>
      quizzesAmong([
        ...itemsIn([...parentMessages, ...activeMessages]),
        ...tabsOnScreen(projectTabs).map(({ id }) => id),
        ...(workQuizId ? [workQuizId] : []),
      ]),
    [quizzesAmong, parentMessages, activeMessages, projectTabs, workQuizId],
  );
  const capturesById = useMemo(
    () => new Map(activeCaptures.map((cap) => [cap.id, cap])),
    [activeCaptures],
  );
  // A chat about a highlight can save replies to that highlight's attached note page.
  const anchorCrop =
    activeThread?.scope === 'anchor'
      ? (activeCaptures.find(
          (cap) =>
            cap.resourceId === activeThread.resourceId && cap.pageNum === activeThread.pageNum,
        ) ?? null)
      : null;
  const anchorPage = anchorCrop ? pages.name(anchorCrop.resourceId, anchorCrop.pageNum) : '';
  const anchorNote = anchorCrop
    ? (notePages.find((n) => n.anchor?.cropId === anchorCrop.id) ?? null)
    : null;
  const addToHighlight = useAddToHighlightMutation();
  const appendToNotePage = useAppendNodesToNotePageMutation();
  const openCrop = useReaderFocus((s) => s.openCrop);
  const openComment = useReaderFocus((s) => s.openComment);
  const showItem = useReaderFocus((s) => s.showItem);
  const showSource = useReaderFocus((s) => s.showSource);
  const [noteSavedFor, setNoteSavedFor] = useState<ReadonlySet<string>>(new Set());

  async function saveReplyAsNote({ id: messageId, content, citedResourceId }: ThreadMessage) {
    if (!anchorCrop) return;
    const nodes = markdownToProseMirrorNodes(content, {
      defaultResourceId: citedResourceId ?? anchorCrop.resourceId,
    });
    if (nodes.length === 0) return;
    if (anchorNote) {
      await appendToNotePage.mutateAsync({
        notePage: anchorNote,
        nodes,
        notice: t`Reply saved.`,
      });
    } else {
      await addToHighlight.mutateAsync({ cropId: anchorCrop.id, nodes, notice: t`Reply saved.` });
    }
    setNoteSavedFor((prev) => new Set(prev).add(messageId));
  }

  /** Opens it beside its passage. */
  function showComment({ cropId, resourceId, pageNum }: NonNullable<NotePage['anchor']>) {
    openComment(cropId);
    void navigate({ to: '/', search: (prev) => ({ ...prev, resourceId, page: pageNum }) });
  }

  const setCapturePicture = useSetCapturePictureMutation();
  const changePicture = setCapturePicture.mutate;
  const pictureSwitch = useCallback(
    (crop: Crop) =>
      // A message that already has it keeps showing what went out.
      threadId && !activeMessages.some((m) => m.captureIds.includes(crop.id))
        ? (picture: boolean) => changePicture({ crop, threadId, picture })
        : undefined,
    [threadId, activeMessages, changePicture],
  );

  const unsentCaptures = useUnsentCaptures(threadId);

  /** The line that was clicked, such as a page number. */
  const clicked = useRef<Element | null>(null);
  /** It stays under the pointer while something opens beside the chat. */
  function holdPlace() {
    if (clicked.current) holdClicked(clicked.current);
  }
  function handleJumpToPage(pageNum: number, resourceId?: string) {
    holdPlace();
    void navigate({
      to: '/',
      search: (prev) => ({
        ...prev,
        resourceId: resourceId ?? prev.resourceId,
        page: pageNum,
      }),
    });
  }

  /** A chat picked from the list over this one. */
  function selectThread(thread: Thread | undefined) {
    const isOnScreen =
      thread && keysOnScreen(projectTabs).includes(tabKey({ kind: 'chat', id: thread.id }));
    if (thread?.scope !== 'anchor' || !thread.resourceId || isOnScreen) {
      showChat(thread?.id);
      return;
    }
    const { id, resourceId, pageNum } = thread;
    void navigate({
      to: '/',
      search: (prev) => ({
        ...prev,
        threadId: id,
        draftThread: false,
        resourceId,
        page: pageNum ?? prev.page,
      }),
    });
  }

  /** Shows on its page what a message is about, for as long as it takes to find it. */
  function openCapture(cap: Crop) {
    holdPlace();
    if (itemExists('pdf', cap.resourceId)) {
      showSource(cap.resourceId, cap.pageNum, { spot: cap.spot });
    }
    void navigate({
      to: '/',
      search: (prev) => ({
        ...prev,
        resourceId: cap.resourceId,
        page: cap.pageNum,
      }),
    });
  }

  function openChatItem(ref: ItemRef, crop: Crop | null) {
    if (crop) openCapture(crop);
    else if (ref.kind === 'quote') {
      if (notePages.some(({ id }) => id === ref.id)) openItem('note', ref.id);
      else showQuote(ref);
    } else if (ref.kind === 'quiz') openItem('artifact', ref.id);
    else if (isMentionKind(ref.kind)) openItem(ref.kind, ref.id);
  }

  const attachmentNames = useAttachmentNames();
  /** What went out with a message, by name. */
  function attachedTo(message: ThreadMessage): WaitingAttachment[] {
    const { quizRef } = message;
    const quiz = quizRef ? artifactsById.get(quizRef.artifactId) : undefined;
    return [
      ...message.captureIds.flatMap((id): WaitingAttachment[] => {
        const crop = capturesById.get(id);
        return crop ? [{ ref: { kind: 'capture', id }, label: attachmentNames.capture(crop) }] : [];
      }),
      ...message.drawingIds.map((id): WaitingAttachment => ({
        ref: { kind: 'drawing', id },
        label: attachmentNames.image(),
      })),
      ...(quizRef
        ? [
            {
              ref: quizAttachment(quizRef),
              label:
                quiz?.primitive === 'assessment'
                  ? quizRefLabel(quiz.title, quiz.payload.items, quizRef.itemId)
                  : t`Deleted quiz`,
            },
          ]
        : []),
      // The rest has a line of its own above it.
      ...message.reports
        .filter((report) => !isTold(report))
        .map((report): WaitingAttachment => ({
          ref: { kind: 'report', id: report.id },
          label: reportName(report),
        })),
    ];
  }

  const activeThreadError = threadId ? threadErrors[threadId] : undefined;
  // Retry, edit & resend, and regenerate re-run a turn in this chat, so it must be idle.
  const chatBusy = Boolean(streamingTurn) || sendingThisChat;
  const canRestart = Boolean(threadId && projectId && ai && rpcReady) && !chatBusy;
  const unansweredMessage = findUnansweredMessage(activeMessages);
  const regeneratableReply = findRegeneratableReply(activeMessages);
  function restart(request: RestartTurnRequest) {
    if (!projectId || !ai || !canRestart) return;
    restartTurn.mutate(
      { ...request, projectId, ai },
      // A failed resend keeps the edit open; the error shows in the chat.
      { onSuccess: () => endMessageEdit(request.threadId) },
    );
  }
  const answerText = useAnswerText();
  const newChat = useNewChat();
  const cardAnswers = useMemo(() => answersByReply(activeMessages), [activeMessages]);
  const lastLearnerMessageId = activeMessages.findLast(
    (m) => m.role === 'user' && (!isUnspoken(m) || bringsResult(m)),
  )?.id;
  const isAnswer = ({ id, answerRef }: ThreadMessage) =>
    answerRef !== null && cardAnswers.get(answerRef.messageId)?.id === id;

  /** Sends the answers to a reply's questions as the next message, or resends changed ones. */
  function answerQuestions(reply: ThreadMessage, answers: AnswerRef['answers']) {
    if (!projectId || !threadId || !ai || !canRestart) return;
    const content = answersToMessage(questionsAsked(reply.steps), answers, answerText);
    const answerRef = { messageId: reply.id, answers };
    const previous = cardAnswers.get(reply.id);
    if (previous) {
      restart({ kind: 'edit', threadId, messageId: previous.id, content, answerRef });
      return;
    }
    sendMessage.mutate(
      {
        content,
        projectId,
        activeThreadId: threadId,
        ai,
        activeView: resolveActiveView(projectId),
        answerRef,
        heldCaptureIds: unsentCaptures.map((crop) => crop.id),
        onThreadCreated: () => {},
      },
      { onSuccess: () => clearQuestionDraft(reply.id) },
    );
  }

  /** Sends a message that the learner picked instead of writing it. */
  function sendPicked(content: string) {
    if (!projectId || !ai || !rpcReady || chatBusy) return;
    sendMessage.mutate({
      content,
      projectId,
      activeThreadId: threadId,
      ai,
      activeView: resolveActiveView(projectId),
      heldCaptureIds: unsentCaptures.map((crop) => crop.id),
      onThreadCreated: (createdThreadId) => {
        forgetDraftAi(projectId);
        showChat(createdThreadId, true);
      },
    });
  }

  /** What comes next in a new project has the file and page it begins on beside it. */
  function openBeginning({ resourceId, page }: Pick<ProjectStart, 'resourceId' | 'page'>) {
    const file = resources.find(({ id }) => id === resourceId);
    if (file) openItem('pdf', file.id, Math.min(page ?? 1, file.pageCount));
  }
  function beginWith(start: ProjectStart) {
    openBeginning(start);
    newChat.start(start.message, { skillId: start.skillId ?? undefined });
  }

  function renderSetup(reply: ThreadMessage) {
    const proposal = setupProposed(reply.steps);
    if (!proposal || !projectId) return null;
    return (
      <SetupCard
        replyId={reply.id}
        proposal={proposal}
        messages={activeMessages}
        project={project}
        resources={resources}
        isLast={reply.id === standingProposal(activeMessages, project?.setupReplyId)?.reply.id}
        disabled={!canRestart || acceptSetup.isPending}
        onAccept={(setup, start) =>
          acceptSetup.mutate(
            { projectId, replyId: reply.id, ...setup },
            { onSuccess: () => start && beginWith(start) },
          )
        }
        // What comes next gets a chat of its own.
        onStart={beginWith}
      />
    );
  }

  // The last word of the chat, while it waits for an answer to its one question.
  const lastMessage = activeMessages.at(-1);
  const answering = useAnswerDraft(
    lastMessage?.role === 'assistant' && !chatBusy ? lastMessage : null,
  );
  /** Whether a reply's question is part of the conversation, and not on a card at the moment. */
  function asksInline(reply: ThreadMessage): boolean {
    const answer = cardAnswers.get(reply.id);
    if (answer && editingMessageId === answer.id) return false;
    return reply === lastMessage
      ? inlineQuestion(reply.steps) !== null
      : onlyQuestion(reply.steps) !== null;
  }

  function renderReplies(reply: ThreadMessage) {
    if (!answering || reply !== lastMessage || editingMessageId) return null;
    return (
      <div className="space-y-2 pt-1">
        <QuestionReplies
          question={answering.question}
          draft={answering.draft}
          disabled={!canRestart}
          onDraft={answering.change}
          onAnswer={(draft) => {
            answering.change(draft);
            answerQuestions(reply, answering.with(draft).answers);
          }}
        />
        {answering.hasPicked ? (
          <Button
            variant="primary"
            disabled={!canRestart}
            onClick={() => answerQuestions(reply, answering.with(answering.draft).answers)}
          >
            {t({ message: 'Send', context: 'answers to the tutor’s questions' })}
          </Button>
        ) : null}
      </div>
    );
  }

  function renderQuestions(reply: ThreadMessage, index: number) {
    const questions = questionsAsked(reply.steps);
    if (questions.length === 0) return null;
    const answer = cardAnswers.get(reply.id);
    if (asksInline(reply)) {
      const isOpen = !activeMessages.slice(index + 1).some((m) => m.role === 'user');
      return (
        <div
          className={
            isOpen && !(answering?.asksDay && reply === lastMessage)
              ? 'font-semibold text-stone-950'
              : undefined
          }
        >
          <RichMarkdown content={questions[0]?.question ?? ''} />
        </div>
      );
    }
    const changing = answer !== undefined && editingMessageId === answer.id;
    const open = changing || !activeMessages.slice(index + 1).some((m) => m.role === 'user');
    return (
      // An answer shown only here is what a search result for it points at.
      <div data-message-id={answer && isShownInCard(answer, cardAnswers) ? answer.id : undefined}>
        <QuestionCard
          questions={questions}
          answers={answer?.answerRef?.answers ?? null}
          unsent={open ? getQuestionDraft(reply.id) : null}
          open={open}
          disabled={!canRestart}
          onAnswer={(answers) => answerQuestions(reply, answers)}
          onDraft={(answers) => setQuestionDraft(reply.threadId, reply.id, answers)}
          // Only the latest answer: changing an older one would drop the conversation after it.
          onChange={
            answer && answer.id === lastLearnerMessageId ? () => startEdit(answer) : undefined
          }
          onCancelChange={changing ? () => endEdit(answer) : undefined}
        />
      </div>
    );
  }

  // The latest finished reply keeps its actions visible; older ones show them on hover.
  const latestReplyId = streamingTurn
    ? null
    : ([...activeMessages].reverse().find((m) => m.role === 'assistant')?.id ?? null);
  const activeStreamingTurn = streamingTurn;
  // Asking something in a chat tab opened in passing keeps the tab open.
  const turnRunning = activeStreamingTurn !== null;
  useEffect(() => {
    if (placement === 'tab' && turnRunning && threadId) keepTab(`chat:${threadId}`);
  }, [placement, turnRunning, threadId, keepTab]);
  // In the chat of a plan item the tutor speaks first.
  const isUnused =
    projectId !== undefined &&
    // Not one that is still coming in.
    (threadId === undefined || threadDetail !== null) &&
    activeMessages.length === 0 &&
    !activeStreamingTurn &&
    !work;
  const isWriting = useWorkbenchStore((s) => Boolean(withoutItems(s.composerTexts[chatKey] ?? '')));
  const hasAttached = useWorkbenchStore((s) => hasItems(s.composerTexts[chatKey] ?? ''));
  const isAboutPassage = useWorkbenchStore((s) => isOnePassage(s.composerTexts[chatKey] ?? ''));
  /** What the message will be about, when it is one whole thing of the project. */
  const aboutKey = useWorkbenchStore((s) => itemAlone(s.composerTexts[chatKey] ?? ''));
  const shownTopic = useTopic(isUnused ? projectId : undefined, projectTabs, aboutKey);
  const topic: Topic = isSideChat
    ? { kind: 'reply' }
    : hasAttached && (aboutKey === null || shownTopic.kind === 'none')
      ? { kind: isAboutPassage ? 'passage' : 'attached' }
      : shownTopic;
  const composer = useRef<TutorComposerHandle>(null);
  // It was made without a tutor, or its setup was skipped. After a first chat it is no longer new.
  const isNotSetUp =
    project?.setupReplyId === null &&
    project.purpose === '' &&
    threadsReady &&
    threads.length === 0;
  const setUpLater = useSetupLaterMutation();
  /** Nobody answers yet, and here is where that is noticed. */
  const asksForAi =
    isUnused &&
    needsProviderSetup &&
    !isSideChat &&
    // What is on its way to the tutor stays in sight.
    !isWriting &&
    !hasAttached &&
    unsentCaptures.length === 0;
  /** The side its document is on: this chat is after it, unless they are two tabs side by side. */
  function lookAt(): Look {
    const viewed = shownDocumentTab(projectTabs);
    if (!viewed) return 'ahead';
    if (placement === 'side') return 'start';
    const groupOf = (key: string) => findTab(projectTabs, key)?.group ?? 0;
    return groupOf(tabKey(viewed)) < groupOf(tabKey(chatRef)) ? 'start' : 'end';
  }
  const { liveSteps, permissionNotes, recipes } = useLiveSteps(activeStreamingTurn ?? undefined);
  // Whether a quiz comes of what it looks up now can't be known. In a chat that has to do with one, it
  // is told once the reply is there.
  const { skills } = useSkillsData();
  const isAboutQuizzes =
    (chatQuizIds?.length ?? 0) > 0 ||
    baseToolName(activeStreamingTurn?.writing ?? '') === SAVE_QUIZ_TOOL ||
    [
      ...recipes,
      ...activeMessages.flatMap(({ skillId, steps }) => [skillId, ...recipesGot(steps)]),
    ].some((id) =>
      skills.some(
        ({ frontmatter }) => frontmatter.id === id && frontmatter.primitive === 'assessment',
      ),
    );

  // The learner's place in the text, and what they sent here last, which has the page for its reply.
  const exchanges = useMemo(() => toExchanges(activeMessages), [activeMessages]);
  const isWaiting =
    chatBusy && (activeStreamingTurn !== null || activeMessages.at(-1)?.role === 'user');
  const askedNow = isWaiting ? (exchanges.at(-1)?.id ?? null) : null;
  const lastSent = useLastSent((s) => s[chatKey]) ?? null;
  const sentId = lastSent?.id ?? null;

  // On a page of its own the text goes on under the message box, and ends above it.
  const textRoom = isFull ? footRoom : 0;
  const reading = useReadingLine(timelineRef, textRoom);
  const { update: updateReading, setGoneTo } = reading;
  const { goTo, goToEnd, holdClicked, holdHere, release, showAt, wasKnown } = useChatPlace({
    chatKey,
    scroller: timelineRef,
    isSent: sentId !== null,
    footRoom: textRoom,
    onMoved: updateReading,
  });
  const noteSent = useEffectEvent((id: string) => {
    // One that waited for its turn takes nobody along who still has text before them.
    const hasWaited = workbenchStore.getState().sentAfterWait[chatKey] === true;
    useLastSent.setState({ [chatKey]: { id, goes: !hasWaited || !reading.hasMore } });
  });
  useEffect(() => {
    if (askedNow) noteSent(askedNow);
  }, [chatKey, askedNow]);
  useEffect(() => updateReading(), [updateReading, exchanges, activeStreamingTurn?.text]);
  useShowMatch({ kind: 'chat', id: threadId }, timelineRef, release, holdHere);

  const exchangeOf = (id: string) =>
    timelineRef.current?.querySelector(`[data-exchange="${CSS.escape(id)}"]`) ?? null;
  /** Opened while a reply was being written, which goes on where they were. */
  const openedBusy = useRef({ chatKey, isBusy: chatBusy });
  if (openedBusy.current.chatKey !== chatKey) openedBusy.current = { chatKey, isBusy: chatBusy };
  if (!chatBusy) openedBusy.current.isBusy = false;
  const goToSent = useEffectEvent((id: string) => {
    useLastSent.setState({ [chatKey]: { id, goes: false } });
    const { isBusy } = openedBusy.current;
    if (isBusy && wasKnown) return;
    const exchange = exchangeOf(id);
    if (exchange) setGoneTo(id, goTo(exchange, !isBusy));
  });
  useEffect(() => {
    if (lastSent?.goes) goToSent(lastSent.id);
  }, [lastSent]);

  /** What this chat works on is what it is about, and nothing that it made. */
  const ownItemId = work?.source.id;
  const madeHere = useMemo(() => items.filter(({ id }) => id !== ownItemId), [items, ownItemId]);
  /** The question of the learner's an exchange begins with, if it shows as one. */
  const marks = useMemo(
    () =>
      exchanges.flatMap(({ id, messages: [asked, ...replies] }): Mark[] => {
        if (asked?.role !== 'user' || isUnspoken(asked) || isShownInCard(asked, cardAnswers)) {
          return [];
        }
        const [made] = replies.flatMap(({ artifactIds, steps }) => [
          ...artifactIds
            .flatMap((artifactId) => artifactsById.get(artifactId) ?? [])
            .map((artifact) => ({ title: artifact.title, icon: artifactIcon(artifact) })),
          ...madeOf(steps, madeHere).map(({ item, kind }) => ({
            title: item.title,
            icon: kind.icon,
          })),
        ]);
        return [
          {
            id,
            asked,
            reply: replies.find((reply) => reply.role === 'assistant') ?? null,
            made: made ?? null,
          },
        ];
      }),
    [exchanges, cardAnswers, artifactsById, madeHere],
  );
  // One without a mark of its own, such as an answer on a card, belongs to the one before it.
  const readAt = exchanges.findIndex(({ id }) => id === reading.current);
  const markAt = marks.findLastIndex(
    (mark) => exchanges.findIndex(({ id }) => id === mark.id) <= readAt,
  );

  const goToMark = useCallback(
    (id: string) => {
      const exchange = timelineRef.current?.querySelector(`[data-exchange="${CSS.escape(id)}"]`);
      if (exchange) setGoneTo(id, goTo(exchange));
    },
    [goTo, setGoneTo],
  );
  const isInUse = chatInUse(projectTabs).id === chatRef.id;
  const stepThrough = useEffectEvent((step: 1 | -1) => {
    const scroller = timelineRef.current;
    const mark = marks[markAt];
    const here = mark && exchangeOf(mark.id);
    // Back goes to the start of what is being read first.
    const isInside = scroller && here && topIn(scroller, here) < 0;
    const to = marks[step < 0 && isInside ? markAt : markAt + step];
    if (to) goToMark(to.id);
  });
  useEffect(() => {
    if (!isInUse) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const step = questionStep(e);
      if (!step) return;
      e.preventDefault();
      stepThrough(step);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isInUse]);

  const isNewPage = isFull && isUnused;
  useSlide(columnRef, 'x');
  // From the middle of the page to its foot with the first message. Beside what is read it is there
  // already.
  useSlide(footRef, 'y', isFull && chatBusy && !isNewPage ? 'begun' : 'still');

  function showQuote({ id, itemId, text }: AttachmentRef) {
    const reply = timelineRef.current?.querySelector(`[data-reply-id="${CSS.escape(id)}"]`);
    if (!reply || !text) return;
    showAt(showQuoted(reply, text, itemId) ?? reply);
  }

  const messageIds = useMemo(() => new Set(activeMessages.map(({ id }) => id)), [activeMessages]);
  const hasMessage = useCallback((id: string) => messageIds.has(id), [messageIds]);
  const noteTargets = useNoteTargets(projectId);
  const { copyQuote, copyPlot } = useCopyFromChat(projectId);
  const [copiedTo, setCopiedTo] = useState<string | null>(null);
  async function sayWhere(copying: Promise<NotePage | null>) {
    setCopyError(null);
    setCopiedTo(null);
    try {
      setCopiedTo((await copying)?.title ?? null);
    } catch {
      setCopyError(t`Could not copy this to a note.`);
    }
  }
  function copyToNote({ messageId, markdown }: ReplySelection, target: NotePage | null) {
    const reply = activeMessages.find((m) => m.id === messageId);
    if (!activeThread || !reply) return;
    clearReplySelection();
    void sayWhere(copyQuote(markdown, activeThread, reply.citedResourceId, target));
  }
  const plotNotes = activeThread && {
    targets: noteTargets,
    onCopy: (plot: Plot, target: NotePage | null) =>
      void sayWhere(copyPlot(plot, activeThread, target)),
  };
  const [copyError, setCopyError] = useState<string | null>(null);

  function renderMessage(msg: ThreadMessage) {
    if (bringsResult(msg)) {
      return (
        <div key={msg.id} data-message-id={msg.id} className="chat-message">
          <NewsLines sent={msg} />
          {/* Without a reply the tutor has not looked at it. */}
          <ResultLine sent={msg} isWaiting={!chatBusy && msg.id === unansweredMessage?.id} />
        </div>
      );
    }
    if (isUnspoken(msg)) return null;
    const news = <NewsLines sent={msg} />;
    if (
      isShownInCard(msg, cardAnswers) ||
      // Its card is open again, to change it.
      (msg.id === editingMessageId && isAnswer(msg))
    ) {
      return <Fragment key={msg.id}>{news}</Fragment>;
    }
    const msgIndex = activeMessages.indexOf(msg);
    const ownQuizIds = quizzesAmong(msg.artifactIds);
    return (
      <div
        key={msg.id}
        data-message-id={msg.id}
        data-turn={(msg.role === 'assistant' && msg.turnId) || undefined}
        className="chat-message group/msg"
      >
        {news}
        <article
          aria-label={
            msg.role === 'user'
              ? t({ message: 'You', context: 'message author' })
              : t({ message: 'Fairuz', context: 'message author' })
          }
          className={
            msg.role !== 'user'
              ? `group ${TUTOR_REPLY}`
              : editingMessageId === msg.id
                ? // Still the same grey message, now open for editing.
                  'chat-asked rounded-xl bg-stone-100 p-1.5 ring-1 ring-edge'
                : // A short question stays a short bubble at the end, not a full-width bar.
                  'chat-asked is-said'
          }
        >
          {msg.role === 'assistant' ? (
            <TutorSign reply={{ threadId: msg.threadId, turnId: msg.turnId }} />
          ) : null}

          {projectId && msg.role === 'assistant' && msg.steps.length > 0 ? (
            <ReplySteps
              projectId={projectId}
              ownQuizIds={ownQuizIds}
              quizIds={chatQuizIds}
              askedQuizIds={quizzesAmong(askedQuizIn(activeMessages.slice(0, msgIndex)))}
              savedAt={msg.createdAt}
              steps={withoutCards(msg.steps)}
              itemTitle={itemTitle}
              plotNotes={plotNotes ?? undefined}
              onOpenTarget={(target) => openStepTarget(target)}
            />
          ) : null}

          {msg.role === 'user' && editingMessageId === msg.id ? (
            <MessageEditor
              projectId={projectId}
              message={msg}
              initialContent={withAllAttachments(msg.content, attachedTo(msg))}
              replacesLater={activeMessages
                .slice(msgIndex + 1)
                .some((later) => later.role === 'user')}
              busy={restartTurn.isPending}
              onCancel={() => endEdit(msg)}
              onSubmit={(content) =>
                restart({
                  kind: 'edit',
                  threadId: msg.threadId,
                  messageId: msg.id,
                  content,
                  // What Fairuz told the tutor is not theirs to take out, and is not in the text.
                  attachments: [
                    ...extractAttachmentRefs(content),
                    ...msg.reports
                      .filter(isTold)
                      .map(({ id }) => ({ kind: 'report' as const, id })),
                  ],
                })
              }
            />
          ) : msg.role === 'assistant' ? (
            msg.content ? (
              // Marks the reply's text, whose words can be quoted (selections elsewhere are ignored).
              <div data-reply-id={msg.id}>
                <ReplyText
                  steps={msg.steps}
                  onShowDrawing={showDrawingOf(msg.turnId)}
                  content={messageDisplayContent(msg)}
                  citedResourceId={msg.citedResourceId}
                  onJumpToPage={handleJumpToPage}
                  onOpenMention={openMention}
                />
              </div>
            ) : null
          ) : (
            <div data-said>
              <MessageText
                content={withAllAttachments(msg.content, attachedTo(msg))}
                sent={msg}
                citedResourceId={msg.citedResourceId}
                onJumpToPage={handleJumpToPage}
                onOpenMention={openMention}
              />
            </div>
          )}

          <SavedItems
            ids={msg.artifactIds}
            itemsById={artifactsById}
            isReady={artifactsReady}
            onOpen={openSavedItem}
          />
          <MadeItems
            steps={msg.steps}
            items={madeHere}
            onOpen={(id) => {
              holdPlace();
              openItem('plugin_item', id);
            }}
          />
          <WrittenNotes
            steps={msg.steps}
            notes={notePages}
            onOpen={({ id, anchor }) => {
              holdPlace();
              if (anchor) showComment(anchor);
              else openItem('note', id);
            }}
          />
          {projectId ? (
            <MarkedRows
              projectId={projectId}
              steps={msg.steps}
              titleOf={(id) => resources.find((r) => r.id === id)?.title}
              onShow={showMark}
            />
          ) : null}
          <DrawnRows steps={msg.steps} onShow={showDrawingOf(msg.turnId)} />
          {projectId ? (
            <MergedTopics
              projectId={projectId}
              steps={msg.steps}
              savedAt={msg.createdAt}
              quizIds={ownQuizIds}
            />
          ) : null}
          {project ? <PurposeRow project={project} steps={msg.steps} /> : null}
          <AboutFileRows steps={msg.steps} resources={resources} />

          {guided && msg.id === guided.closedIn ? (
            <ReadingEnd
              reading={guided}
              isLast={msg === lastMessage && !chatBusy}
              disabled={!ai}
              onShow={(note) => {
                useLayoutPreferences.getState().setReaderPanel('highlights');
                showMark(note);
              }}
              onSend={sendPicked}
            />
          ) : null}

          {msg.role === 'assistant' && isCutOff(msg.stopReason) ? (
            <div className="mt-2 flex items-center gap-2">
              <IncompleteBadge />
              {msg.id === regeneratableReply?.id ? (
                <Button
                  variant="secondary"
                  disabled={!canRestart}
                  onClick={() =>
                    sendPicked(
                      t({
                        message: 'Continue from where you stopped.',
                        comment: 'Message sent to the tutor for the learner',
                      }),
                    )
                  }
                >
                  <Trans comment="Asks the tutor to finish a reply that was cut off">
                    Continue
                  </Trans>
                </Button>
              ) : null}
            </div>
          ) : null}

          {msg.role === 'assistant' ? renderQuestions(msg, msgIndex) : null}
          {msg.role === 'assistant' ? renderSetup(msg) : null}
          {msg === lastMessage && !chatBusy ? (
            <NewStarts
              starts={startsSuggested(msg.steps)}
              project={project}
              disabled={!canRestart}
              onStart={beginWith}
            />
          ) : null}
          <TitleOffer
            steps={msg.steps}
            resources={resources}
            isLast={msg === lastMessage && !chatBusy}
          />
          <RememberOffer reply={msg} isLast={msg === lastMessage && !chatBusy} />

          {msg.role === 'assistant' && projectId ? (
            <ReplyActions
              content={messageText(msg)}
              pinned={msg.id === latestReplyId}
              regenerate={
                threadId && msg.id === regeneratableReply?.id
                  ? {
                      disabled: !canRestart,
                      onRegenerate: () =>
                        restart({ kind: 'regenerate', threadId, messageId: msg.id }),
                    }
                  : undefined
              }
              onSideChat={threadId ? () => void startSideChat(msg.id, null) : undefined}
              note={
                !anchorCrop || !msg.content
                  ? { kind: 'none' }
                  : noteSavedFor.has(msg.id)
                    ? {
                        kind: 'saved',
                        page: anchorPage,
                        onShow: () =>
                          anchorCrop && showComment({ ...anchorCrop, cropId: anchorCrop.id }),
                      }
                    : {
                        kind: 'save',
                        page: anchorPage,
                        appends: Boolean(anchorNote && anchorNote.excerpt.trim()),
                        busy: addToHighlight.isPending || appendToNotePage.isPending,
                        onSave: () => void saveReplyAsNote(msg),
                      }
              }
            />
          ) : null}

          {msg.role === 'assistant' ? renderReplies(msg) : null}
        </article>
        {msg.role === 'user' && editingMessageId !== msg.id ? (
          <UserMessageActions
            content={attachmentsAsWords(msg.content)}
            canEdit={canRestart}
            // Of the answers only the latest: changing an older one would drop the
            // conversation after it.
            onEdit={
              threadId && (!isAnswer(msg) || msg.id === lastLearnerMessageId)
                ? () => startEdit(msg)
                : undefined
            }
          />
        ) : null}
      </div>
    );
  }

  const origin =
    activeThread && isSideChat ? (
      <SideChatOriginCard
        thread={activeThread}
        citedResourceId={quotedMessage?.citedResourceId ?? null}
        parentTitle={parentThread ? threadDisplayTitle(parentThread) : null}
        onOpenParent={
          parentThread && !isParentShown ? () => openChatBeside(parentThread.id) : undefined
        }
        onJumpToPage={handleJumpToPage}
        onOpenMention={openMention}
      />
    ) : null;
  /** What was sent last here has the page below it for its reply. */
  const exchangeStyle = (id: string) =>
    id === sentId && id === exchanges.at(-1)?.id
      ? { minHeight: `calc(100cqh - ${footRoom}px - var(--chat-edges))` }
      : undefined;
  const now = (
    <>
      {/* The last message has no reply (a Stop, a reload, a dismissed error): offer to retry. */}
      {threadId &&
      unansweredMessage &&
      !chatBusy &&
      !activeThreadError &&
      editingMessageId !== unansweredMessage.id ? (
        <div className="chat-own-tools items-center gap-2 text-xs text-stone-500">
          <span>
            <Trans>No reply yet.</Trans>
          </span>
          <Button
            variant="ghost"
            icon={<RetryIcon size={13} />}
            disabled={!canRestart}
            onClick={() => restart({ kind: 'retry', threadId })}
          >
            <Trans>Retry</Trans>
          </Button>
        </div>
      ) : null}

      {/* Active Streaming Turn */}
      {activeStreamingTurn ? (
        <article
          aria-label={t({ message: 'Fairuz', context: 'message author' })}
          aria-busy
          data-turn={activeStreamingTurn.turnId}
          className={TUTOR_REPLY}
        >
          <TutorSign working reply={activeStreamingTurn} />
          <MessageSteps
            steps={liveSteps}
            live={!activeStreamingTurn.text || Boolean(activeStreamingTurn.writing)}
            hidesSources={isAboutQuizzes || undefined}
            itemTitle={itemTitle}
            onOpenTarget={(target) => openStepTarget(target)}
          />
          {permissionNotes.map((note) => (
            <p
              key={note.id}
              className={`text-xs ${note.approved ? 'text-stone-500' : 'text-red-700'}`}
            >
              {note.approved ? (
                <Trans>You allowed this step</Trans>
              ) : note.blockedByPolicy ? (
                <Trans>Blocked a restricted action</Trans>
              ) : (
                <Trans>You declined this step</Trans>
              )}
            </p>
          ))}
          {activeStreamingTurn.text ? (
            <ReplyText
              steps={liveSteps}
              onShowDrawing={showDrawingOf(activeStreamingTurn.turnId)}
              content={activeStreamingTurn.text}
              isStreaming
              citedResourceId={citedBySteps(liveSteps, questionPdf)}
              onJumpToPage={handleJumpToPage}
              onOpenMention={openMention}
            />
          ) : liveSteps.length === 0 ? (
            <p className="py-0.5 text-xs text-stone-500">
              <Trans comment="Shown while the tutor works on a reply">Thinking</Trans>
            </p>
          ) : null}
        </article>
      ) : null}

      {threadId && activeThreadError ? (
        <TurnFailure
          error={activeThreadError}
          canRetry={canRestart}
          onRetry={unansweredMessage ? () => restart({ kind: 'retry', threadId }) : undefined}
          onDismiss={() => dismissThreadError(threadId)}
        />
      ) : null}

      {chatBusy ? null : <TickedOff threadId={threadId} messages={activeMessages} />}
      <span data-text-end className="chat-text-end block" />
    </>
  );

  return (
    <ChatItemsProvider
      projectId={projectId}
      crops={activeCaptures}
      hasMessage={hasMessage}
      onOpen={openChatItem}
    >
      <section
        data-chat
        // Clicked or typed in, it is the one in use. A focus that a menu gives back is no sign of it.
        onPointerDownCapture={isInUse ? undefined : () => tabActions.workInChat(chatRef)}
        onKeyDownCapture={isInUse ? undefined : () => tabActions.workInChat(chatRef)}
        {...paneDrop.handlers}
        className={`relative flex min-h-0 flex-1 flex-col bg-white ${isFull ? 'chat-full' : 'chat-side border-s border-t border-stone-200'}`}
      >
        {paneDrop.dragging ? (
          <div
            aria-hidden
            data-over
            className="fairuz-drop pointer-events-none absolute inset-2 z-40 flex items-center justify-center text-sm font-medium"
          >
            <Trans>Drop an image to send it, or a file to add it to the project</Trans>
          </div>
        ) : null}
        {/* In a tab, the tab has the name of the chat, and what can be done with it. */}
        {isFull ? null : <ChatHeader threadId={threadId} onSelect={selectThread} />}

        <div ref={bodyRef} className="chat-body" data-new={isNewPage || undefined}>
          <div
            ref={timelineRef}
            className="chat-scroll"
            style={{ scrollPaddingBottom: textRoom }}
            onClickCapture={(e) => {
              clicked.current = (e.target as Element).closest(CHAT_LINES);
              // What this click opens, it opens now.
              window.setTimeout(() => (clicked.current = null));
            }}
          >
            <div ref={columnRef} className="chat-column" style={{ paddingBottom: textRoom }}>
              {isNewPage ? null : origin}
              {exchanges.map(({ id, messages }, i) => (
                <div
                  key={id}
                  data-exchange={id}
                  className="chat-exchange"
                  style={exchangeStyle(id)}
                >
                  {messages.map(renderMessage)}
                  {i === exchanges.length - 1 ? now : null}
                </div>
              ))}
              {exchanges.length === 0 ? now : null}
            </div>
          </div>
          {isFull ? (
            <ScrollMarks marks={marks} current={marks[markAt]?.id ?? null} onGo={goToMark} />
          ) : null}
          {replySelection && projectId ? (
            <SelectionBar
              projectId={projectId}
              selection={replySelection}
              chat={bodyRef}
              box={isFull ? boxRef : footRef}
              busy={createThread.isPending}
              noteTargets={noteTargets}
              onQuote={() => {
                const { messageId, markdown, place } = replySelection;
                clearReplySelection();
                composer.current?.quote(messageId, clampQuote(markdown), place);
              }}
              onSideChat={() =>
                void startSideChat(replySelection.messageId, clampQuote(replySelection.markdown))
              }
              onCopyToNote={(target) => copyToNote(replySelection, target)}
            />
          ) : null}

          <div ref={footRef} className="chat-foot">
            {reading.hasMore ? (
              <Button
                variant="ghost"
                icon={<ArrowDownIcon size={13} />}
                onClick={goToEnd}
                aria-label={t`Jump to latest`}
                title={t`Jump to latest`}
                className="is-floating chat-jump"
              />
            ) : null}
            {isNewPage && origin ? (
              <div className="chat-origin">{origin}</div>
            ) : isUnused ? (
              <LookingMark look={lookAt()} isLarge={isFull} />
            ) : null}
            {asksForAi ? (
              <div className="chat-ai">
                <h2>
                  <Trans>Which AI do you already use?</Trans>
                </h2>
                <AiPicker isCompact />
              </div>
            ) : isUnused ? (
              <Openers
                setup={
                  projectId && isNotSetUp && rpcReady && ai
                    ? () => {
                        if (setUpLater.isPending) return;
                        setUpLater.mutate(
                          { projectId, ai },
                          { onSuccess: ({ id }) => showChat(id, true) },
                        );
                      }
                    : undefined
                }
                openers={rpcReady && ai ? openersFor(topic, project?.starts ?? []) : []}
                isAway={isWriting || chatBusy || setUpLater.isPending}
                onPick={(opener) => {
                  if (opener.begins) openBeginning(opener.begins);
                  composer.current?.say(opener);
                }}
              />
            ) : null}
            {sideChatError ? (
              <PaneNotice
                tone="error"
                message={sideChatError}
                onDismiss={() => setSideChatError(null)}
              />
            ) : null}
            {missingItemNotice ? (
              <PaneNotice
                tone="info"
                message={missingItemNotice}
                onDismiss={() => setMissingItemNotice(null)}
              />
            ) : null}
            {copyError ? (
              <PaneNotice tone="error" message={copyError} onDismiss={() => setCopyError(null)} />
            ) : null}
            {copiedTo ? (
              <PaneNotice
                tone="info"
                message={t`Added to “${ph({ title: copiedTo })}”.`}
                onDismiss={() => setCopiedTo(null)}
              />
            ) : null}
            {paneDrop.error ? (
              <PaneNotice tone="error" message={paneDrop.error} onDismiss={paneDrop.clearError} />
            ) : null}

            {projectId && rpcReady && !isGuided ? (
              <ChatOffers
                threadId={threadId}
                isAsked={answering !== null}
                disabled={chatBusy || !ai}
                onSend={sendPicked}
              />
            ) : null}

            {/* Until somebody answers there is nothing to write. */}
            <div ref={boxRef} hidden={asksForAi} className="chat-box">
              <TutorComposer
                ref={composer}
                isFloating={isFull}
                shelf={projectId && rpcReady ? <WorkShelf threadId={threadId} /> : null}
                projectId={projectId}
                activeThreadId={threadId}
                captures={unsentCaptures}
                capturesReady={!threadId || threadDetail !== null}
                onPicture={pictureSwitch}
                withTicked={
                  answering?.hasPart && lastMessage
                    ? (words) => {
                        const answerRef = answering.withWords(words);
                        const questions = questionsAsked(lastMessage.steps);
                        return {
                          content: answersToMessage(questions, answerRef.answers, answerText),
                          answerRef,
                        };
                      }
                    : undefined
                }
                onThreadCreated={(createdThreadId) => showChat(createdThreadId, true)}
              />
            </div>
          </div>
        </div>
      </section>
    </ChatItemsProvider>
  );
}

/** Alt with an arrow goes from one message of the learner's to another. */
function questionStep(e: KeyboardEvent): 1 | -1 | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  // On a Mac these keys go through the paragraphs of a text.
  if (isMac && isContentEditableTarget(e.target)) return null;
  return e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : null;
}
