import {
  type PageStep,
  PageStepSchema,
  type PageTryResult,
  parseIfJson,
  PAGE_MAX_CHARS,
  PAGE_REPORT_MAX_CHARS,
  PAGE_TITLE_MAX_CHARS,
  QUIZ_NEXT_STEP_MAX_CHARS,
  TRY_MAX_STEPS,
  TRY_WIDTH,
  type TryPageInput,
  TryWidthSchema,
} from '@fairuz/contracts';
import { getItems, getItemWithData, getWords, type ToolAnswer, type ToolCore } from 'fairuz';
import { server } from 'fairuz/app';
import { z } from 'zod';
import { inTurn } from './in-turn';
import { type PageData, readPage } from './page-data';

/**
 * What the tutor does with activities: it writes a page, has it run out of sight,
 * and the learner gets it once it runs without errors. Until then it is a draft that only the tutor
 * has. Drafts are kept here and not saved: they are of no use after the reply that made them.
 */
interface Draft {
  projectId: string;
  title: string;
  page: string;
  about: PageData['about'];
  nextStep: PageData['nextStep'];
  /** The one it is to change. Null for a new one. */
  itemId: string | null;
}
const drafts = new Map<string, Draft>();
/** What drafts became, for a call that still goes by the draft. */
const became = new Map<string, string>();
const MOST_DRAFTS = 20;

const kind = 'page';

/** Text of the page and errors in an answer: enough to judge it by, not the whole page again. */
const MAX_TEXT_CHARS = 4_000;
const MAX_ERRORS = 8;
const MAX_ERROR_CHARS = 400;
const MAX_SAVED_CHARS = 8_000;
/** Steps after which something had moved. The first ones say enough. */
const MAX_MOVED = 6;
/** What an answer has room for, with all that JSON adds to code. */
const PART_CHARS = 60_000;

const PageSchema = z.string().trim().min(1).max(PAGE_MAX_CHARS);
const StepsSchema = z
  .preprocess(parseIfJson, z.array(PageStepSchema).max(TRY_MAX_STEPS))
  .default([]);
const EditsSchema = z
  .preprocess(
    parseIfJson,
    z.array(z.object({ find: z.string().min(1), replace: z.string() })).max(60),
  )
  .default([]);

/** Cut like that of a quiz. An empty one is none. */
const NextStepSchema = z
  .string()
  .trim()
  .transform((step) => step.slice(0, QUIZ_NEXT_STEP_MAX_CHARS) || null);

const MakeSchema = z.object({
  title: z.string().trim().min(1).max(PAGE_TITLE_MAX_CHARS),
  page: PageSchema,
  about: z
    .object({
      resourceId: z.string().min(1),
      page: z.number().int().positive(),
      passage: z.string().trim().optional(),
    })
    .nullable()
    .default(null)
    .catch(null),
  nextStep: NextStepSchema.nullable().default(null),
  steps: StepsSchema,
});
const WhichShape = {
  itemId: z.string().min(1).optional(),
  draftId: z.string().min(1).optional(),
};
const ChangeSchema = z.object({
  ...WhichShape,
  title: MakeSchema.shape.title.optional(),
  edits: EditsSchema,
  page: PageSchema.optional(),
  /** Left out, it stays as it was. */
  nextStep: NextStepSchema.optional(),
  steps: StepsSchema,
});
const TrySchema = z.object({
  ...WhichShape,
  steps: StepsSchema,
  width: TryWidthSchema.default(TRY_WIDTH),
  dark: z.boolean().default(false),
  fresh: z.boolean().default(false),
});
const ReadSchema = z.object({ ...WhichShape, from: z.number().int().nonnegative().default(0) });

/** The item that a call changes in the end, or its draft while there is none. */
function subjectOf({ itemId, draftId }: { itemId?: string; draftId?: string }): string | undefined {
  if (!draftId) return itemId;
  return became.get(draftId) ?? drafts.get(draftId)?.itemId ?? draftId;
}

/** The one a tool is about, as it is now. */
interface Found extends Draft {
  draftId: string | null;
  saved: string | null;
}

