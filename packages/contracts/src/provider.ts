import { z } from 'zod';
import { ServerMessageSchema } from './server-messages.ts';

export const ProviderIdSchema = z.enum(['antigravity_cli', 'claude_code', 'codex_cli', 'opencode']);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

/**
 * How hard a model thinks, in the provider's own words (`low`, `xhigh`, …). An open string, since
 * providers add levels; the narrow alphabet keeps it safe as a command-line argument.
 */
export const ModelEffortSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/i);
export type ModelEffort = z.infer<typeof ModelEffortSchema>;

/** Which AI answers: the provider, and with which of its models. */
export const AiChoiceSchema = z.object({
  providerId: ProviderIdSchema,
  /** Null is what the provider uses by itself. */
  model: z.string().trim().min(1).nullable(),
  effort: ModelEffortSchema.nullable(),
});
export type AiChoice = z.infer<typeof AiChoiceSchema>;

/** The same as part of a request. What is left out is that of the chat it is for, else of Settings. */
export const AnsweringSchema = z.object({
  providerId: ProviderIdSchema,
  model: AiChoiceSchema.shape.model.optional(),
  effort: AiChoiceSchema.shape.effort.optional(),
});
export type Answering = z.infer<typeof AnsweringSchema>;

export const ProviderModelOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  /** Which service it is of, where one provider reaches several. */
  service: z.string().min(1).optional(),
  supportsVision: z.boolean().optional(),
  /** Effort levels sent apart from the model ID, lowest first. Absent when the model has none. */
  efforts: z.array(ModelEffortSchema).optional(),
  /** The level the provider uses when none is chosen, when it says so. */
  defaultEffort: ModelEffortSchema.optional(),
  /** An older model, listed behind "Older models". */
  isLegacy: z.boolean().optional(),
});
export type ProviderModelOption = z.infer<typeof ProviderModelOptionSchema>;

export const ProviderCapabilitiesSchema = z.object({
  streaming: z.boolean(),
  imageInput: z.boolean(),
  resume: z.boolean(),
  mcp: z.boolean(),
  modelSelection: z.boolean().default(false),
  /** The provider's own web search can run in a tutor's turn. Never emulated where absent. */
  webSearch: z.boolean().optional(),
  permissionModes: z.array(z.string().min(1)),
});
export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

export const ProviderAuthStatusSchema = z.enum([
  'ready',
  'unauthenticated',
  'missing_binary',
  /** It is there, in a version from before the ones Fairuz works with. */
  'outdated',
  /** Being found out, which takes longer. The window is told once it is known (`providers.changed`). */
  'checking',
  'unknown',
]);
export type ProviderAuthStatus = z.infer<typeof ProviderAuthStatusSchema>;

/** Whose plan a CLI uses, as far as it says so itself. Shown in Settings, and kept nowhere. */
export const ProviderAccountSchema = z.object({
  email: z.string().nullable(),
  /** In the vendor's own word, such as `max`. */
  plan: z.string().nullable(),
});
export type ProviderAccount = z.infer<typeof ProviderAccountSchema>;

export const ProviderHealthSchema = z.object({
  providerId: ProviderIdSchema,
  available: z.boolean(),
  version: z.string().nullable(),
  authStatus: ProviderAuthStatusSchema,
  detail: ServerMessageSchema.optional(),
  /** What the learner can run in a terminal to get it ready, where Fairuz cannot do it for them. */
  command: z.string().min(1).optional(),
  /** Left out when it is not signed in, or does not say. */
  account: ProviderAccountSchema.optional(),
  warnings: z.array(ServerMessageSchema).default([]),
});
export type ProviderHealth = z.infer<typeof ProviderHealthSchema>;

/** The CLIs Fairuz can install and, but for OpenCode, sign in to from the app. */
export const SetupProviderIdSchema = z.enum([
  'antigravity_cli',
  'claude_code',
  'codex_cli',
  'opencode',
]);
export type SetupProviderId = z.infer<typeof SetupProviderIdSchema>;

/** What a provider's card can offer: an in-app install (the vendor's own script) and sign-in. */
export const ProviderSetupSupportSchema = z.object({
  canInstall: z.boolean(),
  canSignIn: z.boolean(),
  /** Only what Fairuz installed itself. */
  canUninstall: z.boolean().default(false),
  /** The vendor's install command, shown so a learner can also run it themselves. */
  installCommand: z.string().nullable(),
  /** Its own page on how to get it, for a system it has no script for. */
  guideUrl: z.url().nullable().default(null),
});
export type ProviderSetupSupport = z.infer<typeof ProviderSetupSupportSchema>;

export const ProviderDescriptorSchema = z.object({
  id: ProviderIdSchema,
  displayName: z.string().min(1),
  capabilities: ProviderCapabilitiesSchema,
  health: ProviderHealthSchema,
  setup: ProviderSetupSupportSchema.nullable().default(null),
});
export type ProviderDescriptor = z.infer<typeof ProviderDescriptorSchema>;

