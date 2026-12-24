import { type ServerMessage, serverMessage } from '@fairuz/contracts';
import { z } from 'zod';

/** Read by shape, not by class: all this needs to know about a database error is what it says. */
const DatabaseStartupErrorSchema = z.object({
  name: z.literal('DatabaseStartupError'),
  reason: z.enum([
    'too_new',
    'disk_full',
    'unreadable',
    'busy',
    'not_writable',
    'migration_failed',
  ]),
  params: z
    .object({ requiredBytes: z.number().optional(), availableBytes: z.number().optional() })
    .catch({}),
  detail: z.string().optional().catch(undefined),
});

const BYTES_PER_MB = 1_000_000;

/** What the boot screen says about an error that kept the server from starting. */
export function startupFailureMessage(err: unknown): ServerMessage {
  const text = err instanceof Error ? err.message : String(err);
  const known = DatabaseStartupErrorSchema.safeParse(err);
  if (!known.success) {
    return serverMessage('startup_failed', {}, 'The local server could not start.', text);
  }
  const { reason, params } = known.data;
  const detail = known.data.detail ?? text;
  switch (reason) {
    case 'too_new':
      return serverMessage(
        'startup_data_too_new',
        {},
        'The database was made by a newer version of Fairuz.',
        detail,
      );
    case 'disk_full': {
      // Rounded so that freeing exactly what is asked for is always enough.
      const requiredMb =
        params.requiredBytes === undefined ? null : Math.ceil(params.requiredBytes / BYTES_PER_MB);
      const availableMb =
        params.availableBytes === undefined
          ? null
          : Math.floor(params.availableBytes / BYTES_PER_MB);
      return serverMessage(
        'startup_disk_full',
        { requiredMb, availableMb },
        'There is not enough free disk space to update the database.',
        detail,
      );
    }
    case 'unreadable':
      return serverMessage(
        'startup_data_unreadable',
        {},
        'The database could not be read.',
        detail,
      );
    case 'busy':
      return serverMessage(
        'startup_data_busy',
        {},
        'Another process is using the database.',
        detail,
      );
    case 'not_writable':
      return serverMessage(
        'startup_data_not_writable',
        {},
        'The database or its folder cannot be written to.',
        detail,
      );
    case 'migration_failed':
      return serverMessage(
        'startup_update_failed',
        {},
        'The database could not be updated to this version.',
        detail,
      );
  }
}