async function find(
  { itemId, draftId }: { itemId?: string; draftId?: string },
  { projectId }: ToolCore,
): Promise<Found> {
  const madeOf = draftId && became.get(draftId);
  if (draftId && !madeOf) {
    const draft = drafts.get(draftId);
    if (!draft || draft.projectId !== projectId) {
      throw new Error(
        'There is no such draft any more. Send the whole page with interactive_make.',
      );
    }
    const saved = draft.itemId ? (await load(draft.itemId, projectId)).saved : null;
    return { ...draft, draftId, saved };
  }
  const id = madeOf ?? itemId;
  if (!id) throw new Error('Say which one: an itemId, or a draftId.');
  const { title, page, about, nextStep, saved } = await load(id, projectId);
  return { projectId, title, page, about, nextStep, saved, itemId: id, draftId: null };
}

async function load(itemId: string, projectId: string): Promise<PageData & { title: string }> {
  const item = await getItemWithData(itemId);
  if (item?.projectId !== projectId || item.kind !== kind) {
    throw new Error(`There is no activity ${itemId} in this project.`);
  }
  const page = readPage(item.data);
  if (!page) throw new Error('There is nothing in it: the learner took back that you made it.');
  return { ...page, title: item.title };
}

/** Has a page used out of sight. When nobody waits for it any more, the window for it is free again. */
async function tryOut(
  { title, page, saved }: Pick<Found, 'title' | 'page' | 'saved'>,
  steps: PageStep[],
  signal: AbortSignal,
  { width = TRY_WIDTH, dark = false } = {},
): Promise<PageTryResult | null> {
  // One that waited for another may not be wanted any more.
  signal.throwIfAborted();
  const tryId = crypto.randomUUID();
  const stop = () => void server.stopTryingPage!(tryId).catch(() => undefined);
  signal.addEventListener('abort', stop, { once: true });
  try {
    const { language: lang, direction: dir } = getWords();
    const input: TryPageInput = {
      tryId,
      title,
      page,
      saved,
      steps,
      width,
      look: {
        dark,
        lang,
        dir,
      },
    };
    return (await server.tryPage!(input)) as PageTryResult | null;
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

export async function make(input: unknown, core: ToolCore): Promise<ToolAnswer> {
  const { title, page, about, nextStep, steps } = MakeSchema.parse(input);
  const found = {
    projectId: core.projectId,
    title,
    page,
    about: about && {
      fileId: about.resourceId,
      page: about.page,
      ...(about.passage && { passage: about.passage }),
    },
    nextStep,
    itemId: null,
    draftId: null,
    saved: null,
  };
  return run(found, steps, core);
}

export async function change(input: unknown, core: ToolCore): Promise<ToolAnswer> {
  const { edits, page, title, nextStep, steps, ...which } = ChangeSchema.parse(input);
  if (!page && edits.length === 0 && nextStep === undefined && !which.draftId) {
    throw new Error('Say what to change: `edits`, a whole `page`, or the `nextStep`.');
  }
  // One after the other, or the second of two changes would not know of the first.
  return inTurn(`interactive:${subjectOf(which)}`, async () => {
    const found = await find(which, core);
    const next = withEdits(page ?? found.page, edits);
    if (next.length > PAGE_MAX_CHARS) {
      throw new Error(`The page would be longer than ${PAGE_MAX_CHARS} characters.`);
    }
    // One that the learner has is renamed by them.
    const named = !found.itemId && title ? { title } : {};
    const planned = nextStep === undefined ? {} : { nextStep };
    return run({ ...found, ...named, ...planned, page: next }, steps, core);
  });
}

/** Runs a page, and gives it to the learner when nothing went wrong. */
async function run(found: Found, steps: PageStep[], core: ToolCore): Promise<ToolAnswer> {
  const { page, about, nextStep: next, title, itemId, draftId } = found;
  // Before it is tried, which takes long.
  if (!itemId && (await isTaken(title, core.projectId))) return needsOtherTitle(found);
  const tried = await tryOut(found, steps, core.signal);
  core.signal.throwIfAborted();
  if (tried && tried.errors.length > 0) {
    const id = draftId ?? newDraftId();
    keepDraft(id, found);
    return answer({ draftId: id }, tried, steps, {
      note: `It did not run without errors, so ${itemId ? 'the learner still has it as it was' : 'the learner has nothing of it yet'}. Put it right with interactive_change and this draftId.`,
    });
  }
  const text = tried?.text ?? '';
  const target = itemId ? { kind, itemId } : { kind, title };
  let hasOther = false;
  const item = await core
    .change(target, (data) => {
      // Made meanwhile, or called by another name than the learner sees, which Fairuz knows too.
      hasOther = !itemId && readPage(data) !== null;
      if (hasOther) throw new Error('This name is taken.');
      const { saved = null, takenSteps = [] } = readPage(data) ?? {};
      return { page, text, about, nextStep: next, takenSteps, saved };
    })
    .catch((err: unknown) => {
      if (hasOther) return null;
      throw err;
    });
  if (!item) return needsOtherTitle(found);
  if (draftId) {
    drafts.delete(draftId);
    became.set(draftId, item.id);
  }
  if (!tried) {
    const note =
      'The learner has it, but it could not be tried: the desktop app is not running. Say so.';
    return { text: JSON.stringify({ itemId: item.id, note }) };
  }
  const neverEnds = next && !tried.done && !SAYS_DONE.test(page);
  const note = [nextStep(tried, steps), neverEnds ? NEVER_DONE : null];
  return answer({ itemId: item.id, ...(next && { nextStep: next }) }, tried, steps, {
    note: note.filter(Boolean).join(' '),
  });
}

export async function tryIt(input: unknown, core: ToolCore): Promise<ToolAnswer> {
  const { steps, width, dark, fresh, ...which } = TrySchema.parse(input);
  const found = await find(which, core);
  const { itemId, draftId } = found;
  const page = fresh ? { ...found, saved: null } : found;
  const tried = await tryOut(page, steps, core.signal, { width, dark });
  if (!tried) throw new Error('It can’t be tried here: the desktop app is not running.');
  const note = !draftId
    ? nextStep(tried, steps)
    : tried.errors.length > 0
      ? 'It is still a draft, which only you have. Put it right with interactive_change.'
      : 'It runs this way, and is still a draft that only you have. interactive_change with this draftId, and nothing to change, runs it once more and gives it to the learner.';
  return answer(draftId ? { draftId } : { itemId: itemId! }, tried, steps, { note });
}

export async function read(input: unknown, core: ToolCore): Promise<string> {
  const { from, ...which } = ReadSchema.parse(input);
  const { page, title, nextStep: next, saved, draftId, itemId } = await find(which, core);
  const end = from + PART_CHARS;
  return JSON.stringify({
    ...(draftId ? { draftId, note: 'A draft: the learner does not have it.' } : { itemId }),
    title,
    ...(next ? { nextStep: next } : {}),
    ...(end < page.length
      ? { goesOn: `This is not all of it: call it again with from ${end}.` }
      : {}),
    page: page.slice(from, end),
    saved: saved && cut(saved, MAX_SAVED_CHARS),
  });
}

const newDraftId = () => `draft_${crypto.randomUUID().slice(0, 8)}`;

/** Kept as a draft, so that only the title has to be sent. */
function needsOtherTitle(found: Found): ToolAnswer {
  const draftId = found.draftId ?? newDraftId();
  keepDraft(draftId, found);
  const note = `Nothing was made: the learner has one called ${JSON.stringify(found.title)} already. Call interactive_change with this draftId and another \`title\`, or change that one instead.`;
  return { text: JSON.stringify({ draftId, note }) };
}

/** As core compares them. */
const named = (title: string) => title.trim().toLocaleLowerCase();

/** Whether the learner has one of that name, with something in it. */
async function isTaken(title: string, projectId: string): Promise<boolean> {
  const items = await getItems({ kind, projectId });
  const same = items.filter((item) => named(item.title) === named(title));
  const all = await Promise.all(same.map(({ id }) => getItemWithData(id)));
  return all.some((item) => item !== null && readPage(item.data) !== null);
}

function keepDraft(
  id: string,
  { projectId, title, page, about, nextStep: next, itemId }: Found,
): void {
  drafts.delete(id);
  drafts.set(id, { projectId, title, page, about, nextStep: next, itemId });
  const [oldest] = drafts.keys();
  if (oldest !== undefined && drafts.size > MOST_DRAFTS) drafts.delete(oldest);
}

const ABOUT_MOVED =
  'This jumped because something near it got longer, came or went. The learner sees that every time. Keep room for it from the start: shorter words in .task, `.swap` for what comes and goes, `min-height: 2lh` for a sentence that changes, a `min-width` for a number that gets longer. Only what they moved themselves may move.';

const isFine = ({ errors, stoppedAt }: PageTryResult) => errors.length === 0 && stoppedAt === null;

const cut = (text: string, length: number) =>
  text.length > length
    ? `${text.slice(0, length)}… (${text.length - length} more characters)`
    : text;

const NOT_LOADED =
  'Nothing loads from the web. On the shelf: shelf/d3.js and shelf/katex.js. Pictures and sounds are drawn or made in the page.';

function answer(
  which: { itemId: string; nextStep?: string } | { draftId: string },
  { errors, stoppedAt, text, tried, saved, done, isTooWide, moved, picture }: PageTryResult,
  steps: readonly PageStep[],
  { note }: { note: string },
): ToolAnswer {
  const isBlocked = errors.some((error) => /content security policy|net::ERR/i.test(error));
  const words = JSON.stringify({
    ...which,
    // First: of a long answer, the end can be cut off.
    note,
    ...(errors.length > 0
      ? { errors: errors.slice(0, MAX_ERRORS).map((error) => cut(error, MAX_ERROR_CHARS)) }
      : {}),
    ...(isBlocked ? { hint: NOT_LOADED } : {}),
    ...(stoppedAt
      ? {
          stoppedAt: {
            step: stoppedAt.step,
            reason: cut(stoppedAt.reason, MAX_ERROR_CHARS),
            did: steps[stoppedAt.step - 1],
          },
        }
      : {}),
    ...(moved.length > 0
      ? {
          moved: moved.slice(0, MAX_MOVED).map(({ step, what }) => ({
            afterStep: step,
            did: steps[step - 1],
            what,
          })),
          aboutMoved: ABOUT_MOVED,
        }
      : {}),
    textOnPage: cut(text, MAX_TEXT_CHARS),
    ...(tried ? { toldAboutTry: cut(tried, PAGE_REPORT_MAX_CHARS) } : {}),
    ...(done ? { saidDone: true } : {}),
    ...(saved ? { savedThen: cut(saved, 1_000) } : {}),
    ...(isTooWide ? { tooWide: 'Something is wider than the page, so it scrolls sideways.' } : {}),
  });
  if (!picture) return { text: words };
  const bytes = Uint8Array.from(atob(picture), (char) => char.charCodeAt(0));
  return { text: words, picture: new Blob([bytes], { type: 'image/png' }) };
}

/** With a next step the page has to say when it is over, or the learner waits for nothing. */
const SAYS_DONE = /\bfairuz\s*\??\.\s*done\b|\bdone\b[^{}]*\}\s*=\s*(?:window\s*\.\s*)?fairuz\b/;
const NEVER_DONE =
  'It has a `nextStep`, but the page never calls fairuz.done(): you will only hear of the end if they press Done. Unless it has no end, call it where they reach the end, and try it with steps until the answer has `saidDone`.';

function nextStep(tried: PageTryResult, steps: readonly PageStep[]): string {
  if (steps.length === 0) {
    return 'It runs. Look at the picture, then use it with interactive_try and `steps`, as the learner will, before you show it.';
  }
  if (isFine(tried) && tried.moved.length > 0) {
    return 'It did all of that, but things jumped: see `moved`. Put that right with interactive_change, check the picture and the text, and then show it with open_item (kind plugin_item, beside true).';
  }
  return isFine(tried)
    ? 'It did all of that. Check the picture and the text: is what it shows true, and easy to use? If not, interactive_change. If so, show it with open_item (kind plugin_item, beside true).'
    : 'The learner has it, but it did not go as you wanted. See whether the step or the page is wrong, and put it right with interactive_change.';
}

/** All of them or none: half a change would leave a page nobody wrote. */
export function withEdits(
  page: string,
  edits: ReadonlyArray<{ find: string; replace: string }>,
): string {
  let changed = page;
  for (const [index, { find: wanted, replace }] of edits.entries()) {
    const at = changed.indexOf(wanted);
    const problem =
      at < 0
        ? 'is not in the page'
        : changed.indexOf(wanted, at + 1) >= 0
          ? 'is there more than once: take more around it'
          : null;
    if (problem) {
      throw new Error(
        `Nothing was changed. Edit ${index + 1}: ${JSON.stringify(cut(wanted, 120))} ${problem}. interactive_read gives the page as it is.`,
      );
    }
    changed = changed.slice(0, at) + replace + changed.slice(at + wanted.length);
  }
  return changed;
}
