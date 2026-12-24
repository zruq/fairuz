import type { NormalizedBBox } from '@fairuz/contracts';

/** A web address cut around the site it leads to: the part that says who is behind it. */
export function siteIn(url: string): [before: string, site: string, after: string] {
  const { host, protocol, username, password } = new URL(url);
  const sign = username || password ? url.indexOf('@') + 1 : protocol.length + 2;
  return [url.slice(0, sign), host, url.slice(sign + host.length)];
}

const SITE_NAME = /(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}/gu;
/** “README.md” and “node.js” are files. */
const FILE_NAME =
  /\.(?:pdf|html?|m?js|jsx|tsx?|py|md|txt|docx?|xlsx?|pptx?|csv|json|xml|zip|exe|sh|rs|java|cpp|tex)$/i;

/** As browsers compare them: `www.` says nothing, and look-alike letters are spelled out. */
function hostOf(name: string): string {
  try {
    return new URL(`http://${name}`).hostname.replace(/^www\./, '');
  } catch {
    return name.toLowerCase();
  }
}

/** The sites a text names. An address can be broken over two lines, so also without its spaces. */
function sitesNamed(text: string): string[] {
  const texts = text.includes('://') ? [text, text.replace(/\s+/gu, '')] : [text];
  return texts
    .flatMap((t) => t.match(SITE_NAME) ?? [])
    .filter((name) => !FILE_NAME.test(name))
    .map(hostOf);
}

/** Larger than this share of the page, a link is a trap for any click rather than a word. */
const LARGE_LINK = 0.2;

/**
 * Whether the learner should see where a link leads before it opens. A PDF can put any address
 * behind any text: this is for one that reads as another site, hides its own behind a name, or
 * covers much of the page.
 */
export function needsCheck(url: string, text: string, boxes: readonly NormalizedBBox[]): boolean {
  const { hostname, username, password } = new URL(url);
  if (username || password) return true;
  if (boxes.reduce((sum, box) => sum + box.width * box.height, 0) > LARGE_LINK) return true;
  const site = hostOf(hostname);
  const named = sitesNamed(text);
  return (
    named.length > 0 &&
    !named.some((name) => site === name || site.endsWith(`.${name}`) || name.endsWith(`.${site}`))
  );
}
