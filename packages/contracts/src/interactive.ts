import { z } from 'zod';

/**
 * Activities that the tutor makes: one page of HTML, CSS and JavaScript, shown in
 * a locked frame. They are items of a plugin that comes with Fairuz (`plugins/interactive/`). This is
 * what that, the server and the desktop shell say to each other. A model wrote the code of a page,
 * maybe after reading a file made to mislead it, so nothing it does or says is trusted.
 *
 * What the learner reads never calls one an app: it is something Fairuz makes for them to try.
 */

export const PAGE_TITLE_MAX_CHARS = 120;
export const PAGE_MAX_CHARS = 400_000;
/** What a page can remember. */
export const PAGE_SAVED_MAX_CHARS = 200_000;
/** What a page can say at a time about what was tried in it. */
export const PAGE_REPORT_MAX_CHARS = 1_000;

/** A page as the window hands it to the server, which shows it and keeps nothing of it. */
export const ShowPageInputSchema = z.object({
  title: z.string().max(200),
  page: z.string().min(1).max(PAGE_MAX_CHARS),
  /** What it remembers, as JSON. */
  saved: z.string().max(PAGE_SAVED_MAX_CHARS).nullable(),
});
export type ShowPageInput = z.infer<typeof ShowPageInputSchema>;

/** Where the page is now. The address is the permission to read it, and for nothing else. */
export const ShowPageResultSchema = z.object({ address: z.url() });

// --- Between the window and the page ---

/** Marks the messages of the page; anything else that comes from it is passed over. */
export const PAGE_MESSAGE_MARK = 'fairuz-page';

/** All that a page can tell the window. */
export const PageMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('alive') }),
  z.object({ kind: z.literal('save'), saved: z.string().max(PAGE_SAVED_MAX_CHARS).nullable() }),
  z.object({ kind: z.literal('tried'), text: z.string().trim().max(PAGE_REPORT_MAX_CHARS) }),
  /** The learner came to its end. `text` is how it went, else what was tried last says that. */
  z.object({
    kind: z.literal('done'),
    text: z.string().trim().max(PAGE_REPORT_MAX_CHARS).nullable(),
  }),
  z.object({ kind: z.literal('problem'), text: z.string().trim().min(1).max(500) }),
]);
export type PageMessage = z.infer<typeof PageMessageSchema>;

/** How the page is to look. It is in the address the page is opened with, and sent when it changes. */
export const PageLookSchema = z.object({
  dark: z.boolean(),
  lang: z.string().max(35),
  dir: z.enum(['ltr', 'rtl']),
});
export type PageLook = z.infer<typeof PageLookSchema>;

export const lookQuery = ({ dark, lang, dir }: PageLook): string =>
  new URLSearchParams({ theme: dark ? 'dark' : 'light', lang, dir }).toString();

/** The start of the address of every page, and of nothing else. */
export const INTERACTIVE_PATH = '/interactive/';

// --- Who gets the keys ---

/** Where the mouse was pressed or let go, in CSS pixels of the window. Only the shell knows it all. */
export interface MousePress {
  /** The corner of what got it: the window, a frame, or a list that is open in one. */
  left: number;
  top: number;
  /** Where in it. */
  x: number;
  y: number;
  /** Let go, and not pressed. */
  isRelease: boolean;
}

/** One of the window's shortcuts that was pressed in a page. */
export interface PassedShortcut {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** What the desktop shell does about the keyboard while a page is open (`interactive-frames.ts` there). */
export interface KeyShell {
  /** The page the learner is in, if any. No key reaches another. */
  setIn: (pageId: string | null) => void;
  /** This page has the focus, or was refused a key, though they are not in it. */
  onRefused: (listener: (pageId: string) => void) => () => void;
  /** A key went to a frame that is no page, as after Tab from the last field of one. */
  onLeft: (listener: () => void) => () => void;
  /** The mouse was pressed or let go somewhere, also where the window does not hear of it. */
  onPressed: (listener: (press: MousePress) => void) => () => void;
  /** One of the shortcuts of the window was pressed in this page. */
  onShortcut: (listener: (pageId: string, shortcut: PassedShortcut) => void) => () => void;
}

// --- Trying it out of sight ---

const Target = z.string().trim().min(1).max(300);

/** One thing to do in a page, as the learner would. `on` is the text of a control, or a selector. */
export const PageStepSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('click'), on: Target }),
  z.object({ do: z.literal('type'), text: z.string().max(2000), on: Target.optional() }),
  z.object({ do: z.literal('press'), key: z.string().trim().min(1).max(20) }),
  z.object({
    do: z.literal('drag'),
    on: Target,
    to: Target.optional(),
    byX: z.number().min(-2000).max(2000).default(0),
    byY: z.number().min(-2000).max(2000).default(0),
  }),
  z.object({
    do: z.literal('set'),
    on: Target,
    value: z.union([z.string().max(2000), z.number().transform(String)]),
  }),
  z.object({ do: z.literal('wait'), ms: z.number().min(0).max(5000) }),
]);
export type PageStep = z.infer<typeof PageStepSchema>;
export const TRY_MAX_STEPS = 30;
/** As wide as a tab beside a book. */
export const TRY_WIDTH = 720;

