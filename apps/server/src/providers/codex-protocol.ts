/**
 * Hand-written Zod schemas for the subset of the Codex `app-server` JSON-RPC protocol Fairuz uses.
 * Built against `codex app-server generate-ts` from `codex-cli 0.179.0` (as of 2026-12-21).
 * Every schema is permissive (`passthrough`, optional fields) so upstream protocol churn degrades
 * to "field ignored" rather than a crashed turn.
 */
import { z } from 'zod';

/** JSON-RPC envelope. Codex omits `"jsonrpc": "2.0"` on the wire, so nothing here is required. */
export const CodexRpcMessageSchema = z
  .object({
    id: z.union([z.number(), z.string()]).optional(),
    method: z.string().optional(),
    params: z.unknown().optional(),
    result: z.unknown().optional(),
    error: z
      .object({
        code: z.number().optional(),
        message: z.string().optional(),
        data: z.unknown().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
export type CodexRpcMessage = z.infer<typeof CodexRpcMessageSchema>;

/** `CodexErrorInfo`: a camelCase string or a one-key object such as `{ httpConnectionFailed: { httpStatusCode } }`. */
export const CodexErrorInfoSchema = z.union([z.string(), z.record(z.string(), z.unknown())]);

export const CodexTurnErrorSchema = z
  .object({
    message: z.string().optional(),
    codexErrorInfo: CodexErrorInfoSchema.nullable().optional(),
    additionalDetails: z.string().nullable().optional(),
  })
  .passthrough();
export type CodexTurnError = z.infer<typeof CodexTurnErrorSchema>;

export const CodexTurnSchema = z
  .object({
    id: z.string(),
    status: z.string().optional(),
    error: CodexTurnErrorSchema.nullable().optional(),
  })
  .passthrough();

export const CodexThreadSchema = z
  .object({
    id: z.string().min(1),
    model: z.string().nullable().optional(),
  })
  .passthrough();

/** `thread/start` and `thread/resume` responses. */
export const CodexThreadResponseSchema = z
  .object({
    thread: CodexThreadSchema,
    model: z.string().nullable().optional(),
  })
  .passthrough();

/** `turn/start` response. */
export const CodexTurnStartResponseSchema = z.object({ turn: CodexTurnSchema }).passthrough();

/** `turn/started` / `turn/completed` notifications. */
export const CodexTurnNotificationSchema = z
  .object({ threadId: z.string(), turn: CodexTurnSchema })
  .passthrough();

/** `item/agentMessage/delta`. */
export const CodexAgentMessageDeltaSchema = z
  .object({
    threadId: z.string(),
    turnId: z.string().optional(),
    itemId: z.string(),
    delta: z.string(),
  })
  .passthrough();

/** `ThreadItem`, keeping only the variants and fields Fairuz reads. */
export const CodexThreadItemSchema = z
  .object({
    type: z.string(),
    id: z.string(),
    // agentMessage
    text: z.string().optional(),
    // mcpToolCall
    server: z.string().optional(),
    tool: z.string().optional(),
    status: z.string().optional(),
    arguments: z.unknown().optional(),
    result: z.unknown().optional(),
    error: z.unknown().optional(),
    // webSearch
    query: z.string().optional().catch(undefined),
    action: z
      .object({
        type: z.string(),
        query: z.string().nullish().catch(undefined),
        queries: z.array(z.string()).nullish().catch(undefined),
        url: z.string().nullish().catch(undefined),
      })
      .passthrough()
      .nullish()
      .catch(undefined),
    results: z.unknown().optional(),
    // fileChange
    changes: z
      .array(z.object({ path: z.string() }).passthrough())
      .optional()
      .catch(undefined),
  })
  .passthrough();
export type CodexThreadItem = z.infer<typeof CodexThreadItemSchema>;

/** `item/started` / `item/completed`. */
export const CodexItemNotificationSchema = z
  .object({
    threadId: z.string(),
    turnId: z.string().optional(),
    item: CodexThreadItemSchema,
  })
  .passthrough();

/** `error` notification (a retryable error has `willRetry: true`). */
export const CodexErrorNotificationSchema = z
  .object({
    error: CodexTurnErrorSchema,
    willRetry: z.boolean().optional(),
    threadId: z.string().optional(),
    turnId: z.string().optional(),
  })
  .passthrough();

/** `item/fileChange/requestApproval` (the paths live on the matching `fileChange` item). */
export const CodexFileChangeApprovalSchema = z
  .object({
    threadId: z.string().optional(),
    turnId: z.string().optional(),
    itemId: z.string(),
    reason: z.string().nullable().optional(),
    grantRoot: z.string().nullable().optional(),
  })
  .passthrough();

/** `item/commandExecution/requestApproval`. */
export const CodexCommandApprovalSchema = z
  .object({
    itemId: z.string().optional(),
    command: z.string().nullable().optional(),
    cwd: z.string().nullable().optional(),
    reason: z.string().nullable().optional(),
  })
  .passthrough();

/** `mcpServer/elicitation/request`; an MCP tool approval carries `_meta.codex_approval_kind: "mcp_tool_call"`. */
export const CodexElicitationRequestSchema = z
  .object({
    threadId: z.string().optional(),
    serverName: z.string().optional(),
    mode: z.string().optional(),
    message: z.string().optional(),
    _meta: z
      .object({
        codex_approval_kind: z.string().optional(),
        tool_name: z.string().optional(),
      })
      .passthrough()
      .nullable()
      .optional()
      .catch(null),
  })
  .passthrough();

/**
 * `account/rateLimits/updated`: how much of each of its limits is used. A turn that ends because one
 * is used up comes with it just before (in the source of `0.179.0` and `0.180.0`).
 */
const CodexRateLimitWindowSchema = z
  .object({
    usedPercent: z.number(),
    /** In seconds since 1970. */
    resetsAt: z.number().nullable().optional().catch(undefined),
  })
  .passthrough()
  .nullable()
  .optional()
  .catch(undefined);
export const CodexRateLimitsNotificationSchema = z
  .object({
    rateLimits: z
      .object({ primary: CodexRateLimitWindowSchema, secondary: CodexRateLimitWindowSchema })
      .passthrough(),
  })
  .passthrough();
export type CodexRateLimits = z.infer<typeof CodexRateLimitsNotificationSchema>['rateLimits'];

/** `account/read` response. An API key in place of a ChatGPT account has neither. */
export const CodexAccountResponseSchema = z
  .object({
    account: z
      .object({
        email: z.string().min(1).nullable().catch(null).default(null),
        planType: z.string().min(1).nullable().catch(null).default(null),
      })
      .passthrough()
      .nullable()
      .catch(null)
      .default(null),
  })
  .passthrough();

/** `model/list` response. */
export const CodexModelListResponseSchema = z
  .object({
    data: z
      .array(
        z
          .object({
            id: z.string().min(1),
            model: z.string().optional(),
            displayName: z.string().optional(),
            description: z.string().optional(),
            hidden: z.boolean().optional(),
            isDefault: z.boolean().optional(),
            inputModalities: z.array(z.string()).optional().catch(undefined),
            supportedReasoningEfforts: z
              .array(z.object({ reasoningEffort: z.string() }).passthrough())
              .optional()
              .catch(undefined),
            defaultReasoningEffort: z.string().optional().catch(undefined),
          })
          .passthrough(),
      )
      .catch([]),
    nextCursor: z.string().nullable().optional(),
  })
  .passthrough();

/** `config/read` response: only the MCP server names matter (to switch each one off). */
export const CodexConfigReadResponseSchema = z
  .object({
    config: z
      .object({
        // No `.catch`: a malformed value must fail the read (and the turn), never parse as "no
        // ambient servers" and leave the learner's own MCP servers switched on. The key itself
        // stays optional: Codex's config type does not declare it (it arrives through the
        // open-ended part, as of codex-cli 0.179.0), so a learner with no servers may not send it.
        mcp_servers: z.record(z.string(), z.unknown()).nullable().optional(),
      })
      .passthrough(),
  })
  .passthrough();
