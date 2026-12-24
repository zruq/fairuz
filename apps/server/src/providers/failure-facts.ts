import type { ProviderEvent } from '@fairuz/contracts';

type TurnErrorEvent = Extract<ProviderEvent, { kind: 'turn.error' }>;

/** What services and systems call their errors. Nothing else of what they say goes into the log. */
const KNOWN = [
  'api_error',
  'authentication_error',
  'billing_error',
  'context_length_exceeded',
  'insufficient_quota',
  'invalid_api_key',
  'invalid_request_error',
  'model_not_found',
  'not_found_error',
  'overloaded_error',
  'permission_error',
  'rate_limit_error',
  'rate_limit_exceeded',
  'request_too_large',
  'server_error',
  'timeout_error',
  'usage_limit_reached',
  'provider.auth',
  'provider.content-filter',
  'provider.free-limit',
  'provider.internal',
  'provider.invalid-request',
  'provider.quota',
  'provider.rate-limit',
  'provider.timeout',
  'provider.transport',
  'DEADLINE_EXCEEDED',
  'FAILED_PRECONDITION',
  'INVALID_ARGUMENT',
  'NOT_FOUND',
  'PERMISSION_DENIED',
  'RESOURCE_EXHAUSTED',
  'UNAUTHENTICATED',
  'UNAVAILABLE',
  'EACCES',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOENT',
  'ENOSPC',
  'ENOTFOUND',
  'EPIPE',
  'ETIMEDOUT',
  'CERT_HAS_EXPIRED',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
];

/** The HTTP status in an error, where it is named as one: a number alone can be a page or a time. */
export const httpStatusIn = (said: string): string | undefined =>
  /\b(?:status(?: code)?|http(?:\/\d(?:\.\d)?)?|api error|error code|error(?= \d{3}, message: ))[:= ]{0,3}([45]\d\d)\b/iu.exec(
    said,
  )?.[1];

/**
 * A failed reply in a line for the log. What an AI service says about it can hold a part of the
 * chat, so only facts are picked out of it, and none of its sentences.
 */
export function failureFacts(
  providerId: string,
  { code, message, notice }: Pick<TurnErrorEvent, 'code' | 'message' | 'notice'>,
): string {
  const said = `${message}\n${notice?.detail ?? ''}`;
  const status = httpStatusIn(said);
  const exit = /\bexit(?:ed)?(?: with)?(?: code)? (\d{1,3})\b/iu.exec(said)?.[1];
  const signal = /\bSIG(?:ABRT|BUS|HUP|ILL|INT|KILL|PIPE|SEGV|TERM|TRAP)\b/u.exec(said)?.[0];
  const names = KNOWN.filter((name) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`, 'u').test(said));
  return [
    providerId,
    code,
    status && `status ${status}`,
    exit && `exit code ${exit}`,
    signal,
    ...names,
    /\btimed out\b/iu.test(said) && 'timed out',
  ]
    .filter(Boolean)
    .join(', ');
}
