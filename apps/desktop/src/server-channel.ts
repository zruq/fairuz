import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';

/**
 * Asks the local server for something over the private channel between the two. An answer is null
 * when the server is gone, or goes before it gave one.
 */
export function serverChannel<Request extends { id: string }, Reply extends { id: string }>(
  server: ChildProcess,
  ReplySchema: { safeParse: (value: unknown) => { data?: Reply | undefined } },
): (ask: (id: string) => Request) => Promise<Reply | null> {
  const waiting = new Map<string, (reply: Reply | null) => void>();
  const settle = (id: string, reply: Reply | null) => {
    waiting.get(id)?.(reply);
    waiting.delete(id);
  };
  server.on('message', (message) => {
    const reply = ReplySchema.safeParse(message).data;
    if (reply) settle(reply.id, reply);
  });
  server.on('disconnect', () => {
    for (const id of waiting.keys()) settle(id, null);
  });
  return (ask) =>
    new Promise((resolve) => {
      if (!server.connected) {
        resolve(null);
        return;
      }
      const request = ask(randomUUID());
      waiting.set(request.id, resolve);
      server.send(request, (err) => {
        if (err) settle(request.id, null);
      });
    });
}
