import { z } from 'zod';

/**
 * Messages between the local server and the desktop shell about web pages that become files.
 *
 * Many pages are only there once their scripts have run, which takes a browser: the shell's. It
 * leaves what it saw in a folder the server made, and the server makes pages of that.
 */

/** An address that can be opened: `http` or `https`, without a name and password in it. */
export const WebAddressSchema = z
  .string()
  .trim()
  .max(4000)
  .refine((text) => webAddressIn(text) === text, 'Not a web address');

/** The web address that a text is, or null. `en.wikipedia.org/wiki/Cell` counts as one. */
export function webAddressIn(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const full = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const { protocol, hostname, username, password, href } = new URL(full);
    if (!/^https?:$/.test(protocol) || username || password) return null;
    // A word is a word, and 3.14 a number. With `http://` written out, either can be a computer.
    return full === trimmed || /\w\.(?!\d+$)[a-z\d-]{2,}$/.test(hostname) ? href : null;
  } catch {
    return null;
  }
}

/** An address as people read it: `ar.wikipedia.org/wiki/خلية`. */
export function shownWebAddress(address: string): string {
  let shown = address;
  try {
    shown = decodeURI(address);
  } catch {
    // It has a percent sign that means just that.
  }
  return shown.replace(/^https?:\/\/(?:www\.)?|\/$/g, '');
}

/** A name in the job's folder, made up by the shell. */
const FileNameSchema = z.string().regex(/^[a-z0-9]+(?:\.html)?$/);

export const WebPageRequestSchema = z.object({
  kind: z.literal('web_page.request'),
  id: z.string().regex(/^[a-z0-9]+$/),
  folder: z.string().min(1),
  address: WebAddressSchema,
});
export type WebPageRequest = z.infer<typeof WebPageRequestSchema>;

/** Why there is no page: nobody answered, the site said no, or it has no such page. */
export const WebPageProblemSchema = z.enum(['unreachable', 'refused', 'missing']);
export type WebPageProblem = z.infer<typeof WebPageProblemSchema>;

export const WebPageResultSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('page'),
    /** Where it was found in the end. */
    address: z.string().min(1),
    title: z.string(),
    /** What was on screen, as HTML with whole addresses. */
    html: FileNameSchema,
    /** Its pictures, by their address in it. */
    pictures: z.record(z.string(), z.object({ name: FileNameSchema, type: z.string().min(1) })),
  }),
  z.object({
    /** Not a page: a PDF or another file. */
    kind: z.literal('file'),
    address: z.string().min(1),
    name: FileNameSchema,
    /** What the site calls it. */
    fileName: z.string(),
    type: z.string(),
  }),
  z.object({
    kind: z.literal('failed'),
    problem: WebPageProblemSchema,
    /** For the log. */
    reason: z.string(),
  }),
]);
export type WebPageResult = z.infer<typeof WebPageResultSchema>;

export const WebPageReplySchema = z.object({
  kind: z.literal('web_page.reply'),
  id: z.string().min(1),
  result: WebPageResultSchema,
});
export type WebPageReply = z.infer<typeof WebPageReplySchema>;
