import { useLingui } from '@lingui/react/macro';
import { useRouterState } from '@tanstack/react-router';
import { useHeldPages } from './held-page.tsx';

/**
 * Runs under the title bar while the next page is loaded and drawn, and the last one is still there.
 * Only what takes longer than a moment gets that far (app.css).
 */
export function LoadingLine() {
  const { t } = useLingui();
  const isGoing = useRouterState({ select: (s) => s.status === 'pending' });
  const isWaiting = useHeldPages((s) => s.count > 0);
  return (
    // Always there: with something new beside it, all styles of the page are worked out again.
    <div>
      {isGoing || isWaiting ? (
        <div
          role="progressbar"
          aria-label={t({ message: 'Opening…', context: 'loading' })}
          className="fairuz-loading-line"
        />
      ) : null}
    </div>
  );
}
