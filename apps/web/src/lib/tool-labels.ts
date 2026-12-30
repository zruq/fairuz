import { msg, ph, plural } from '@lingui/core/macro';
import {
  APPEND_TO_NOTE_TOOL,
  CHANGE_NOTE_TOOL,
  citedPdf,
  CORRECT_FILES_TOOL,
  DRAW_ON_PAGE_TOOL,
  COMMENT_ON_PASSAGES_TOOL,
  MARK_PASSAGES_TOOL,
  markdownToPlainLine,
  MERGE_TOPICS_TOOL,
  type MessageStep,
  PROPOSE_SETUP_TOOL,
  REVIEW_WORK_TOOL,
  READ_WITH_HELPERS_TOOL,
  type ReadingLimit,
  SAVE_QUIZ_TOOL,
  searchHitPdfs,
  type StepTarget,
  stepTargetFor,
  SUGGEST_FILE_TITLES_TOOL,
  SUGGEST_STARTS_TOOL,
  SUGGEST_TO_REMEMBER_TOOL,
  NOTE_ABOUT_FILES_TOOL,
  UPDATE_PURPOSE_TOOL,
  WEB_SEARCH_TOOL,
} from '@fairuz/contracts';
import { i18n } from '../i18n/i18n.ts';
import { allPlugins } from '../plugins/plugins.ts';
import { pageName, pageSpan } from './page-names.ts';

/**
 * Plain-language descriptions of the tutor's tool use, for people in any field of study.
 * Never surface raw tool names, JSON or exit codes in the conversation. Translated per call, so
 * they follow the active UI language.
 */

/** CLI providers report MCP tools as e.g. `mcp__fairuz__read_pdf_page`; keep the last segment. */
export function baseToolName(toolName: string): string {
  const parts = toolName.split('__');
  return parts[parts.length - 1] ?? toolName;
}

/** The page a tool worked on, by the name the learner sees. */
function pageOf(input: unknown): string | null {
  if (!input || typeof input !== 'object') return null;
  const record = input as Record<string, unknown>;
  const value = record.pageNum ?? record.page ?? record.page_num;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return pageName(typeof record.resourceId === 'string' ? record.resourceId : null, value);
}

/** The pages a step read or looked at, when it was several: “12–26”. */
function pageRunOf(input: unknown, read?: MessageStep['pages']): string | null {
  const record = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const from = read?.from ?? record.pageNum;
  const to = read?.to ?? record.toPage;
  if (typeof from !== 'number' || typeof to !== 'number' || to <= from) return null;
  const pdf = typeof record.resourceId === 'string' ? record.resourceId : null;
  return pageSpan(pdf, from, to);
}

/** Why the tutor stopped reading, once per reply however many pages it was refused. */
export function describeReadingLimit(limit: ReadingLimit): string {
  switch (limit) {
    case 'reply':
      return i18n._(
        msg({
          message: `Reached the reading limit for one reply`,
          comment:
            'The tutor may only read so many PDF pages per reply; it can go on in the next one',
        }),
      );
    case 'chat':
      return i18n._(msg`Reached the reading limit for this chat. A new chat can read more.`);
  }
}

/** What a step worked on. Live steps store none yet; most tools name it in their input. */
export function stepTarget(step: MessageStep): StepTarget | null {
  if (step.isError) return null;
  return step.target ?? stepTargetFor(baseToolName(step.toolName), step.input, step.output);
}

/** The PDF a reply with these steps cites, while it is being written. A saved one says so itself. */
export function citedBySteps(
  steps: readonly MessageStep[],
  fallback: string | null,
): string | null {
  return citedPdf(
    steps.map((step) => ({
      target: stepTarget(step) ?? undefined,
      foundIn:
        step.foundIn ??
        (step.isError ? [] : searchHitPdfs(baseToolName(step.toolName), step.output)),
    })),
    fallback,
  );
}

