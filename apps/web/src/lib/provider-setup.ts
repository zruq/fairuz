import type { ProviderSetupState } from '@fairuz/contracts';

/**
 * True between a setup step succeeding and the provider re-check it triggers coming back. In that
 * window the card's health is the one from before the step, so it must not offer the step again.
 * Limited to an actual re-check in flight, and to the first one: a "succeeded" from earlier never
 * hides a button.
 */
export function isAwaitingRecheck({
  setup,
  providersFetching,
  lookedAt,
}: {
  setup: Pick<ProviderSetupState, 'phase' | 'updatedAt'> | undefined;
  providersFetching: boolean;
  /** When the providers were last found out about. */
  lookedAt: number;
}): boolean {
  return (
    setup?.phase === 'succeeded' && providersFetching && lookedAt < Date.parse(setup.updatedAt)
  );
}

/** `m:ss`, or `h:mm:ss` past an hour. Negative spans (clock skew) read as zero. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}
