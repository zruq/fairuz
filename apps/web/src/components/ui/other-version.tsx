import { Trans } from '@lingui/react/macro';
import type { ReactNode } from 'react';
import { Button } from './button.tsx';

/** What was changed elsewhere while the learner wrote, to keep either that or their own. */
export function OtherVersion({
  title,
  text,
  disabled = false,
  onKeepMine,
  onTake,
}: {
  /** Which version it is. */
  title: ReactNode;
  text: string;
  disabled?: boolean;
  onKeepMine: () => void;
  onTake: () => void;
}) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4">
      <p className="text-xs font-medium text-stone-700">{title}</p>
      {text.trim() ? (
        <p
          dir="auto"
          className="mt-2 max-h-60 overflow-y-auto font-reading text-sm whitespace-pre-wrap text-stone-800"
        >
          {text.trim()}
        </p>
      ) : (
        <p className="mt-2 text-sm text-stone-600">
          <Trans comment="The other version of what the learner wrote has no text">Empty</Trans>
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <Button variant="primary" disabled={disabled} onClick={onKeepMine}>
          <Trans comment="Keep what is written in the field on this page">Keep mine</Trans>
        </Button>
        <Button variant="secondary" disabled={disabled} onClick={onTake}>
          <Trans comment="Replace what is in the field with the version shown above the button">
            Use this version
          </Trans>
        </Button>
      </div>
    </div>
  );
}
