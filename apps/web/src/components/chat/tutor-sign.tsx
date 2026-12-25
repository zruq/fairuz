import { endReaction, useReactions } from '../../state/reactions.ts';
import { FairuzMark } from '../brand/fairuz-mark.tsx';
import { ReactingMark } from '../brand/reacting-mark.tsx';

/** A tutor reply's box: a narrow margin at the start for the sign, then the text (chat.css). */
export const TUTOR_REPLY = 'tutor-reply relative space-y-2 text-sm text-stone-800';

const LOOK = { size: 16, className: 'block text-stone-700' };

/**
 * The tutor's sign, in the margin of a `TUTOR_REPLY`: the Fairuz mark beside the reply's first
 * line, whatever that is (a step, "Thinking", or the answer itself), so it never takes a row of its
 * own. Later steps continue down the same margin as small nuqtas (`MessageSteps`).
 */
export function TutorSign({
  working = false,
  reply,
}: {
  working?: boolean;
  /** Whose reactions it plays; without it, another mark on screen does. */
  reply?: { threadId: string; turnId: string | null };
}) {
  const shown = useReactions((s) => (reply ? s[reply.threadId] : undefined));
  return (
    // As tall as one line of text, so the mark centres on it. A reaction would be too small to see:
    // the mark comes forward for as long as it plays.
    <span
      aria-hidden
      className="pointer-events-none absolute start-0 top-0 flex h-5 chat-reply-line origin-[75%_60%] items-center transition-[scale] duration-350 ease-[cubic-bezier(0.3,1.4,0.5,1)] has-data-playing:z-1 has-data-playing:scale-200 motion-reduce:transition-none rtl:origin-[25%_60%]"
    >
      {reply && shown && shown.turnId === reply.turnId ? (
        <ReactingMark
          {...LOOK}
          reaction={shown.reaction}
          startsAt={shown.at}
          onEnd={() => endReaction(reply.threadId, shown.turnId)}
        />
      ) : (
        <FairuzMark {...LOOK} working={working} />
      )}
    </span>
  );
}
