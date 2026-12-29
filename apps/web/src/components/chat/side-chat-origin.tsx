import { Trans, useLingui } from '@lingui/react/macro';
import type { MentionRef, Thread } from '@fairuz/contracts';
import { directionOfText } from '../../lib/text-direction.ts';
import { MessageText } from './message-text.tsx';
import { SideChatIcon } from '../ui/icons.tsx';

/**
 * Top of a side chat: where it branched from (a link back to that chat) and the passage it is
 * about. The tutor sees that chat up to the reply, so questions can say "this".
 */
export function SideChatOriginCard({
  thread,
  citedResourceId,
  parentTitle,
  onOpenParent,
  onJumpToPage,
  onOpenMention,
}: {
  thread: Thread;
  /** The PDF the quoted reply cites, when known. */
  citedResourceId?: string | null;
  /** Null once the chat it came from was deleted. */
  parentTitle: string | null;
  onOpenParent?: () => void;
  onJumpToPage: (page: number, resourceId?: string) => void;
  onOpenMention: (ref: MentionRef) => void;
}) {
  const { t } = useLingui();
  const parentName =
    parentTitle === null ? null : onOpenParent ? (
      <button
        type="button"
        onClick={onOpenParent}
        dir="auto"
        className="cursor-pointer font-medium text-stone-700 underline decoration-stone-300 underline-offset-2 hover:text-stone-950 hover:decoration-stone-500"
      >
        {parentTitle}
      </button>
    ) : (
      <span dir="auto" className="font-medium text-stone-700">
        {parentTitle}
      </span>
    );
  return (
    <section
      aria-label={t`Side chat origin`}
      className="space-y-2 rounded-lg border border-stone-200 bg-stone-50/70 px-3 py-2.5"
    >
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-stone-500">
        <SideChatIcon size={13} className="shrink-0 text-stone-400" />
        {parentName === null ? (
          <span>
            <Trans>From a deleted chat</Trans>
          </span>
        ) : (
          <span className="min-w-0 truncate">
            <Trans comment="Top of a side chat; {parentName} is the name of the chat it branched from">
              From {parentName}
            </Trans>
          </span>
        )}
      </p>
      {thread.quote ? (
        <blockquote
          dir={directionOfText(thread.quote)}
          className="fairuz-beside max-h-48 overflow-y-auto border-s-2 border-stone-300 ps-3 text-sm text-stone-700"
        >
          <MessageText
            content={thread.quote}
            citedResourceId={citedResourceId}
            onJumpToPage={onJumpToPage}
            onOpenMention={onOpenMention}
          />
        </blockquote>
      ) : (
        <p className="text-xs text-stone-500">
          <Trans>Includes context from the parent chat up to this reply.</Trans>
        </p>
      )}
    </section>
  );
}
