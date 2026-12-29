import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';
import { CheckIcon, CommentIcon, CopyIcon, RetryIcon, SideChatIcon } from '../ui/icons.tsx';
import { Button } from '../ui/button.tsx';

/** What "save to note" can do for this reply in a chat about a highlight. */
export type ReplyNoteAction =
  | { kind: 'none' }
  | { kind: 'save'; page: string; appends: boolean; busy: boolean; onSave: () => void }
  | { kind: 'saved'; page: string; onShow: () => void };

interface ReplyActionsProps {
  /** Empty when the reply is nothing but the row or offer under it. */
  content: string;
  /** Keep the toolbar visible: the latest reply. */
  pinned: boolean;
  note: ReplyNoteAction;
  /** Replace this reply with a new one to the same question (latest reply only). */
  regenerate?: { disabled: boolean; onRegenerate: () => void };
  /** Opens a side chat about this reply, in a tab beside this chat. */
  onSideChat?: () => void;
}

/**
 * Icon actions under a tutor reply: copy, ask in a side chat, save to the highlight's note, regenerate
 * (latest reply). Shown on hover or keyboard focus, and always for the latest reply.
 */
export function ReplyActions({ content, pinned, note, regenerate, onSideChat }: ReplyActionsProps) {
  const { t } = useLingui();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const notePage = note.kind === 'none' ? null : note.page;
  const saveNoteLabel =
    note.kind === 'save' && note.appends
      ? t`Add to the comment on page ${notePage}`
      : t`Save as a comment on page ${notePage}`;

  const visible = pinned || note.kind === 'saved';
  return (
    <div
      className={`-ms-1.5 flex items-center gap-0.5 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {content ? (
        <Button
          variant="ghost"
          icon={
            copied ? <CheckIcon size={16} className="text-indigo-600" /> : <CopyIcon size={16} />
          }
          aria-label={copied ? t`Copied` : t`Copy reply`}
          title={copied ? t`Copied` : t`Copy`}
          onClick={() => {
            void navigator.clipboard.writeText(content).then(() => setCopied(true));
          }}
        />
      ) : null}

      {onSideChat ? (
        <Button
          variant="ghost"
          icon={<SideChatIcon size={16} />}
          onClick={onSideChat}
          aria-label={t`Ask in side chat`}
          title={t`Ask in side chat`}
        />
      ) : null}

      {note.kind === 'save' ? (
        <Button
          variant="ghost"
          icon={<CommentIcon size={16} />}
          disabled={note.busy}
          onClick={note.onSave}
          aria-label={saveNoteLabel}
          title={saveNoteLabel}
        />
      ) : null}

      {note.kind === 'saved' ? (
        <button
          type="button"
          onClick={note.onShow}
          className="ms-1 cursor-pointer text-xs text-indigo-700 hover:text-indigo-900"
        >
          <Trans>Saved as a comment on page {notePage}</Trans>
        </button>
      ) : null}

      {/* Last: only the latest reply has it, and the others stay where they are. */}
      {regenerate ? (
        <Button
          variant="ghost"
          icon={<RetryIcon size={16} />}
          disabled={regenerate.disabled}
          onClick={regenerate.onRegenerate}
          aria-label={t`Regenerate reply`}
          title={t`Regenerate reply`}
        />
      ) : null}
    </div>
  );
}
