import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, Suspense } from 'react';
import { Contained } from '../components/contained.tsx';
import { Button } from '../components/ui/button.tsx';
import { usePluginName, useTurnOff } from './use-plugins.ts';

/**
 * Around everything a plugin draws. When it throws, its place says so and offers to try again
 * or to turn the plugin off, and the rest of the window goes on.
 */
export function PluginPart({
  pluginId,
  children,
  fallback = null,
  controls,
  onError,
  onFailing,
  resetKey,
  onRetry,
}: {
  pluginId: string;
  children: ReactNode;
  /** While its code loads. */
  fallback?: ReactNode;
  /** Of core's, that the plugin finds a place for otherwise. */
  controls?: ReactNode;
  onError?: () => void;
  /** Before anything of it is taken off the screen. */
  onFailing?: () => void;
  resetKey?: unknown;
  /** Starts it again, where rendering it once more is not enough. */
  onRetry?: () => void;
}) {
  return (
    <Contained
      pluginId={pluginId}
      resetKey={resetKey}
      onError={onError}
      onFailing={onFailing}
      instead={(startAgain) => (
        <Stopped pluginId={pluginId} controls={controls} onRetry={onRetry ?? startAgain} />
      )}
    >
      <Suspense fallback={fallback}>{children}</Suspense>
    </Contained>
  );
}

function Stopped({
  pluginId,
  controls,
  onRetry,
}: {
  pluginId: string;
  controls?: ReactNode;
  onRetry: () => void;
}) {
  const { t } = useLingui();
  const { isPending, turnOff } = useTurnOff(pluginId);
  const name = usePluginName()(pluginId);
  return (
    <div className="flex h-full w-full flex-col">
      {controls ? <div className="flex shrink-0 justify-end p-2">{controls}</div> : null}
      <div
        role="alert"
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4 text-center"
      >
        <p className="text-xs text-stone-600">
          {t({
            message: `“${ph({ name })}” stopped working.`,
            comment: '{name} is a plugin of the app, e.g. “Whiteboards”',
          })}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={onRetry}>
            <Trans>Try again</Trans>
          </Button>
          <Button variant="ghost" busy={isPending} disabled={isPending} onClick={turnOff}>
            <Trans comment="A plugin of the app">Turn off</Trans>
          </Button>
        </div>
      </div>
    </div>
  );
}
