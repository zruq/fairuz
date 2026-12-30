import { type Drew, type MentionRef, SAVE_QUIZ_TOOL, type StepTarget } from '@fairuz/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect } from 'react';
import { baseToolName, citedBySteps } from '../../lib/tool-labels.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { MessageSteps } from './message-steps.tsx';
import { ReplyText } from './reply-text.tsx';
import type { ItemTitle } from './step-rows.ts';
import { TUTOR_REPLY, TutorSign } from './tutor-sign.tsx';
import { useLiveSteps } from './use-live-steps.ts';
import { useIsQuizAid } from './use-quizzes-taken.ts';

/** The reply that comes in: what the tutor does, and what it has written so far. */
export function LiveReply({
  threadId,
  askedAbout,
  isAboutQuizzes,
  itemTitle,
  onOpenTarget,
  onShowDrawing,
  onJumpToPage,
  onOpenMention,
  onGrown,
}: {
  threadId: string;
  /** The PDF the question was about. */
  askedAbout: string | null;
  /** The chat has to do with a quiz already. */
  isAboutQuizzes: boolean;
  itemTitle: ItemTitle;
  onOpenTarget: (target: StepTarget) => void;
  onShowDrawing: (turnId: string) => (drew: Drew) => void;
  onJumpToPage: (pageNum: number, resourceId?: string) => void;
  onOpenMention: (ref: MentionRef) => void;
  /** There is more text than before. */
  onGrown: () => void;
}) {
  const { t } = useLingui();
  const turn = useWorkbenchStore((s) => s.streamingTurns[threadId]);
  const { liveSteps, permissionNotes, recipes } = useLiveSteps(turn);
  const isQuizAid = useIsQuizAid();
  // Whether a quiz comes of what it looks up now can't be known. In a chat that has to do with one, it
  // is told once the reply is there.
  const hidesSources =
    isAboutQuizzes ||
    baseToolName(turn?.writing ?? '') === SAVE_QUIZ_TOOL ||
    recipes.some(isQuizAid);
  useEffect(() => onGrown(), [onGrown, turn?.text]);
  if (!turn) return null;
  return (
    <article
      aria-label={t({ message: 'Fairuz', context: 'message author' })}
      aria-busy
      data-turn={turn.turnId}
      className={TUTOR_REPLY}
    >
      <TutorSign working reply={turn} />
      <MessageSteps
        steps={liveSteps}
        live={!turn.text || Boolean(turn.writing)}
        hidesSources={hidesSources || undefined}
        itemTitle={itemTitle}
        onOpenTarget={onOpenTarget}
      />
      {permissionNotes.map((note) => (
        <p key={note.id} className={`text-xs ${note.approved ? 'text-stone-500' : 'text-red-700'}`}>
          {note.approved ? (
            <Trans>You allowed this step</Trans>
          ) : note.blockedByPolicy ? (
            <Trans>Blocked a restricted action</Trans>
          ) : (
            <Trans>You declined this step</Trans>
          )}
        </p>
      ))}
      {turn.text ? (
        <ReplyText
          steps={liveSteps}
          onShowDrawing={onShowDrawing(turn.turnId)}
          content={turn.text}
          isStreaming
          citedResourceId={citedBySteps(liveSteps, askedAbout)}
          onJumpToPage={onJumpToPage}
          onOpenMention={onOpenMention}
        />
      ) : liveSteps.length === 0 ? (
        <p className="py-0.5 text-xs text-stone-500">
          <Trans comment="Shown while the tutor works on a reply">Thinking</Trans>
        </p>
      ) : null}
    </article>
  );
}
