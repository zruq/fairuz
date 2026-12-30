import { z } from 'zod';

/**
 * Text the local server shows to people (errors, provider status, setup progress) crosses the wire
 * as a stable `code` plus typed `params`; the renderer owns the wording and translates it.
 *
 * To add one: add its code and params here, build it on the server with `serverMessage` /
 * `userError`, and give it a sentence in `apps/web/src/lib/server-messages.ts` (type-checked for
 * exhaustiveness). Params are names, paths, numbers and times, never English words. Codes are stable:
 * some are stored (grading errors).
 */
const none = z.object({});
const provider = z.object({ provider: z.string().min(1) });
const tool = z.object({ tool: z.string().min(1) });
const account = z.object({ account: z.string().min(1) });
const count = z.number().int().nonnegative();
/** When a limit of an AI resets, only where it says so. */
const resetsAt = z.iso.datetime().optional();

export const SERVER_MESSAGE_PARAMS = {
  // Requests
  internal_error: none,
  invalid_request: none,
  server_shutting_down: none,

  // The local server could not start, or stopped (shown on the boot screen)
  startup_failed: none,
  startup_stopped: none,
  startup_data_too_new: none,
  startup_data_unreadable: none,
  startup_data_busy: none,
  startup_data_not_writable: none,
  startup_disk_full: z.object({
    requiredMb: count.nullable(),
    availableMb: count.nullable(),
  }),
  startup_update_failed: none,

  // Something the request names is gone
  project_not_found: none,
  resource_not_found: none,
  highlight_not_found: none,
  chat_not_found: none,
  message_not_found: none,
  plugin_item_not_found: none,
  tutor_change_gone: none,

  // Plugins from outside
  /** What is wrong is in the detail, in English, for whoever wrote it. */
  plugin_unusable: none,
  /** The same, for what the learner can do something about. */
  plugin_not_one: none,
  plugin_too_large: none,
  plugin_needs_newer_fairuz: none,
  plugin_too_old: none,
  /** The plugin in the folder is another one than the learner saw. */
  plugin_changed: none,
  plugin_not_trashed: none,
  plugin_backup_failed: none,

  /** The learner stopped what a plugin was asking the tutor. */
  question_stopped: none,
  note_not_found: none,
  drawing_not_found: none,
  artifact_not_found: none,
  day_has_passed: none,
  mistake_not_found: none,
  quiz_not_found: none,
  quiz_run_not_found: none,
  question_not_found: none,
  answer_not_found: none,

  // Files, highlights and drawings
  file_too_large: z.object({ maxMb: z.number().positive() }),
  upload_failed: none,
  /** `page` counts from 1, in the order the learner gave them. */
  image_unreadable: z.object({ page: count }),
  /** A file of another kind than PDF: broken, or empty. */
  file_unreadable: none,
  file_protected: none,
  /** Its owner locked it with a password. */
  file_locked: none,
  /** A table with more rows or signs than Python can be given. */
  table_too_large: none,
  /** Only the desktop app can lay out text on pages. */
  pages_not_made: none,

  // Web pages
  /** Nobody answered, or not in time. */
  page_unreachable: none,
  /** The site wants a person, an account or a payment first. */
  page_refused: none,
  page_missing: none,
  page_empty: none,
  /** The link leads to a file of a kind that can't be added. */
  link_unsupported: none,

  // LibreOffice, for slides, Word files and older tables
  office_missing: none,
  office_download_failed: none,
  office_no_space: z.object({ neededGb: z.number().positive() }),
  office_setup_failed: none,

  pdf_file_missing: z.object({ path: z.string().min(1) }),
  pdf_unreadable: none,
  page_out_of_range: z.object({ pageNum: z.number().int(), pageCount: count }),
  capture_already_sent: none,
  drawing_empty: none,
  drawing_too_large: z.object({ maxMb: z.number().positive() }),

  // Backups
  /** Not made by Fairuz, or no zip at all. */
  backup_not_one: none,
  /** It is cut off, or something in it is not what was saved. */
  backup_damaged: none,
  /** From a newer Fairuz than this one. */
  backup_too_new: none,
  backup_no_space: z.object({ neededGb: z.number().positive() }),
  /** Writing it, or putting it in place, did not work; the detail says why. */
  backup_failed: none,
  backup_busy: none,
  /** The app was closed before it was done. */
  backup_cut_off: none,
  /** An editor still holds something that the server does not have. */
  backup_not_saved: none,

  // Chats
  chat_busy: none,
  chat_deleted: none,
  nothing_to_retry: none,
  only_own_messages_editable: none,
  message_empty: none,
  /** What a result is about was deleted, or its plugin is off, before the tutor was told. */
  result_gone: none,
  only_replies_regenerable: none,
  only_latest_reply_regenerable: none,
  reply_without_question: none,
  /** A project's setup that was accepted before, or that the chat went on without. */
  setup_outdated: none,

  // Quizzes, notes and study aids
  quiz_already_submitted: none,
  quiz_check_practice_only: none,
  answer_empty: none,
  answer_missing: none,
  grading_interrupted: none,
  grading_unreadable: none,
  /** What the learner explained in their own words was not read to the end. */
  words_unread: none,
  note_reply_empty: none,
  /** The learner's note about themselves was changed elsewhere since it was opened. */
  profile_changed: none,
  /** What a project is for, or how to work in it, was changed elsewhere since it was opened. */
  project_text_changed: none,
  /** No room in a note for the tutor to remember one more line. */
  tutor_note_full: z.object({ note: z.enum(['project', 'everywhere']) }),

  // Asking a provider
  no_ai_provider: none,
  provider_unavailable: provider,
  provider_not_installed: provider,
  models_unavailable: provider,
  turn_cancelled: none,
  turn_auth_error: provider,
  turn_quota_exceeded: provider.extend({ resetsAt }),
  turn_rate_limited: provider,
  turn_failed: provider,
  turn_timed_out: provider,
  turn_action_blocked: none,
  /** The service itself refused to answer, e.g. a safety filter. */
  turn_declined: provider,
  /** OpenCode has other services behind it, so what went wrong is said of the model. */
  opencode_model_missing: z.object({ model: z.string().min(1) }),
  opencode_choose_model: none,
  opencode_sign_in_refused: none,
  opencode_quota_exceeded: z.object({ resetsAt }),
  opencode_rate_limited: z.object({ resetsAt }),
  opencode_unreachable: none,
  opencode_no_tools: none,
  opencode_context_full: none,
  turn_no_reply: none,
  turn_no_reply_after_steps: z.object({ steps: count }),
  /** The AI sent what cannot work again and again, so the app stopped it. */
  turn_kept_failing: none,

  // Provider health
  health_ready: none,
  health_not_signed_in: provider,
  health_not_responding: provider,
  health_sign_in_unknown: provider,
  health_check_failed: provider,
  health_check_timed_out: provider,
  /** Nothing is connected to OpenCode, and no model runs on this computer. */
  opencode_no_models: none,
  opencode_outdated: z.object({ found: z.string().min(1), oldest: z.string().min(1) }),
  antigravity_turbo_mode: z.object({ path: z.string().min(1) }),
  antigravity_outside_access: none,

  // Installing a provider's CLI, signing in, and the way back
  setup_checking: tool,
  setup_already_installed: tool.extend({ version: z.string().nullable() }),
  /** `account` is set when the tool is named differently from the account it signs in to. */
  setup_installing: tool.extend({ account: z.string().nullable() }),
  setup_verifying: tool,
  /** `account` is what comes next to sign in to. Null when Fairuz cannot do that. */
  setup_installed: tool.extend({
    version: z.string().nullable(),
    account: z.string().min(1).nullable(),
  }),
  setup_install_stopped: none,
  setup_unsupported: tool,
  setup_installer_not_started: tool,
  setup_install_timed_out: tool,
  setup_download_failed: tool,
  setup_install_failed: tool.extend({ exitCode: z.number().int().nullable() }),
  setup_installed_not_starting: tool,
  sign_in_opening: account,
  sign_in_in_browser: account,
  sign_in_checking_code: none,
  sign_in_done: account,
  sign_in_stopped: none,
  sign_in_timed_out: none,
  sign_in_tool_missing: tool,
  sign_in_failed: account,
  sign_in_code_not_expected: none,
  sign_out_running: account,
  sign_out_failed: account,
  uninstall_running: tool,
  uninstall_failed: tool,

  // Approval dialog
  permission_edit_files: z.object({ count, files: z.string() }),
} satisfies Record<string, z.ZodObject>;

