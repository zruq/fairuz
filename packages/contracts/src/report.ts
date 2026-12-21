import { z } from 'zod';

/** Where a report ends up, for whoever sends it by hand. */
export const CONTACT_ADDRESS = 'hello@fairuz.app';
/** Who makes Fairuz, on X. */
export const MAKER_ON_X = { handle: '@z4uqv', url: 'https://x.com/z4uqv' };

/** Takes a report and passes it on as an email (`apps/reports`). It keeps nothing. */
export const REPORTS_URL = 'https://reports.fairuz.app/';

export const REPORT_MAX = {
  text: 10_000,
  email: 254,
  details: 40_000,
  /** Of the picture as text. */
  picture: 4_000_000,
};

/** Forgiving: it only has to be something that can be answered. */
export const REPORT_EMAIL =
  /^[^\s\p{Cc}@<>"(),:;[\]\\]+@[^\s\p{Cc}@<>"(),:;[\]\\]+\.[^\s\p{Cc}@<>"(),:;[\]\\]+$/u;

/**
 * What goes out when somebody presses Send, and nothing else. All of it was on their screen,
 * where they could change it or take it out.
 */
export const ReportSchema = z.strictObject({
  kind: z.enum(['problem', 'idea']),
  /** Can be empty for a problem: after a crash there may be nothing to say. */
  text: z.string().max(REPORT_MAX.text),
  email: z.string().max(REPORT_MAX.email).regex(REPORT_EMAIL).optional(),
  details: z.string().max(REPORT_MAX.details).optional(),
  /** The window, as a JPEG in Base64. */
  picture: z.base64().max(REPORT_MAX.picture).optional(),
});
export type Report = z.infer<typeof ReportSchema>;

/** Whether there is anything in it. */
export const hasSomething = ({ text, details, picture }: Report): boolean =>
  Boolean(text.trim() || details?.trim() || picture);

/** What the shell knows for a report. */
export interface ReportFacts {
  /** `Fairuz 0.1.0, .deb`, and the system below it. */
  about: string;
  /** The last lines of the log. */
  log: string;
  /** What an error on screen said, as far as it may leave the computer. */
  said: string;
}

/** How Fairuz ended without anybody closing it: all of it, or only what is in the window. */
export type Crash = 'app' | 'window';

/** What the shell does for the window of a report. The window has no network and no files. */
export interface ReportShell {
  /** For the log: something that went wrong in the page. Nothing, when the page begins to do that. */
  log: (said: string) => void;
  /** `said` is what an error on screen says. */
  facts: (said?: string) => Promise<ReportFacts>;
  /** This window as it is now, as a JPEG in Base64. Null when there is no picture of it. */
  takePicture: () => Promise<string | null>;
  /** False when it did not get there. */
  send: (report: Report) => Promise<boolean>;
  /** Null when nothing happened, or when they were asked about it already. */
  getCrash: () => Promise<Crash | null>;
  /** They were asked: not again. */
  dismissCrash: () => Promise<void>;
}
