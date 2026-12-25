import { useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';
import { CheckIcon, CopyIcon, PenIcon } from '../ui/icons.tsx';
import { Button } from '../ui/button.tsx';

/**
 * Actions under one of the learner's messages, at its end: copy it, or edit and resend it.
 * Shown on hover or keyboard focus (always on touch screens), like a reply's actions.
 */
export function UserMessageActions({
  content,
  canEdit,
  onEdit,
}: {
  content: string;
  /** False while the chat is replying (editing waits until it is not). */
  canEdit: boolean;
  onEdit?: () => void;
}) {
  const { t } = useLingui();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <div className="chat-own-tools gap-0.5 opacity-0 transition-opacity group-hover/msg:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
      <Button
        variant="ghost"
        icon={copied ? <CheckIcon size={14} className="text-indigo-600" /> : <CopyIcon size={14} />}
        aria-label={copied ? t`Copied` : t`Copy message`}
        title={copied ? t`Copied` : t`Copy (as Markdown)`}
        onClick={() => {
          void navigator.clipboard.writeText(content).then(() => setCopied(true));
        }}
      />
      {onEdit ? (
        <Button
          variant="ghost"
          icon={<PenIcon size={14} />}
          disabled={!canEdit}
          onClick={onEdit}
          aria-label={t`Edit message`}
          title={canEdit ? t`Edit and resend` : t`Available after reply finishes`}
        />
      ) : null}
    </div>
  );
}