export type ServerMessageCode = keyof typeof SERVER_MESSAGE_PARAMS;
export type ServerMessageParams<C extends ServerMessageCode> = z.infer<
  (typeof SERVER_MESSAGE_PARAMS)[C]
>;

/** A message with a known code, discriminated so `params` follows `code`. */
export type KnownServerMessage = {
  [C in ServerMessageCode]: { code: C; params: ServerMessageParams<C> };
}[ServerMessageCode];

/** The wire shape. `code` stays open so a renderer can show a code it does not know. */
export const ServerMessageSchema = z.object({
  code: z.string().min(1),
  params: z.record(z.string(), z.unknown()).default({}),
  /** English, for logs and for renderers that do not know `code`. */
  message: z.string().min(1),
  /** Raw output of a CLI, API or library, shown as it is under the message. Never translated. */
  detail: z.string().min(1).optional(),
});
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

export function serverMessage<C extends ServerMessageCode>(
  code: C,
  params: ServerMessageParams<C>,
  message: string,
  detail?: string | null,
): ServerMessage {
  const raw = detail?.trim();
  return { code, params, message, ...(raw ? { detail: raw } : {}) };
}

/** The message with its params checked, or null for an unknown code or params that do not fit. */
export function parseServerMessage(
  message: Pick<ServerMessage, 'code' | 'params'>,
): KnownServerMessage | null {
  if (!Object.hasOwn(SERVER_MESSAGE_PARAMS, message.code)) return null;
  const code = message.code as ServerMessageCode;
  const parsed = SERVER_MESSAGE_PARAMS[code].safeParse(message.params);
  return parsed.success ? ({ code, params: parsed.data } as KnownServerMessage) : null;
}
