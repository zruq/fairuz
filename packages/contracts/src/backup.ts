import { z } from 'zod';
import { ServerMessageSchema } from './server-messages.ts';

/** `backup.json` in a backup: what it is, for whoever opens it. */
export const BackupAboutSchema = z.object({
  /** Of the zip itself. What is in the database has a version of its own. */
  format: z.literal(1),
  /** The Fairuz that made it, e.g. `0.1.0`. */
  app: z.string().min(1),
  /** The version of the database. One from a newer Fairuz cannot be read. */
  database: z.number().int().positive(),
  madeAt: z.iso.datetime(),
  projects: z.number().int().nonnegative(),
  /** Files of the library that were gone when it was made. */
  missing: z.array(z.string()).default([]),
});
export type BackupAbout = z.infer<typeof BackupAboutSchema>;

/** What took the place of what is there now, kept until they delete it. */
export const SetAsideSchema = z.object({
  id: z.string().regex(/^[\w-]+$/),
  at: z.iso.datetime(),
  projects: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
});
export type SetAside = z.infer<typeof SetAsideSchema>;

/** Backing up, and putting one back. */
export const BackupStateSchema = z.object({
  /**
   * What is going on now, from 0 to 1. At 1, a restore has everything ready, and this server makes
   * room for another one: the window lets go of it, and starts anew with the next.
   */
  job: z
    .object({ kind: z.enum(['save', 'restore']), fraction: z.number().min(0).max(1) })
    .nullable(),
  /** Why the last one did not work, and when that was: two can be alike. */
  problem: z
    .object({
      kind: z.enum(['save', 'restore']),
      at: z.iso.datetime(),
      error: ServerMessageSchema,
    })
    .nullable(),
  lastSavedAt: z.iso.datetime().nullable(),
  /** Files that were gone already, and so are not in the one just made. */
  missing: z.number().int().nonnegative(),
  /** The newest first. */
  setAside: z.array(SetAsideSchema),
});
export type BackupState = z.infer<typeof BackupStateSchema>;

/** To the desktop shell: start another server, since other data was made ready for it. */
export const RestartRequestSchema = z.object({ kind: z.literal('restart.request') });
export type RestartRequest = z.infer<typeof RestartRequestSchema>;