export const TryWidthSchema = z.number().int().min(320).max(1400);

/** Asks the desktop shell to open a page out of sight, use it, and say what came of it. */
export const PageTryRequestSchema = z.object({
  kind: z.literal('page_try.request'),
  id: z.string().regex(/^[a-z0-9]+$/),
  /** Of the local server. The page can load nothing from anywhere else. */
  address: z.string().regex(/^http:\/\/127\.0\.0\.1:\d+\/interactive\//),
  steps: z.array(PageStepSchema).max(TRY_MAX_STEPS),
  width: TryWidthSchema,
});
export type PageTryRequest = z.infer<typeof PageTryRequestSchema>;
/** Nobody waits for it any more. It is answered all the same. */
export const PageTryStopSchema = z.object({
  kind: z.literal('page_try.stop'),
  id: z.string().min(1),
});
export type PageTryStop = z.infer<typeof PageTryStopSchema>;

const textUpTo = (length: number) => z.string().transform((text) => text.slice(0, length));

/** What the shell asks of the page while it tries it. The page can answer anything, at any length. */
export const PageLocatedSchema = z.union([
  z.object({ x: z.number(), y: z.number() }),
  z.object({ problem: textUpTo(500) }),
]);
/** What was wrong with setting a value, if anything. */
export const PageSetSchema = textUpTo(500).nullable();
/** What is not where it was before, in words. */
export const PageMovedSchema = z.array(textUpTo(200)).transform((moved) => moved.slice(0, 5));
export const PageMeasuredSchema = z.object({ text: textUpTo(20_000), isTooWide: z.boolean() });
/** Only the page itself can say this, so it is taken as it comes or not at all. */
export const PageToldSchema = z
  .object({
    tried: textUpTo(PAGE_REPORT_MAX_CHARS).nullable().catch(null),
    saved: textUpTo(PAGE_SAVED_MAX_CHARS).nullable().catch(null),
    done: z.boolean().catch(false),
  })
  .catch({ tried: null, saved: null, done: false });

export const PageTryResultSchema = z.object({
  /** Of the page's own code, and what it asked for that is not there. */
  errors: z.array(z.string()),
  /** The step that could not be done, counted from 1, and why. Those after it were not tried. */
  stoppedAt: z.object({ step: z.number().int().positive(), reason: z.string() }).nullable(),
  /** What is written on the page at the end. */
  text: z.string(),
  /** What it last said the learner did. */
  tried: z.string().nullable(),
  /** What it last asked to have saved. */
  saved: z.string().nullable(),
  /** It said that the learner came to its end. */
  done: z.boolean(),
  /** Something is wider than the page. */
  isTooWide: z.boolean(),
  /** What they look at or use that was somewhere else after a step, and after which. */
  moved: z.array(z.object({ step: z.number().int().positive(), what: z.array(z.string()) })),
  /** A PNG of it, in base64. */
  picture: z.string().nullable(),
});
export type PageTryResult = z.infer<typeof PageTryResultSchema>;

export const PageTryReplySchema = z.object({
  kind: z.literal('page_try.reply'),
  id: z.string().min(1),
  result: PageTryResultSchema,
});
export type PageTryReply = z.infer<typeof PageTryReplySchema>;

/** The window has a page tried, before the learner gets it. */
export const TryPageInputSchema = ShowPageInputSchema.extend({
  /** For stopping it. */
  tryId: z.string().min(1).max(64),
  steps: z.array(PageStepSchema).max(TRY_MAX_STEPS),
  width: TryWidthSchema,
  look: PageLookSchema,
});
export type TryPageInput = z.input<typeof TryPageInputSchema>;
export type TryPageRequest = z.output<typeof TryPageInputSchema>;
/** Null when the server runs without the desktop app, which has the windows for it. */
export const TryPageResultSchema = z.object({ result: PageTryResultSchema.nullable() });