export const ProviderSetupOperationSchema = z.enum(['install', 'sign_in', 'sign_out', 'uninstall']);
export type ProviderSetupOperation = z.infer<typeof ProviderSetupOperationSchema>;

export const ProviderSetupPhaseSchema = z.enum([
  'idle',
  'running',
  'succeeded',
  'failed',
  'cancelled',
]);
export type ProviderSetupPhase = z.infer<typeof ProviderSetupPhaseSchema>;

/** The latest install, sign-in or sign-out a provider ran from the app (one at a time for each). */
export const ProviderSetupStateSchema = z.object({
  providerId: SetupProviderIdSchema,
  operation: ProviderSetupOperationSchema.nullable(),
  phase: ProviderSetupPhaseSchema,
  message: ServerMessageSchema.nullable(),
  /** The vendor's sign-in page the CLI printed, offered in case its browser tab did not open. */
  signInUrl: z.url().nullable(),
  /** The CLI is waiting and can take a code the sign-in page shows instead of redirecting back. */
  acceptsCode: z.boolean(),
  /** When the current (or last) operation began, so the card can show how long it has run. */
  startedAt: z.string().nullable(),
  updatedAt: z.string().min(1),
});
export type ProviderSetupState = z.infer<typeof ProviderSetupStateSchema>;

export const PermissionOptionSchema = z.object({
  optionId: z.string().min(1),
  label: z.string().min(1),
  kind: z.enum(['allow_once', 'deny']),
});
export type PermissionOption = z.infer<typeof PermissionOptionSchema>;

export const PermissionRequestSchema = z.object({
  requestId: z.string().min(1),
  sessionId: z.string().min(1),
  turnId: z.string().min(1),
  providerId: ProviderIdSchema,
  toolName: z.string().min(1),
  summary: z.string().min(1),
  /** The summary in the learner's language, when Fairuz wrote it (not the provider). */
  summaryMessage: ServerMessageSchema.optional(),
  targetPath: z.string().nullable().default(null),
  outsideWorkspace: z.boolean().default(false),
  command: z.string().nullable().default(null),
  options: z.array(PermissionOptionSchema).min(1),
});
export type PermissionRequest = z.infer<typeof PermissionRequestSchema>;

export const PermissionDecisionInputSchema = z.object({
  requestId: z.string().min(1),
  decision: z.enum(['allow_once', 'deny']),
  optionId: z.string().min(1).optional(),
});
export type PermissionDecisionInput = z.infer<typeof PermissionDecisionInputSchema>;

const BaseProviderEventSchema = z.object({
  sessionId: z.string().min(1),
  sequence: z.number().int().nonnegative(),
  timestamp: z.string().min(1),
  raw: z.unknown().optional(),
});

const TurnErrorCodeSchema = z.enum([
  'rate_limited',
  'quota_exceeded',
  'auth_error',
  'provider_error',
  'cancelled',
]);

/** Whether the turn failed or was stopped before its reply was done, which can still have text. */
export const isUnfinished = (stopReason: string | null): boolean =>
  TurnErrorCodeSchema.safeParse(stopReason).success;

export const ProviderEventSchema = z.discriminatedUnion('kind', [
  BaseProviderEventSchema.extend({
    kind: z.literal('turn.started'),
    turnId: z.string().min(1),
  }),
  BaseProviderEventSchema.extend({
    kind: z.literal('text.delta'),
    turnId: z.string().min(1),
    delta: z.string(),
  }),
  /** The model writes what it is about to call a tool with, which can take minutes. */
  BaseProviderEventSchema.extend({
    kind: z.literal('tool.writing'),
    turnId: z.string().min(1),
    toolName: z.string().min(1),
  }),
  BaseProviderEventSchema.extend({
    kind: z.literal('tool.call'),
    turnId: z.string().min(1),
    callId: z.string().min(1),
    toolName: z.string().min(1),
    input: z.unknown(),
  }),
  BaseProviderEventSchema.extend({
    kind: z.literal('tool.result'),
    turnId: z.string().min(1),
    callId: z.string().min(1),
    output: z.unknown(),
    isError: z.boolean().default(false),
  }),
  BaseProviderEventSchema.extend({
    kind: z.literal('permission.request'),
    turnId: z.string().min(1),
    request: PermissionRequestSchema,
  }),
  BaseProviderEventSchema.extend({
    kind: z.literal('permission.resolved'),
    turnId: z.string().min(1),
    requestId: z.string().min(1),
    decision: z.enum(['allow_once', 'deny']),
    source: z.enum(['policy', 'user']).optional(),
    reason: z.string().optional(),
  }),
  BaseProviderEventSchema.extend({
    kind: z.literal('turn.completed'),
    turnId: z.string().min(1),
    stopReason: z.string().min(1),
  }),
  BaseProviderEventSchema.extend({
    kind: z.literal('turn.error'),
    turnId: z.string().min(1).optional(),
    code: TurnErrorCodeSchema,
    message: z.string().min(1),
    /** What to tell the learner. The provider manager fills it in when an adapter does not. */
    notice: ServerMessageSchema.optional(),
  }),
]);
export type ProviderEvent = z.infer<typeof ProviderEventSchema>;
