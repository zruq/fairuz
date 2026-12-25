import { isMentionKind } from '@fairuz/contracts';
import { type ComponentProps, useCallback } from 'react';
import { type NamedItem, RichMarkdown } from '../rich-markdown.tsx';
import { NOTHING_SENT, type SentWith } from './tokens/chat-items.tsx';
import { ItemLink, SentToken } from './tokens/with-preview.tsx';

/**
 * The text of a chat message. What a message of the learner's names is drawn as tokens; in
 * what the tutor writes, an item is a link like any other.
 */
export function MessageText({
  sent,
  ...props
}: Omit<ComponentProps<typeof RichMarkdown>, 'renderToken'> & {
  /** The message, for one of the learner's. */
  sent?: SentWith;
}) {
  const renderToken = useCallback(
    ({ ref, label, html }: NamedItem) =>
      !sent && isMentionKind(ref.kind) ? (
        <ItemLink itemRef={ref} html={html} label={label} />
      ) : (
        <SentToken itemRef={ref} sent={sent ?? NOTHING_SENT} label={label} />
      ),
    [sent],
  );
  return <RichMarkdown {...props} renderToken={renderToken} />;
}
