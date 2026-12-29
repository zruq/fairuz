import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { Button } from '../ui/button.tsx';
import { CloseIcon, NuqtaIcon } from '../ui/icons.tsx';

/** Says that the tutor changed the note that is open, until the learner takes it back or keeps it. */
export function NoteChangeLine({
  caption,
  onUndo,
  onKeep,
  className,
}: {
  caption: string | null;
  onUndo: () => void;
  onKeep: () => void;
  className: string;
}) {
  const { t } = useLingui();
  return (
    <div role="status" className={`flex items-center gap-2 ${className}`}>
      <NuqtaIcon size={12} className="shrink-0 text-nuqta!" />
      <span className="min-w-0 flex-1" dir="auto">
        {caption
          ? t({
              message: `Changed by Fairuz: ${ph({ change: caption })}`,
              comment: 'Above a note or a comment; change says in a few words what is different',
            })
          : t({
              message: 'Changed by Fairuz.',
              comment: 'Above a note or a comment that the tutor changed',
            })}
      </span>
      <Button variant="ghost" onClick={onUndo}>
        <Trans>Undo</Trans>
      </Button>
      <Button
        variant="ghost"
        icon={<CloseIcon size={12} />}
        aria-label={t`Keep the change`}
        title={t`Keep the change`}
        onClick={onKeep}
      />
    </div>
  );
}