function queryOf(input: unknown): string | null {
  if (!input || typeof input !== 'object') return null;
  const value = (input as Record<string, unknown>).query;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

const MAX_SITE_CHARS = 32;

/** The site an address is on, without `www.`. A long one keeps its end, which says whose it is. */
export function siteOf(url: unknown): string | null {
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  const site = new URL(url).hostname.replace(/^www\./, '');
  if (site.length > MAX_SITE_CHARS) return `…${site.slice(1 - MAX_SITE_CHARS)}`;
  return site || null;
}

/** A web search, or the stored copy of a page that ChatGPT opened from one. */
function describeWebLookup(input: unknown): string {
  const site = siteOf((input as { url?: unknown } | null | undefined)?.url);
  if (site) {
    return i18n._(
      msg({
        message: `Looked at a web page on ${site}`,
        comment: '{site} is a site’s address, e.g. “en.wikipedia.org”',
      }),
    );
  }
  const query = queryOf(input);
  return query
    ? i18n._(
        msg({
          message: `Searched the web for “${query}”`,
          comment: 'What the tutor searched the web for, word for word',
        }),
      )
    : i18n._(msg`Searched the web`);
}

/** A search in what the learner has, or a look through it by date. */
function describeFinding(input: unknown): string {
  const query = queryOf(input);
  switch ((input as { kind?: unknown } | null | undefined)?.kind) {
    case 'chat':
      return query
        ? i18n._(
            msg({
              message: `Searched your chats for “${query}”`,
              comment: 'What the tutor searched for in the other chats of the project',
            }),
          )
        : i18n._(msg`Looked through your chats`);
    case 'note':
      return query
        ? i18n._(
            msg({
              message: `Searched your notes for “${query}”`,
              comment: 'What the tutor searched for in the notes of the project',
            }),
          )
        : i18n._(msg`Looked through your notes`);
    case 'highlight':
      return query
        ? i18n._(
            msg({
              message: `Searched your highlights for “${query}”`,
              comment: 'What the tutor searched for in the highlights of the project',
            }),
          )
        : i18n._(msg`Looked through your highlights`);
    default:
      return query
        ? i18n._(
            msg({
              message: `Searched your project for “${query}”`,
              comment:
                'What the tutor searched for in the notes, highlights, chats and saved work of the project',
            }),
          )
        : i18n._(msg`Looked through your project`);
  }
}

type ToolOutcome = Pick<MessageStep, 'pages' | 'helpers' | 'marked' | 'unmarked'>;

/** What came of it, not what was asked for: a passage that is not found gets no mark. */
function describeMarking(done?: ToolOutcome): string {
  const count = done?.marked?.cropIds.length ?? 0;
  if (count > 0) {
    return i18n._(
      msg({
        message: plural(count, { one: 'Marked # passage', other: 'Marked # passages' }),
        comment: 'The tutor marked passages in a file',
      }),
    );
  }
  return done?.unmarked
    ? i18n._(msg`Removed marks from a file`)
    : i18n._(
        msg({
          message: 'Looked for passages to mark',
          comment: 'The tutor is looking in a file, or found none of them',
        }),
      );
}

/** What came of it, as with marks. */
function describeCommenting(done?: ToolOutcome): string {
  const count = done?.marked?.cropIds.length ?? 0;
  if (count > 0) {
    return i18n._(
      msg({
        message: plural(count, { one: 'Wrote # comment', other: 'Wrote # comments' }),
        comment: 'The tutor wrote comments on passages in a file',
      }),
    );
  }
  return done?.unmarked
    ? i18n._(msg`Removed comments from a file`)
    : i18n._(
        msg({
          message: 'Looked for passages to comment on',
          comment: 'The tutor is looking in a file, or found none of them',
        }),
      );
}

/** What helpers read, and on which model once that is known. */
function describeHelpers(input: unknown, helpers?: MessageStep['helpers']): string {
  const parts = (input as { parts?: unknown } | null | undefined)?.parts;
  const asked = (Array.isArray(parts) ? (parts as unknown[]) : []).reduce<number>((sum, part) => {
    const { pageNum, toPage } = (part ?? {}) as Record<string, unknown>;
    return typeof pageNum === 'number' && typeof toPage === 'number' && toPage >= pageNum
      ? sum + toPage - pageNum + 1
      : sum;
  }, 0);
  const pages = helpers?.pages ?? asked;
  const model = helpers?.model;
  return model
    ? i18n._(
        msg({
          message: `${plural(pages, { one: 'Helpers read # page', other: 'Helpers read # pages' })} (${model})`,
          comment:
            'Helpers are short separate AI runs that read PDFs for the tutor; {model} is the model they used, e.g. “Haiku 5.5”',
        }),
      )
    : i18n._(
        msg({
          message: plural(pages, { one: 'Helpers read # page', other: 'Helpers read # pages' }),
          comment: 'Helpers are short separate AI runs that read PDFs for the tutor',
        }),
      );
}

/** A note that is named by its passage is a comment, as the learner calls it. */
const isComment = (input: unknown): boolean =>
  typeof (input as { cropId?: unknown } | null)?.cropId === 'string';

/**
 * `target` is the item the step worked on, for steps that name it; `done` what its result says: the
 * pages it returned, which can be fewer than it asked for, what helpers read, or what was marked.
 */
export function describeToolCall(
  toolName: string,
  input: unknown,
  target?: StepTarget | null,
  done?: ToolOutcome,
): string {
  const page = pageOf(input);
  const pages = pageRunOf(input, done?.pages);
  switch (baseToolName(toolName)) {
    case 'read_pdf_page':
      if (pages) {
        return i18n._(
          msg({ message: `Read pages ${pages}`, comment: '{pages} is a range such as “12–26”' }),
        );
      }
      return page ? i18n._(msg`Read page ${page}`) : i18n._(msg`Read a page`);
    case 'render_pdf_page':
      if (pages) {
        return i18n._(
          msg({ message: `Viewed pages ${pages}`, comment: '{pages} is a range such as “12–26”' }),
        );
      }
      return page ? i18n._(msg`Viewed page ${page}`) : i18n._(msg`Viewed a page`);
    case 'crop_region':
      return page
        ? i18n._(msg`Inspected region on page ${page}`)
        : i18n._(msg`Inspected a page region`);
    case 'search_pages': {
      const query = queryOf(input);
      return query
        ? i18n._(
            msg({
              message: `Searched your sources for “${query}”`,
              comment: 'What the tutor searched for in the learner’s PDFs',
            }),
          )
        : i18n._(msg`Searched your sources`);
    }
    case READ_WITH_HELPERS_TOOL:
      return describeHelpers(input, done?.helpers);
    case WEB_SEARCH_TOOL:
      return describeWebLookup(input);
    case 'get_project_context':
      return i18n._(msg`Looked at what is in the project`);
    case 'get_weak_spots':
      return i18n._(msg`Checked your weak spots`);
    case 'get_artifact':
      return i18n._(msg`Viewed saved item`);
    case 'get_quiz_results':
      return i18n._(msg`Reviewed quiz results`);
    case SAVE_QUIZ_TOOL:
      return i18n._(msg`Saved to project`);
    case MERGE_TOPICS_TOOL:
      return i18n._(
        msg({
          message: 'Merged two topics',
          comment: 'The tutor found two names for one topic of the quizzes',
        }),
      );
    case UPDATE_PURPOSE_TOOL:
      return i18n._(msg`Went over what this project is for`);
    case NOTE_ABOUT_FILES_TOOL:
      return i18n._(msg`Went over what Fairuz knows about your files`);
    case 'log_mistake':
      return i18n._(msg`Flagged a mistake`);
    case 'run_python_sandbox':
      return i18n._(msg`Ran a calculation`);
    case 'read_plugin_item':
      return i18n._(
        target?.title ? msg`Viewed “${ph({ title: target.title })}”` : msg`Viewed an item`,
      );
    case 'read_note':
      return i18n._(msg`Read your notes`);
    case APPEND_TO_NOTE_TOOL:
      return i18n._(isComment(input) ? msg`Wrote a comment` : msg`Added to your notes`);
    case CHANGE_NOTE_TOOL:
      return i18n._(msg`Changed your notes`);
    case 'open_item': {
      const title = target?.title;
      const openedPage = target?.page;
      const printedPage = target?.printedPage;
      if (!title) return i18n._(msg`Opened an item`);
      if (openedPage && printedPage) {
        return i18n._(
          msg({
            message: `Opened “${title}”, page ${printedPage} (PDF page ${openedPage})`,
            comment:
              'The tutor opened a PDF; {printedPage} is the number printed in the book (“42”, “xii”), {openedPage} the page count in the file',
          }),
        );
      }
      return openedPage
        ? i18n._(
            msg({
              message: `Opened “${title}”, page ${openedPage}`,
              comment: 'The tutor opened a PDF for the learner; {title} is its name',
            }),
          )
        : i18n._(
            msg({
              message: `Opened “${title}”`,
              comment:
                'The tutor opened something in the project by its name, such as a note, a saved item or a chat',
            }),
          );
    }
    case 'ask_learner':
      return i18n._(msg`Asked you a question`);
    case CORRECT_FILES_TOOL:
      return i18n._(msg`Chose how to read your files`);
    case PROPOSE_SETUP_TOOL:
      return i18n._(msg`Proposed a setup`);
    case REVIEW_WORK_TOOL:
      return i18n._(msg`Looked over your work`);
    case 'get_pdf_outline':
      return i18n._(msg`Looked at what a file covers`);
    case 'get_recent_activity':
      return i18n._(msg`Looked up where you left off`);
    case 'find_items':
      return describeFinding(input);
    case 'get_reading_time':
      return i18n._(msg`Looked at which pages you had open`);
    case 'read_highlights':
      return i18n._(msg`Read your highlights`);
    case MARK_PASSAGES_TOOL:
      return describeMarking(done);
    case COMMENT_ON_PASSAGES_TOOL:
      return describeCommenting(done);
    case DRAW_ON_PAGE_TOOL:
      return page
        ? i18n._(
            msg({
              message: `Drew on page ${page}`,
              comment: 'A step of the tutor: it drew on a page of a file',
            }),
          )
        : i18n._(msg`Drew on a page`);
    case SUGGEST_FILE_TITLES_TOOL:
      return i18n._(msg`Suggested names for your files`);
    case SUGGEST_STARTS_TOOL:
      return i18n._(msg`Suggested what to do next`);
    case SUGGEST_TO_REMEMBER_TOOL:
      return i18n._(msg`Suggested something to remember`);
    case 'update_mistake':
      switch ((input as { resolved?: unknown } | null | undefined)?.resolved) {
        case true:
          return i18n._(msg`Put a mistake away`);
        case false:
          return i18n._(msg`Took a mistake up again`);
        default:
          return i18n._(msg`Changed the page of a mistake`);
      }
    case 'read_chat':
      return i18n._(msg`Read another chat`);
    default:
      return i18n._(pluginToolLabel(baseToolName(toolName)) ?? msg`Used a tool`);
  }
}

/** What it was to make or change, by the name it was to have, or the one it has. */
function nameOfWork(
  toolName: string,
  input: unknown,
  itemTitle?: (target: StepTarget) => string | undefined,
): string | undefined {
  const sent = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const said = [sent.title, sent.noteTitle, sent.boardTitle, sent.topic].find(
    (name): name is string => typeof name === 'string' && name.trim() !== '',
  );
  if (said) return markdownToPlainLine(said);
  const target =
    typeof sent.itemId === 'string'
      ? ({ kind: 'plugin_item', id: sent.itemId } as const)
      : stepTargetFor(toolName, input);
  return target ? itemTitle?.(target) : undefined;
}

/** Of a run of Python, where the learner sees what it drew. */
export const describePlot = (): string => i18n._(msg`Plotted a graph`);

/**
 * What did not work, in words of its own: “Saved” is no word for something that is lost. One that only
 * looks something up shares its words with others, since the tutor goes on without it.
 */
export function describeFailure(
  toolName: string,
  input: unknown,
  itemTitle?: (target: StepTarget) => string | undefined,
): string {
  const tool = baseToolName(toolName);
  const title = nameOfWork(tool, input, itemTitle);
  switch (tool) {
    case SAVE_QUIZ_TOOL:
      return i18n._(title ? msg`Couldn’t save the quiz “${title}”` : msg`Couldn’t save a quiz`);
    case 'log_mistake':
      return i18n._(
        title ? msg`Couldn’t save the mistake “${title}”` : msg`Couldn’t save a mistake`,
      );
    case 'update_mistake':
      return i18n._(msg`Couldn’t change the page of a mistake`);
    case APPEND_TO_NOTE_TOOL:
    case CHANGE_NOTE_TOOL:
      if (isComment(input)) return i18n._(msg`Couldn’t write a comment`);
      return i18n._(
        title ? msg`Couldn’t write in the note “${title}”` : msg`Couldn’t write in your notes`,
      );
    case MERGE_TOPICS_TOOL:
      return i18n._(msg`Couldn’t merge two topics`);
    case UPDATE_PURPOSE_TOOL:
      return i18n._(msg`Couldn’t write down what this project is for`);
    case NOTE_ABOUT_FILES_TOOL:
      return i18n._(msg`Couldn’t write down what Fairuz learned about your files`);
    case MARK_PASSAGES_TOOL:
      return i18n._(msg`Couldn’t mark passages in a file`);
    case COMMENT_ON_PASSAGES_TOOL:
      return i18n._(msg`Couldn’t write a comment`);
    case CORRECT_FILES_TOOL:
      return i18n._(msg`Couldn’t change how your files are read`);
    case PROPOSE_SETUP_TOOL:
      return i18n._(msg`Couldn’t propose a setup`);
    case REVIEW_WORK_TOOL:
      return i18n._(msg`Couldn’t look over your work`);
    case SUGGEST_FILE_TITLES_TOOL:
      return i18n._(msg`Couldn’t suggest names for your files`);
    case SUGGEST_STARTS_TOOL:
      return i18n._(msg`Couldn’t suggest what to do next`);
    case SUGGEST_TO_REMEMBER_TOOL:
      return i18n._(msg`Couldn’t suggest something to remember`);
    case 'ask_learner':
      return i18n._(msg`Couldn’t ask you a question`);
    case 'run_python_sandbox':
      return i18n._(msg`A calculation didn’t work`);
    case 'open_item':
      return i18n._(title ? msg`Couldn’t open “${title}”` : msg`Couldn’t open an item`);
    case READ_WITH_HELPERS_TOOL:
      return i18n._(
        msg({
          message: 'Helpers couldn’t read the pages',
          comment: 'Helpers are short separate AI runs that read PDFs for the tutor',
        }),
      );
    case 'read_pdf_page':
    case 'render_pdf_page':
    case 'crop_region': {
      const [page, pages] = [pageOf(input), pageRunOf(input)];
      if (pages) {
        return i18n._(
          msg({
            message: `Couldn’t read pages ${pages}`,
            comment: '{pages} is a range such as “12–26”',
          }),
        );
      }
      return i18n._(page ? msg`Couldn’t read page ${page}` : msg`Couldn’t read a page`);
    }
    case WEB_SEARCH_TOOL:
      return i18n._(msg`Couldn’t search the web`);
  }
  if (/^(get|read|find|search)_/.test(tool)) return i18n._(msg`Couldn’t look something up`);
  const plugin = allPlugins().find(({ tools }) => tools?.[tool]);
  if (!plugin) return i18n._(msg`Something didn’t work`);
  // Its own words are for what it did, and it can have been to read, to make or to change something.
  return title
    ? i18n._(
        msg({
          message: `Something didn’t work with “${title}”`,
          comment:
            'The tutor could not make, change or read a map, a glossary, a study plan or the like',
        }),
      )
    : i18n._(
        msg({
          message: `Something didn’t work in “${ph({ plugin: i18n._(plugin.name) })}”`,
          comment: '{plugin} is the name of a plugin, such as “Study plans” or “Whiteboards”',
        }),
      );
}

const pluginTool = (toolName: string) =>
  allPlugins().find(({ tools }) => tools?.[toolName])?.tools?.[toolName];
export const isPluginTool = (toolName: string): boolean =>
  pluginTool(baseToolName(toolName)) !== undefined;
/** Also of a plugin that is off: the chat still says what was done. */
const pluginToolLabel = (toolName: string) => pluginTool(toolName)?.label;

const READS_PAGES: ReadonlySet<string> = new Set([
  'read_pdf_page',
  'render_pdf_page',
  'crop_region',
]);
const LOOKS_UP: ReadonlySet<string> = new Set([
  ...READS_PAGES,
  'read_highlights',
  'search_pages',
  'find_items',
  'read_note',
  'read_chat',
  'read_plugin_item',
  'get_artifact',
  WEB_SEARCH_TOOL,
]);

/** Only that something was looked up, not what or on which page. Null for a tool that does something else. */
export function describeLookup(
  toolName: string,
  input: unknown,
  hasFailed: boolean,
): string | null {
  const tool = baseToolName(toolName);
  if (!LOOKS_UP.has(tool)) return null;
  if (hasFailed) return describeFailure(tool, {});
  if (READS_PAGES.has(tool)) return i18n._(msg`Looked into your files`);
  // Whether it searched the notes or the chats can be said.
  const { kind } = (input ?? {}) as { kind?: unknown };
  return describeToolCall(tool, { kind });
}

/** What the tutor is doing, for a tool that takes long. Null for one that has only a word for it done. */
export function describeUnderWay(toolName: string, input?: unknown): string | null {
  // It can wait for the marks.
  if (baseToolName(toolName) === 'get_quiz_results') return i18n._(msg`Reviewing quiz results`);
  // It looks at what it drew before the learner sees it.
  if (baseToolName(toolName) === DRAW_ON_PAGE_TOOL) {
    const page = pageOf(input);
    return page
      ? i18n._(
          msg({
            message: `Drawing on page ${page}`,
            comment: 'What the tutor is doing right now, on a page of a file',
          }),
        )
      : i18n._(msg`Drawing on a page`);
  }
  const doing = pluginTool(baseToolName(toolName))?.doing;
  return doing ? i18n._(doing) : null;
}
