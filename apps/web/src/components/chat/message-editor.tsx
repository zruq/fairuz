import { Trans, useLingui } from '@lingui/react/macro';
import { extractAttachmentRefs, type ThreadMessage, withoutAttachments } from '@fairuz/contracts';
import { useEffect, useMemo, useState } from 'react';
import { attachmentKey, attachmentKeysIn } from '../../lib/composer-attachments.ts';
import { keepMessageEdit, useMessageEdits } from '../../state/message-edits.ts';
import { SmartComposer } from '../composer/smart-composer.tsx';
import type { FieldAttachments } from '../rich-field/rich-field.tsx';
import type { SentWith } from './tokens/chat-items.tsx';
import { ComposerTokensProvider } from './tokens/with-preview.tsx';
import { CHAT_SLASH_GROUPS, useChatCommands, useMentionOptions } from './chat-field-options.ts';
import { Button } from '../ui/button.tsx';

interface MessageEditorProps {
  projectId: string | undefined;
  message: Pick<ThreadMessage, 'id' | 'threadId'> & SentWith;
  /** With everything that went out with it in its place. */
  initialContent: string;
  /** Later messages in the chat are replaced when this one is resent. */
  replacesLater: boolean;
  busy: boolean;
  onSubmit: (content: string) => void;
  onCancel: () => void;
}

/**
 * Edits a sent message in place, in the same rich composer as a new message (mentions, `/`,
 * equations). Send runs the turn again from this message, with the attachments still in it; Cancel or
 * Escape keeps the chat as it is. Enter sends, Shift+Enter starts a new line, IME-safe.
 */
export function MessageEditor({
  projectId,
  message,
  initialContent,
  replacesLater,
  busy,
  onSubmit,
  onCancel,
}: MessageEditorProps) {
  const { t } = useLingui();
  const { id, threadId } = message;
  const value = useMessageEdits((s) => s[threadId]?.text) ?? initialContent;
  const mentions = useMentionOptions(projectId);
  const commands = useChatCommands({ hasMentions: mentions.length > 0 });
  const trimmed = value.trim();
  const canSubmit =
    !busy &&
    (withoutAttachments(value).length > 0 ||
      extractAttachmentRefs(value).some((ref) => ref.kind === 'drawing'));

  // It goes out again with what it had; something pasted from another message is not in it.
  const [field, setField] = useState<FieldAttachments | null>(null);
  const had = useMemo(() => attachmentKeysIn(initialContent), [initialContent]);
  useEffect(() => field?.remove((ref) => !had.has(attachmentKey(ref))), [field, had, value]);

  return (
    <ComposerTokensProvider sent={message}>
      <SmartComposer
        richText
        formatting={false}
        submitOnEnter
        iconSubmit
        submitLabel={busy ? t`Sending…` : t`Send`}
        value={value}
        onChange={(text) => keepMessageEdit(threadId, id, text)}
        attachmentsRef={setField}
        onSubmit={() => {
          if (canSubmit) onSubmit(trimmed);
        }}
        onCancel={onCancel}
        canSubmit={canSubmit}
        disabled={busy}
        focusToken={1}
        ariaLabel={t`Edit your message`}
        minRows={1}
        maxHeightClass="max-h-[40vh]"
        mentions={mentions}
        slashCommands={commands}
        slashGroups={CHAT_SLASH_GROUPS}
        footerLeft={
          replacesLater ? (
            <span className="truncate ps-1 text-2xs text-stone-500">
              <Trans>Later messages will be replaced</Trans>
            </span>
          ) : null
        }
        footerRight={
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            <Trans>Cancel</Trans>
          </Button>
        }
      />
    </ComposerTokensProvider>
  );
}
