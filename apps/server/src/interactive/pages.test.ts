import { lookQuery } from '@fairuz/contracts';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { InteractivePages, pageDocument, pagePolicy } from './pages.ts';

const ORIGIN = 'http://127.0.0.1:4000';
const PAGE = { title: 'A <b> & "c"', page: '<p>Hello</p>', saved: null };

let pages: InteractivePages;
beforeEach(() => {
  pages = new InteractivePages();
});
const get = (path: string) => pages.serve(new URL(path, ORIGIN), ORIGIN);
const shelfOf = (path: string) => path.replace(/page$/, 'shelf/');

describe('an interactive page', () => {
  it('is locked in, and can load only what is on the shelf', async () => {
    const path = pages.add(PAGE);
    const file = await get(`${path}?${lookQuery({ dark: true, lang: 'ar', dir: 'rtl' })}`);
    const policy = file?.headers['content-security-policy'] ?? '';
    expect(policy).toMatch(/^sandbox allow-scripts allow-forms;/);
    expect(policy).not.toContain('allow-same-origin');
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("connect-src 'none'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).toContain(`script-src 'unsafe-inline' 'unsafe-eval' ${ORIGIN}${shelfOf(path)}`);
    const html = file?.bytes.toString() ?? '';
    expect(html).toContain('<html lang="ar" dir="rtl" data-theme="dark">');
    expect(html).toContain('<title>A &lt;b&gt; &amp; &quot;c&quot;</title>');
  });

  it('may connect to nothing but this server, also where no policy reaches', async () => {
    expect((await get(pages.add(PAGE)))?.headers['connection-allowlist']).toBe('(response-origin)');
  });

  it('has an address nobody can guess, for as long as it is of use', async () => {
    const [one, two] = [pages.add(PAGE), pages.add(PAGE)];
    expect(one).not.toBe(two);
    expect(one.split('/')[2]?.length).toBeGreaterThanOrEqual(32);
    for (const path of [
      '/interactive//page',
      '/interactive/guess/page',
      `${one}/x`,
      shelfOf(one),
    ]) {
      expect(await get(path), path).toBeNull();
    }
    expect(await new InteractivePages().serve(new URL(one, ORIGIN), ORIGIN)).toBeNull();
    // Those that came long before are gone, so that they don't fill the memory.
    for (let i = 0; i < 59; i++) pages.add(PAGE);
    expect(await get(one)).toBeNull();
    expect(await get(two)).not.toBeNull();
  });

  it('has everything on the shelf, and nothing beside it', async () => {
    const shelf = shelfOf(pages.add(PAGE));
    for (const name of ['kit.css', 'kit.js', 'd3.js', 'katex.js']) {
      expect((await get(shelf + name))?.bytes.byteLength, name).toBeGreaterThan(500);
    }
    for (const name of ['', '..%2f..%2fpackage.json', 'constructor', 'katex.css']) {
      expect(await get(shelf + name), name).toBeNull();
    }
  });

  it('has its fonts at once, so that no line changes when they come', async () => {
    const shelf = shelfOf(pages.add(PAGE));
    const read = async (name: string) => (await get(shelf + name))!.bytes.toString();
    // The start of every WOFF2 file, in base64.
    const fontsIn = (script: string) => script.match(/"d09GMg[A-Za-z0-9+/=]{500,}"/g) ?? [];
    expect(fontsIn(await read('kit.js'))).toHaveLength(6);
    const katex = await read('katex.js');
    expect(fontsIn(katex).length).toBeGreaterThan(15);
    expect(katex).toContain('["KaTeX_Main",{"style":"normal","weight":"700"}');
    // In quotes in the styles, which are no part of the name.
    expect(katex).toContain('["KaTeX_SansSerif",{');
    for (const name of ['kit.css', 'katex.js']) {
      expect(await read(name)).not.toMatch(/@font-face\{|url\(fonts/);
    }
  });

  it('takes no name from the page for the kit', async () => {
    const kit = await get(`${shelfOf(pages.add(PAGE))}kit.js`);
    // Declared twice at the top, a name would stop the script of the page.
    expect(kit?.bytes.toString()).toMatch(
      /^for \(const \[[^\n]*\n\(\(MARK, TOLD_KEY, MAX_SAVED, MAX_TEXT\) => \{/,
    );
  });

  it('has its first line on the first line, so that errors name the right one', async () => {
    const path = pages.add({ ...PAGE, title: 'Two\nlines', page: '<p>one</p>\n<p>two</p>' });
    const [first, second] = (await get(path))!.bytes.toString().split('\n');
    expect(first).toMatch(/<body><p>one<\/p>$/);
    expect(second).toBe('<p>two</p>');
  });

  it('gets what it saved, which cannot end the script it is in', async () => {
    const saved = JSON.stringify('</script><script>alert(1)</script>');
    const html = (await get(pages.add({ ...PAGE, saved })))?.bytes.toString() ?? '';
    expect(html).not.toContain('alert(1)</script>');
    expect(html).toContain('__fairuzStart = {"saved":');
  });

  it('does not let the address write into the page', () => {
    const look = new URLSearchParams({ lang: '"><script>', dir: 'x', theme: 'y' });
    expect(pageDocument(PAGE, look)).toContain('<html lang="en" dir="ltr" data-theme="light">');
    expect(pagePolicy('S')).not.toContain('allow-popups');
  });
});
