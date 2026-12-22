import { randomUUID } from 'node:crypto';
import type { RestartRequest } from '@fairuz/contracts';
import type { z } from 'zod';

/** The part of a forked process's channel to its parent that is used. */
export interface ParentChannel<Request = unknown> {
  send?: (message: Request, callback: (error: Error | null) => void) => boolean;
  on(event: 'message', listener: (message: unknown) => void): unknown;
  on(event: 'disconnect', listener: () => void): unknown;
}

/**
 * Asks the desktop shell that started this server for what only Electron can do. Undefined when the
 * server runs on its own; an answer is null when the shell went away before giving one. There is no
 * time limit: the shell may itself be waiting for the learner.
 */
export function shellChannel<Request extends { id: string }, Reply extends { id: string }>(
  parent: ParentChannel<Request>,
  ReplySchema: z.ZodType<Reply>,
): ((ask: (id: string) => Request) => Promise<Reply | null>) | undefined {
  if (!parent.send) return undefined;
  const send = parent.send.bind(parent);
  const pending = new Map<string, (reply: Reply | null) => void>();

  const settle = (id: string, reply: Reply | null) => {
    pending.get(id)?.(reply);
    pending.delete(id);
  };
  parent.on('message', (message) => {
    const reply = ReplySchema.safeParse(message);
    if (reply.success) settle(reply.data.id, reply.data);
  });
  parent.on('disconnect', () => {
    for (const id of pending.keys()) settle(id, null);
  });

  return (ask) =>
    new Promise((resolve) => {
      const request = ask(randomUUID().replaceAll('-', ''));
      pending.set(request.id, resolve);
      send(request, (error) => {
        if (error) settle(request.id, null);
      });
    });
}

/** Has the shell start another server in the place of this one. Undefined without a shell. */
export function desktopRestart(
  parent: ParentChannel<RestartRequest> = process,
): (() => void) | undefined {
  const send = parent.send?.bind(parent);
  return send && (() => void send({ kind: 'restart.request' }, () => {}));
}
