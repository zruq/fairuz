import { z } from 'zod';

/** A release's version. It ends up in a web address, so nothing else is let through. */
export const ReleaseVersionSchema = z
  .string()
  .max(64)
  .regex(/^\d+\.\d+\.\d+(-[0-9A-Za-z]+([.-][0-9A-Za-z]+)*)?$/);

export const UpdateErrorSchema = z.enum([
  /** GitHub could not be reached. */
  'offline',
  /** GitHub answered, but not with a release Fairuz can read. There may be none yet. */
  'check_failed',
  'download_failed',
  /** The download is not the file the release describes. */
  'download_damaged',
  'disk_full',
  'install_failed',
]);
export type UpdateError = z.infer<typeof UpdateErrorSchema>;

/**
 * What the desktop shell tells the window about updates. An `error` sits on the state it can be
 * tried again from.
 */
export const UpdateStateSchema = z.discriminatedUnion('phase', [
  /** A checkout, or a build that something else updates. */
  z.object({ phase: z.literal('off') }),
  /** Not checked yet, or not successfully. */
  z.object({ phase: z.literal('idle'), error: UpdateErrorSchema.optional() }),
  z.object({ phase: z.literal('checking') }),
  z.object({ phase: z.literal('up_to_date') }),
  z.object({
    phase: z.literal('available'),
    version: ReleaseVersionSchema,
    /** False where Fairuz cannot replace itself: it can only open the release's page. */
    canInstall: z.boolean(),
    error: UpdateErrorSchema.optional(),
  }),
  z.object({
    phase: z.literal('downloading'),
    version: ReleaseVersionSchema,
    percent: z.number().min(0).max(100),
  }),
  z.object({
    phase: z.literal('ready'),
    version: ReleaseVersionSchema,
    error: UpdateErrorSchema.optional(),
  }),
  /** Preparing to restart, which can include asking for the system's password. */
  z.object({ phase: z.literal('installing'), version: ReleaseVersionSchema }),
]);
export type UpdateState = z.infer<typeof UpdateStateSchema>;

/** What a restart would interrupt. */
export const ServerActivitySchema = z.object({
  /** The tutor is replying, or a study aid is being generated. */
  turn: z.boolean(),
  install: z.boolean(),
  signIn: z.boolean(),
  /** A backup is being made or put back. */
  backup: z.boolean(),
});
export type ServerActivity = z.infer<typeof ServerActivitySchema>;
