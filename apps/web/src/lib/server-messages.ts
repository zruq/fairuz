import type { MessageDescriptor } from '@lingui/core';
import { msg, ph, plural } from '@lingui/core/macro';
import {
  dayOf,
  type KnownServerMessage,
  parseServerMessage,
  type ServerMessage,
  type ServerMessageCode,
  type ServerMessageParams,
} from '@fairuz/contracts';
import { createFormatters } from '../i18n/format.ts';
import { i18n } from '../i18n/i18n.ts';

/**
 * The words for every message the local server sends as a code (`SERVER_MESSAGE_PARAMS` in
 * contracts). Each entry returns lazy descriptors: one, or several whole sentences shown one after
 * the other. Names in params (Claude, Codex) are brands and stay as they are. `now` is for what
 * reads differently once a time in it is over.
 */
type Wording<C extends ServerMessageCode> = (
  params: ServerMessageParams<C>,
  now: number,
) => MessageDescriptor | MessageDescriptor[];

const MINUTE = 60_000;

/** A time to come, with its day when that is not today. Null when it is over. */
function timeToCome(iso: string, now: number): { isToday: boolean; when: string } | null {
  // Up to the next minute, since at the one before the limit still holds.
  const at = new Date(Math.ceil(Date.parse(iso) / MINUTE) * MINUTE);
  if (at.getTime() <= now) return null;
  const isToday = dayOf(at) === dayOf(new Date(now));
  const { date } = createFormatters(i18n.locale);
  const when = isToday
    ? date(at, { timeStyle: 'short' })
    : date(at, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        hour: 'numeric',
        minute: '2-digit',
      });
  return { isToday, when };
}

/** After a sentence that says a limit is reached. `then` is what else there is to do meanwhile. */
function untilReset(iso: string, now: number, then: MessageDescriptor): MessageDescriptor[] {
  const reset = timeToCome(iso, now);
  if (!reset) {
    return [
      msg({
        message: 'It should have reset by now, so try again.',
        comment: '“It” is the usage limit of an AI service, named in the sentence before',
      }),
    ];
  }
  const { isToday, when } = reset;
  const sentence = isToday
    ? msg({
        message: `It resets at ${ph({ time: when })}.`,
        comment:
          '“It” is the usage limit of an AI service, named in the sentence before; time is such as 14:05',
      })
    : msg({
        message: `It resets on ${ph({ day: when })}.`,
        comment:
          '“It” is the usage limit of an AI service, named in the sentence before; day is such as “Friday, January 1 at 14:05”',
      });
  return [sentence, then];
}

