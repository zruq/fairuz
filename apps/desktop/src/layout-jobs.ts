import type { ChildProcess } from 'node:child_process';

interface Job {
  kind: string;
  id: string;
}

interface Kind<Request extends Job, Result> {
  request: Request['kind'];
  reply: string;
  schema: { safeParse: (message: unknown) => { success: boolean; data?: Request; error?: Error } };
  run: (request: Request) => Promise<Result>;
}

/**
 * Does what the local server asks to have laid out, one job at a time. The server waits without a
 * time limit, so every job gets an answer, also one that makes no sense.
 */
export function serveLayoutJobs<Request extends Job, Result extends object>(
  server: Pick<ChildProcess, 'on' | 'send' | 'connected'>,
  { request, reply, schema, run }: Kind<Request, Result>,
): void {
  let last: Promise<unknown> = Promise.resolve();
  server.on('message', (message) => {
    const { kind, id } = (message ?? {}) as Partial<Job>;
    if (kind !== request || typeof id !== 'string') return;
    const answer = (result: object) => {
      if (server.connected) server.send({ kind: reply, id, ...result }, () => {});
    };
    const { success, data, error } = schema.safeParse(message);
    if (!success || !data) {
      answer({ error: `Not a job: ${String(error)}` });
      return;
    }
    last = last
      .then(() => run(data))
      .then(
        (result) => answer({ error: null, ...result }),
        (err: unknown) => answer({ error: String(err) }),
      );
  });
}
