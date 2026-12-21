import { z } from 'zod';
import { RuntimeBootstrapSchema } from './domain.ts';
import { ServerMessageSchema } from './server-messages.ts';

/**
 * How the desktop shell and the local server it starts talk before RPC exists: lines on the
 * server's stdout, each a prefix followed by JSON.
 */
export const SERVER_READY_PREFIX = 'FAIRUZ_READY:';
/** `{"phase":"backing_up"|"migrating"}`: the server is alive and may take as long as it needs. */
export const SERVER_STATUS_PREFIX = 'FAIRUZ_STATUS:';
/** `{"error":<ServerMessage>}`, then a non-zero exit. */
export const SERVER_FAILED_PREFIX = 'FAIRUZ_FAILED:';

/**
 * Set to `1` by the desktop: the server stops when its stdin closes. That is how the desktop asks
 * it to stop (Windows has no SIGTERM), and it also happens by itself when the desktop is killed,
 * so no server is left behind with the database open.
 */
export const STOP_WITH_STDIN_ENV = 'FAIRUZ_STOP_WITH_STDIN';

/** Set to `1` by the desktop when it was started with `--no-plugins`. */
export const NO_PLUGINS_ENV = 'FAIRUZ_NO_PLUGINS';

/** Set to `1` by the desktop when it starts the server once more, after one that was ready stopped. */
export const SERVER_AGAIN_ENV = 'FAIRUZ_SERVER_AGAIN';

export const StartupPhaseSchema = z.enum(['backing_up', 'migrating']);
export type StartupPhase = z.infer<typeof StartupPhaseSchema>;

/** The desktop makes the session token, so it is never printed. */
export const ServerReadyLineSchema = RuntimeBootstrapSchema.omit({ sessionToken: true });
export type ServerReadyLine = z.infer<typeof ServerReadyLineSchema>;
export const ServerStatusLineSchema = z.object({ phase: StartupPhaseSchema });
export const ServerFailedLineSchema = z.object({ error: ServerMessageSchema });

/** What the desktop shell tells the window about the local server (the boot screen shows it). */
export const StartupStateSchema = z.discriminatedUnion('phase', [
  z.object({ phase: z.literal('starting') }),
  z.object({ phase: z.literal('backing_up') }),
  z.object({ phase: z.literal('migrating') }),
  /** `server` counts the servers of this run: another number is another server to connect to. */
  z.object({ phase: z.literal('ready'), server: z.number().int().positive() }),
  z.object({ phase: z.literal('failed'), error: ServerMessageSchema }),
]);
export type StartupState = z.infer<typeof StartupStateSchema>;
