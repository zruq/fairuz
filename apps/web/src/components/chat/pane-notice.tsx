import { Trans } from '@lingui/react/macro';
import { Button } from '../ui/button.tsx';

/**
 * One line of news under the chat timeline (an error, or a note such as a deleted item), with a
 * Dismiss link. Errors and notes share the shape; only the colour differs.
 */
export function PaneNotice({
  tone,
  message,
  onDismiss,
}: {
  tone: 'error' | 'info';
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div className="mx-auto w-full max-w-[39.5rem] px-4 pt-2">
      <p
        role={tone === 'error' ? 'alert' : 'status'}
        className={`flex items-center gap-2 rounded-sheet p-1 ps-3 text-xs ${
          tone === 'error' ? 'fairuz-on-red bg-red-50 text-red-800' : 'bg-stone-100 text-stone-700'
        }`}
      >
        <span className="min-w-0 flex-1" dir="auto">
          {message}
        </span>
        <Button variant="ghost" onClick={onDismiss}>
          <Trans>Dismiss</Trans>
        </Button>
      </p>
    </div>
  );
}
