import {
  type ServerMessage,
  type ServerMessageCode,
  type ServerMessageParams,
  serverMessage,
} from '@fairuz/contracts';

/**
 * An error whose text people see. `notice` is what the renderer translates; `message` stays
 * English for logs, tests and tool results sent to models.
 */
export class UserFacingError extends Error {
  readonly notice: ServerMessage;

  constructor(notice: ServerMessage, message?: string) {
    super(message ?? (notice.detail ? `${notice.message}\n${notice.detail}` : notice.message));
    this.name = 'UserFacingError';
    this.notice = notice;
  }
}

/** `throw userError('chat_not_found', {}, `Thread not found: ${id}`)`. */
export function userError<C extends ServerMessageCode>(
  code: C,
  params: ServerMessageParams<C>,
  message: string,
  detail?: string | null,
): UserFacingError {
  return new UserFacingError(serverMessage(code, params, message, detail));
}

/** What to tell the learner about any error; one nobody planned for keeps its text as detail. */
export function toServerMessage(err: unknown): ServerMessage {
  if (err instanceof UserFacingError) return err.notice;
  const raw = err instanceof Error ? err.message : String(err);
  return serverMessage('internal_error', {}, raw.trim() || 'Unexpected server error', raw);
}
