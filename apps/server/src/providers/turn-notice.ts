import { type ProviderEvent, type ServerMessage, serverMessage } from '@fairuz/contracts';

type TurnErrorEvent = Extract<ProviderEvent, { kind: 'turn.error' }>;

/** No limit is for longer than a month, so what is further off was misread. */
const LONGEST_LIMIT_MS = 32 * 24 * 60 * 60 * 1000;

/** When a limit resets, from the milliseconds since 1970. A time that is over says nothing. */
export function resetTime(at: number | undefined): string | undefined {
  if (at === undefined) return undefined;
  const wait = at - Date.now();
  return wait > 0 && wait < LONGEST_LIMIT_MS ? new Date(at).toISOString() : undefined;
}

/**
 * What to tell the learner when a turn fails: a sentence per kind of failure, with whatever the
 * CLI or API said kept as it is in `detail`.
 */
export function turnErrorNotice(
  code: TurnErrorEvent['code'],
  provider: string,
  raw?: string | null,
  /** Of a limit, if the AI says when: see `resetTime`. */
  resetsAt?: string,
): ServerMessage {
  switch (code) {
    case 'cancelled':
      return serverMessage('turn_cancelled', {}, 'Turn cancelled.');
    case 'auth_error':
      return serverMessage(
        'turn_auth_error',
        { provider },
        `${provider} did not accept the sign-in. Check it in Settings.`,
        raw,
      );
    case 'quota_exceeded':
      return serverMessage(
        'turn_quota_exceeded',
        { provider, resetsAt },
        `Your ${provider} usage limit is reached. Try again after it resets, or switch provider.`,
        raw,
      );
    case 'rate_limited':
      return serverMessage(
        'turn_rate_limited',
        { provider },
        `${provider} is busy right now. Try again in a moment.`,
        raw,
      );
    case 'provider_error':
      // Node's error when the CLI to start is not there: `spawn codex ENOENT`.
      return /\bspawn\b.*\bENOENT\b/u.test(raw ?? '')
        ? serverMessage(
            'provider_not_installed',
            { provider },
            `${provider} is not installed yet. Set it up from Settings.`,
          )
        : serverMessage(
            'turn_failed',
            { provider },
            `${provider} could not finish this reply.`,
            raw,
          );
  }
}
