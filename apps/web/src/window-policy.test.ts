import { PLUGIN_SCHEME, READING_PATH, type RuntimeBootstrap } from '@fairuz/contracts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  buildCropImageUrl,
  buildDrawingImageUrl,
  buildPagePreviewUrl,
  buildTutorDrawingUrl,
} from './lib/rpc-client.ts';

/** What may load by itself in the window, by the rule in its page. */

const page = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8');
const [tag = '', said = ''] =
  /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(page) ?? [];
const policy = new Map(
  said.split(';').flatMap((rule) => {
    const [name, ...sources] = rule.trim().split(/\s+/);
    return name ? [[name, sources] as const] : [];
  }),
);
/** Whatever port it has this time. */
const SERVER = 'http://127.0.0.1:*';

describe('the policy of the window', () => {
  it('is about all that loads by itself, and lets in what is ours or a plugin’s', () => {
    for (const what of ['img-src', 'media-src', 'font-src', 'style-src']) {
      const ours = ["'self'", 'data:', 'blob:', `${PLUGIN_SCHEME}:`];
      expect(policy.get(what)).toEqual(expect.arrayContaining(ours));
      // A place on the web would be a source that is none of these, and so would every place.
      const others = policy.get(what)!.filter((source) => !ours.includes(source));
      const isKnown = (source: string) =>
        /^http:\/\/127\.0\.0\.1:\*\/[a-z-]+\/$/.test(source) ||
        (what === 'style-src' && source === "'unsafe-inline'");
      expect(others.filter((source) => !isKnown(source))).toEqual([]);
    }
  });

  it('lets in every picture of our server, and what the text of a book has with it', () => {
    const server = {
      httpUrl: 'http://127.0.0.1:41234',
      sessionToken: 'secret',
    } as RuntimeBootstrap;
    const isLetIn = (what: string, address: string) => {
      const { pathname } = new URL(address);
      return policy
        .get(what)!
        .some(
          (source) => source.startsWith(SERVER) && pathname.startsWith(source.slice(SERVER.length)),
        );
    };
    const pictures = [
      buildCropImageUrl(server, { id: 'crop_1', imagePath: 'crops/a.png' }),
      buildDrawingImageUrl(server, 'drw_1'),
      buildTutorDrawingUrl(server, 'td_1', 'look'),
      buildPagePreviewUrl(server, 'res_1', 3),
    ];
    expect(pictures.filter((address) => !isLetIn('img-src', address))).toEqual([]);
    for (const what of ['img-src', 'font-src', 'style-src']) {
      expect(isLetIn(what, `${server.httpUrl}${READING_PATH}res_1/key/files/a`)).toBe(true);
    }
    // Anything else on this computer is none of a text's business.
    expect(isLetIn('img-src', 'http://127.0.0.1:631/printers/a.png')).toBe(false);
  });

  it('comes before anything that is loaded', () => {
    expect(tag).not.toBe('');
    expect(page.indexOf(tag)).toBeLessThan(page.search(/<(?:link|script|style|img)\b/));
  });

  it('leaves scripts to the shell, since Vite has its own, and `fetch` to plugins', () => {
    expect([...policy.keys()].toSorted()).toEqual([
      'font-src',
      'img-src',
      'media-src',
      'style-src',
    ]);
  });
});