const WORDING: { [C in ServerMessageCode]: Wording<C> } = {
  internal_error: () => msg`Something went wrong.`,
  invalid_request: () => msg`This couldn’t be accepted. Check what you entered and try again.`,
  server_shutting_down: () => msg`Fairuz is closing. Open it again to continue.`,

  startup_failed: () => msg`Fairuz couldn’t start.`,
  startup_stopped: () => msg`Fairuz stopped working. Your saved work is safe.`,
  startup_data_too_new: () =>
    msg`Your data was last opened with a newer version of Fairuz. Update Fairuz to open it.`,
  startup_data_unreadable: () =>
    msg`Your data can’t be read. The file may be damaged, but your work may still be recoverable: don’t delete or move anything in the data folder.`,
  startup_data_busy: () =>
    msg`Another program, or another copy of Fairuz, is using your data. Close it, then try again.`,
  startup_data_not_writable: () =>
    msg`Fairuz isn’t allowed to save in its data folder. Allow changes to the folder and its files, then try again.`,
  startup_disk_full: ({ requiredMb, availableMb }) =>
    requiredMb === null || availableMb === null
      ? msg`There isn’t enough free disk space to update your data. Free up some space and try again.`
      : msg({
          message: `Updating your data needs ${requiredMb} MB of free disk space, and only ${availableMb} MB is free. Free up some space and try again.`,
          comment: 'requiredMb and availableMb are numbers of megabytes',
        }),
  startup_update_failed: () =>
    msg`Your data couldn’t be updated for this version. Your work is safe: nothing was changed, and there is a copy in the “backups” folder.`,

  project_not_found: () => msg`This project no longer exists.`,
  resource_not_found: () => msg`This file is no longer in the project.`,
  highlight_not_found: () => msg`This highlight no longer exists.`,
  chat_not_found: () => msg`This chat no longer exists.`,
  setup_outdated: () =>
    msg`This setup can no longer be accepted. The project or the chat has changed since.`,
  message_not_found: () => msg`This message is no longer in the chat.`,
  plugin_item_not_found: () => msg`This no longer exists.`,
  question_stopped: () => msg`Stopped.`,
  tutor_change_gone: () => msg`This version is no longer kept.`,
  plugin_unusable: () =>
    msg({
      message: 'This plugin can’t be used.',
      comment: 'What is wrong with it follows, in English, for whoever made it',
    }),
  plugin_not_one: () => msg`This is not a plugin.`,
  plugin_too_large: () => msg`This plugin is too large.`,
  plugin_needs_newer_fairuz: () => msg`This plugin needs a newer version of Fairuz.`,
  plugin_too_old: () => msg`This plugin was made for an older version of Fairuz.`,
  plugin_changed: () => msg`This plugin has changed since. Look at it again.`,
  plugin_not_trashed: () =>
    msg`The old folder couldn’t be moved to the trash, so nothing was changed.`,
  plugin_backup_failed: () =>
    msg`Your data couldn’t be backed up first, so the plugin was not turned on.`,
  note_not_found: () => msg`This note no longer exists.`,
  drawing_not_found: () => msg`This drawing no longer exists.`,
  artifact_not_found: () => msg`This saved item no longer exists.`,
  day_has_passed: () => msg`That day has passed.`,
  mistake_not_found: () => msg`This mistake is no longer in your list.`,
  quiz_not_found: () => msg`This quiz no longer exists.`,
  quiz_run_not_found: () => msg`This quiz attempt no longer exists.`,
  question_not_found: () => msg`This question is no longer in the quiz.`,
  answer_not_found: () => msg`This answer no longer exists.`,

  file_too_large: ({ maxMb }) =>
    msg({
      message: `This file is too large. The limit is ${maxMb} MB.`,
      comment: 'maxMb is a number of megabytes',
    }),
  upload_failed: () => msg`This file couldn’t be read. Try again.`,
  image_unreadable: ({ page }) =>
    msg({
      message: `Photo ${page} can’t be opened. Remove it, or choose it again.`,
      comment: 'page is the number shown on the photo',
    }),
  file_unreadable: () => msg`This file can’t be opened. It may be damaged or empty.`,
  file_protected: () => msg`This book is copy-protected, so only the store’s own app can open it.`,
  file_locked: () =>
    msg`This file is locked with a password. Save a copy without one and add that instead.`,
  pages_not_made: () => msg`This file couldn’t be turned into pages. Try again.`,

  page_unreachable: () =>
    msg`This page couldn’t be opened. Check the link and your internet connection, then try again.`,
  page_refused: () =>
    msg`This site doesn’t let Fairuz open the page. Open it in your browser, save it as a PDF, and add that.`,
  page_missing: () => msg`There is no page at this link.`,
  page_empty: () =>
    msg`No text was found on this page. Open it in your browser, save it as a PDF, and add that.`,
  link_unsupported: () => msg`This link leads to a kind of file that can’t be added.`,

  office_missing: () => msg`LibreOffice is needed to open this file. Install it, then try again.`,
  office_download_failed: () =>
    msg`LibreOffice couldn’t be downloaded. Check your internet connection, then try again.`,
  office_no_space: ({ neededGb }) =>
    msg({
      message: `There isn’t enough room on your disk for LibreOffice. It needs ${neededGb} GB.`,
      comment: 'neededGb is a number of gigabytes',
    }),
  office_setup_failed: () =>
    msg`LibreOffice couldn’t be set up. Try again, or install it from libreoffice.org.`,

  pdf_file_missing: ({ path }) =>
    msg({
      message: `Can’t find the file at ${path}. It may have been moved or deleted.`,
      comment: 'path is a file location on the learner’s computer',
    }),
  pdf_unreadable: () => msg`This PDF can’t be opened. It may be damaged or password-protected.`,
  page_out_of_range: ({ pageNum, pageCount }) =>
    msg`This file has no page ${pageNum}. Its last page is ${pageCount}.`,
  capture_already_sent: () => msg`This was already sent in the chat, so it can’t be removed.`,
  drawing_empty: () => msg`This image is empty.`,
  drawing_too_large: ({ maxMb }) =>
    msg({
      message: `This image is too large. The limit is ${maxMb} MB.`,
      comment: 'maxMb is a number of megabytes',
    }),

  backup_not_one: () => msg`This isn’t a backup of Fairuz, or the file is damaged.`,
  backup_damaged: () =>
    msg`This backup is damaged, so nothing was changed. Try another copy of it.`,
  backup_too_new: () =>
    msg`This backup is from a newer version of Fairuz. Update Fairuz, then try again.`,
  backup_no_space: ({ neededGb }) =>
    msg`There isn’t enough free space on the disk. This needs ${neededGb} GB.`,
  backup_failed: () => msg`That didn’t work. Nothing was changed.`,
  backup_busy: () => msg`Another backup is still going on.`,
  backup_cut_off: () => msg`Fairuz was closed before the backup was done, so it wasn’t saved.`,
  backup_not_saved: () => msg`Something you wrote isn’t saved yet. Wait a moment, then try again.`,

  chat_busy: () =>
    msg`Fairuz is still replying in this chat. Stop the reply before retrying or editing.`,
  chat_deleted: () => msg`This chat was deleted.`,
  nothing_to_retry: () => msg`There is no unanswered message to retry in this chat.`,
  only_own_messages_editable: () => msg`You can only edit your own messages.`,
  message_empty: () => msg`A message can’t be empty.`,
  result_gone: () =>
    msg`That is no longer finished, or no longer there, so Fairuz can’t go on from it.`,
  only_replies_regenerable: () => msg`Only a reply from Fairuz can be regenerated.`,
  only_latest_reply_regenerable: () => msg`Only the latest reply can be regenerated.`,
  reply_without_question: () => msg`This reply has no question to ask again.`,

  quiz_already_submitted: () => msg`This quiz has already been submitted.`,
  quiz_check_practice_only: () =>
    msg`Only a practice quiz lets you check answers before submitting.`,
  answer_empty: () => msg`Write an answer first.`,
  answer_missing: () => msg`There is no answer to grade.`,
  grading_interrupted: () => msg`Grading stopped before it finished.`,
  grading_unreadable: () => msg`The grading couldn’t be read. Try again.`,
  words_unread: () => msg`Fairuz couldn’t finish reading this. Try again.`,
  note_reply_empty: () => msg`The note came back empty. Try again.`,
  profile_changed: () => msg`Your note was also changed outside Fairuz.`,
  project_text_changed: () => msg`This was also changed somewhere else.`,
  tutor_note_full: ({ note }) =>
    note === 'project'
      ? msg`There is no room left in what you told Fairuz about this project. Shorten it, then try again.`
      : msg`There is no room left in what you told Fairuz about yourself. Shorten it in Settings, then try again.`,

  no_ai_provider: () => msg`No AI provider is set up yet. Choose one in Settings.`,
  provider_unavailable: ({ provider }) =>
    msg({
      message: `${provider} isn’t available. Choose another provider in Settings.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  provider_not_installed: ({ provider }) =>
    msg({
      message: `${provider} isn’t installed yet. Set it up in Settings.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  models_unavailable: ({ provider }) =>
    msg({
      message: `Couldn’t load the list of ${provider} models.`,
      comment: 'provider is an AI service name such as “ChatGPT”',
    }),
  turn_cancelled: () => msg`Reply stopped.`,
  turn_auth_error: ({ provider }) =>
    msg({
      message: `${provider} didn’t accept your sign-in. Check it in Settings, then try again.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  turn_quota_exceeded: ({ provider, resetsAt }, now) =>
    resetsAt
      ? [
          msg({
            message: `You’ve reached your ${provider} usage limit.`,
            comment: 'provider is an AI service name such as “Claude”',
          }),
          ...untilReset(resetsAt, now, msg`Try again then, or switch provider.`),
        ]
      : msg({
          message: `You’ve reached your ${provider} usage limit. Try again after it resets, or switch provider.`,
          comment: 'provider is an AI service name such as “Claude”',
        }),
  turn_rate_limited: ({ provider }) =>
    msg({
      message: `${provider} is busy right now. Try again in a moment.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  turn_failed: ({ provider }) =>
    msg({
      message: `${provider} couldn’t finish this reply.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  turn_timed_out: ({ provider }) =>
    msg({
      message: `${provider} took too long to reply. Try again.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  turn_declined: ({ provider }) =>
    msg({
      message: `${provider} declined to answer this. Rephrase it, or choose another model.`,
      comment: 'provider is the name of an AI service, e.g. Anthropic',
    }),
  opencode_model_missing: ({ model }) =>
    msg({
      message: `OpenCode doesn’t have the model ${model} right now. Choose another one.`,
      comment: 'model is the ID of an AI model, such as ollama/qwen3:8b',
    }),
  opencode_choose_model: () =>
    msg`Fairuz couldn’t find out which model OpenCode starts with. Choose one, then try again.`,
  opencode_sign_in_refused: () =>
    msg`The service of this model didn’t accept your sign-in or key. Connect it again in OpenCode, then try again.`,
  opencode_quota_exceeded: ({ resetsAt }, now) =>
    resetsAt
      ? [
          msg`You’ve used up your limit at the service of this model.`,
          ...untilReset(resetsAt, now, msg`Try again then, or choose another model.`),
        ]
      : msg`You’ve used up your limit or credit at the service of this model. Choose another one, or try again later.`,
  opencode_rate_limited: ({ resetsAt }, now) => {
    const again = resetsAt ? timeToCome(resetsAt, now) : null;
    if (!again) return msg`The service of this model is busy right now. Try again in a moment.`;
    return again.isToday
      ? msg({
          message: `The service of this model is busy right now. Try again at ${ph({ time: again.when })}.`,
          comment: 'time is such as 14:05',
        })
      : msg({
          message: `The service of this model is busy right now. Try again on ${ph({ day: again.when })}.`,
          comment: 'day is such as “Friday, January 1 at 14:05”',
        });
  },
  opencode_unreachable: () =>
    msg`This model can’t be reached. Check your connection or, for a model on this computer, that its app is running.`,
  opencode_no_tools: () =>
    msg`This model can’t look into your files, because it doesn’t support tools. Choose another one.`,
  opencode_context_full: () =>
    msg`This is more than the model can take in at once. Choose another one, or give a model on this computer a longer context.`,
  turn_action_blocked: () =>
    msg`The reply stopped because an action that isn’t allowed was blocked.`,
  turn_no_reply: () => msg`No reply was written. Try again.`,
  turn_kept_failing: () =>
    msg`Fairuz stopped this reply because the same step kept failing. Try again, or choose another model.`,
  turn_no_reply_after_steps: ({ steps }) =>
    msg({
      message: plural(steps, {
        one: 'Stopped after # step without writing a reply.',
        other: 'Stopped after # steps without writing a reply.',
      }),
      comment: 'Study steps are things the tutor did on the way, such as reading a page',
    }),

  health_ready: () => msg`Signed in and ready.`,
  health_not_signed_in: ({ provider }) =>
    msg({
      message: `Not signed in to ${provider} yet.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  health_not_responding: ({ provider }) =>
    msg({
      message: `${provider} is installed but didn’t respond. Check again, or reinstall it.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  health_sign_in_unknown: ({ provider }) =>
    msg({
      message: `Couldn’t check whether you’re signed in to ${provider}. Check again in a moment.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  health_check_failed: ({ provider }) =>
    msg({
      message: `Couldn’t check ${provider}.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  health_check_timed_out: ({ provider }) =>
    msg({
      message: `${provider} took too long to answer. Check again in a moment.`,
      comment: 'provider is an AI service name such as “Claude”',
    }),
  opencode_no_models: () =>
    msg`OpenCode has no model yet. Connect a service in a terminal, or start a model in Ollama or LM Studio.`,
  opencode_outdated: ({ found: version, oldest }) =>
    msg({
      message: `This is OpenCode ${version}. Fairuz needs ${oldest} or later.`,
      comment: 'version and oldest are version numbers, such as 2.2.7',
    }),
  antigravity_turbo_mode: ({ path }) =>
    msg({
      message: `Turbo mode is on in your Antigravity settings. Fairuz doesn’t use it, but you may want to review ${path}.`,
      comment: 'Turbo mode is an Antigravity setting; path is a settings file',
    }),
  antigravity_outside_access: () =>
    msg`Your Antigravity settings allow access to files outside the project. Fairuz still asks before any such access.`,

  setup_checking: ({ tool }) =>
    msg({
      message: `Checking for ${tool}…`,
      comment: 'Looking for an app that may already be installed, such as “Claude Code”',
    }),
  setup_already_installed: ({ tool, version }) =>
    version ? msg`${tool} is already installed (v${version}).` : msg`${tool} is already installed.`,
  setup_installing: ({ tool, account, downloadMb }) => [
    account
      ? msg({
          message: `Installing ${tool}, the app Fairuz uses for ${account}.`,
          comment: 'e.g. “Installing Codex, the app Fairuz uses for ChatGPT.”',
        })
      : msg`Installing ${tool}.`,
    downloadMb
      ? msg({
          message: `It’s a download of about ${downloadMb} MB, which can take ten minutes or more on a slow connection.`,
          comment: 'downloadMb is a number of megabytes',
        })
      : msg`This can take a few minutes on a slow connection.`,
    msg`You can keep using Fairuz while it runs.`,
  ],
  setup_verifying: ({ tool }) => msg`Making sure ${tool} starts…`,
  setup_installed: ({ tool, version, account }) => [
    version ? msg`${tool} is installed (v${version}).` : msg`${tool} is installed.`,
    ...(account
      ? [
          msg({
            message: `Next, sign in to ${account}.`,
            comment: 'account is an AI service name such as “ChatGPT”',
          }),
        ]
      : []),
  ],
  setup_install_stopped: () => msg`Install stopped.`,
  setup_unsupported: ({ tool }) => msg`${tool} can’t be installed on this system.`,
  setup_installer_not_started: ({ tool }) => msg`The ${tool} installer couldn’t be started.`,
  setup_install_timed_out: ({ tool }) => msg`The ${tool} installer took too long and was stopped.`,
  setup_download_failed: ({ tool }) =>
    msg`Couldn’t download the ${tool} installer. Check your internet connection and try again.`,
  setup_install_failed: ({ tool, exitCode }) =>
    exitCode === null
      ? msg`The ${tool} installer failed.`
      : msg({
          message: `The ${tool} installer failed (exit code ${exitCode}).`,
          comment: 'exitCode is a technical number to quote when asking for help',
        }),
  setup_installed_not_starting: ({ tool }) =>
    msg`The ${tool} installer finished, but Fairuz can’t start it. Restart Fairuz and try again.`,
  sign_in_opening: ({ account }) => msg`Opening the ${account} sign-in page…`,
  sign_in_in_browser: ({ account }) => msg`Finish signing in to ${account} in your browser.`,
  sign_in_checking_code: () => msg`Checking the code…`,
  sign_in_done: ({ account }) => msg`Signed in to ${account}.`,
  sign_in_stopped: () => msg`Sign-in stopped.`,
  sign_in_timed_out: () => msg`Sign-in timed out. Try again.`,
  sign_in_tool_missing: ({ tool }) => msg`${tool} isn’t installed yet. Install it first.`,
  sign_in_failed: ({ account }) => msg`Sign-in to ${account} didn’t finish.`,
  sign_in_code_not_expected: () => msg`No sign-in is waiting for a code. Start signing in again.`,
  sign_out_running: ({ account }) => msg`Signing out of ${account}…`,
  sign_out_failed: ({ account }) => msg`Couldn’t sign out of ${account}. Try again.`,
  uninstall_running: ({ tool }) => msg`Uninstalling ${tool}…`,
  uninstall_failed: ({ tool }) =>
    msg`Couldn’t uninstall ${tool} completely. It may still be open. Close it, then try again.`,

  permission_edit_files: ({ count, files }) =>
    msg({
      message: plural(count, {
        one: `Change # file in the project folder: ${ph({ files })}`,
        other: `Change # files in the project folder: ${ph({ files })}`,
      }),
      comment: 'What the AI provider asks to do; files is a list of file names',
    }),
};

function wordingOf(message: KnownServerMessage, now: number): MessageDescriptor[] {
  // `code` picks both the entry and the shape of `params`, which TypeScript cannot follow here.
  const wording = WORDING[message.code] as (
    params: KnownServerMessage['params'],
    now: number,
  ) => MessageDescriptor | MessageDescriptor[];
  const result = wording(message.params, now);
  return Array.isArray(result) ? result : [result];
}

/**
 * A server message in the interface language. A code this renderer does not know (or params that
 * do not fit it) falls back to the server's English text, so nothing goes blank.
 */
export function describeServerMessage(message: ServerMessage, now = Date.now()): string {
  const known = parseServerMessage(message);
  if (!known) return message.message;
  return wordingOf(known, now)
    .map((descriptor) => i18n._(descriptor))
    .join(' ');
}

/** For places with room for one string: the message, then any raw technical detail below it. */
export function serverMessageText(message: ServerMessage): string {
  const text = describeServerMessage(message);
  return message.detail ? `${text}\n${message.detail}` : text;
}

/**
 * A failed request. `message` is ready to show (translated when the error arrives); `notice` keeps
 * the code and the raw detail for callers that present them separately.
 */
export class RpcError extends Error {
  readonly notice: ServerMessage;

  constructor(notice: ServerMessage) {
    super(serverMessageText(notice));
    this.name = 'RpcError';
    this.notice = notice;
  }
}

/** Why a chat's last turn failed: a translated sentence and, folded away, the raw detail. */
export interface ThreadError {
  /** As it was when it happened: a view that stays shows `threadErrorText`. */
  text: string;
  /** What the server said, when it was the server. */
  notice?: ServerMessage;
  detail: string | null;
  /** Something may be wrong with Fairuz: not with their plan, their account or their connection. */
  isFault: boolean;
}

const NOT_OUR_FAULT = new Set([
  'turn_cancelled',
  'turn_auth_error',
  'turn_quota_exceeded',
  'turn_rate_limited',
  'turn_declined',
  'turn_action_blocked',
  'no_ai_provider',
  'provider_not_installed',
  'opencode_no_models',
  'opencode_outdated',
  'opencode_model_missing',
  'opencode_choose_model',
  'opencode_sign_in_refused',
  'opencode_quota_exceeded',
  'opencode_rate_limited',
  'opencode_unreachable',
  'opencode_no_tools',
  'opencode_context_full',
  'server_shutting_down',
  'chat_busy',
  'result_gone',
]);
/** By its code, or as the AI tools word it. */
const NO_CONNECTION =
  /\b(?:ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|ENETDOWN|ERR_INTERNET_DISCONNECTED|ETIMEDOUT|ECONNRESET|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|connection error|error sending request|no internet|network is unreachable|no such host|could not resolve host|unable to connect|connection refused)\b/iu;

export function threadErrorFromNotice(notice: ServerMessage): ThreadError {
  const isFault = !NOT_OUR_FAULT.has(notice.code) && !NO_CONNECTION.test(notice.detail ?? '');
  return { text: describeServerMessage(notice), notice, detail: notice.detail ?? null, isFault };
}

/** The words for an error that stays in the chat, where a time in them can pass. */
export const threadErrorText = ({ text, notice }: ThreadError, now: number): string =>
  notice ? describeServerMessage(notice, now) : text;

export function threadErrorFrom(err: unknown, fallback: string): ThreadError {
  if (err instanceof RpcError) return threadErrorFromNotice(err.notice);
  return { text: err instanceof Error ? err.message : fallback, detail: null, isFault: true };
}
