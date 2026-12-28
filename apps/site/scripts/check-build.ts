/**
 * Looks through the built site for what nobody would see by looking at it: `pnpm --filter
 * @fairuz/site check` runs it after a build.
 */
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ADDRESS } from '../src/site.ts';
import { FIRST, LOCALES, TEXTS } from '../src/text/index.ts';

const dist = resolve(import.meta.dirname, '../dist');
/** Compressed, for what comes with a page: the movements of the logo, and little else. */
const SCRIPT_LIMIT = 10_200;
/** And for what comes later, when somebody is near a scene of the app or the foot. */
const LATER_LIMIT = 18_500;
/** And for the sound, which only comes when somebody reaches for its switch. */
const SOUND_LIMIT = 3_500;
const isSound = (url: string) => /\/player\.[^/]+$/.test(url);

const problems: string[] = [];
const files = globSync('**/*.html', { cwd: dist });

if (files.length === 0) throw new Error('Nothing is built yet: run `astro build` first');

/** The page or file an address inside the site leads to. */
const fileOf = (path: string) => join(dist, path.endsWith('/') ? `${path}index.html` : path);
const read = (file: string) => readFileSync(join(dist, file), 'utf8');

/** The files a script brings with it, itself included, and those it may ask for later. */
function loadedBy(url: string, known = { now: new Set<string>(), later: new Set<string>() }) {
  if (known.now.has(url)) return known;
  known.now.add(url);
  const code = readFileSync(fileOf(url), 'utf8');
  const beside = (path: string) => url.replace(/[^/]*$/, path);
  for (const [, path] of code.matchAll(/(?:from|import)\s*["'`]\.\/([^"'`]+\.js)["'`]/g)) {
    loadedBy(beside(path!), known);
  }
  for (const [, path] of code.matchAll(/import\(\s*["'`]\.\/([^"'`]+\.js)["'`]/g)) {
    known.later.add(beside(path!));
  }
  return known;
}

/** What a translation has to keep: places to fill in, links, and what the scripts look for. */
const keptIn = (words: string) =>
  (words.match(/\{\w+\}|(?:href|class)="[^"]+"/g) ?? []).toSorted().join(' ');
function compare(first: unknown, other: unknown, path: string) {
  if (typeof first === 'string') {
    if (!String(other).trim()) problems.push(`${path}: no words`);
    const [wanted, kept] = [keptIn(first), keptIn(String(other))];
    if (wanted !== kept) problems.push(`${path}: has “${kept}” where the first has “${wanted}”`);
  } else if (typeof first === 'object' && first !== null) {
    // The type of the texts knows the names, but not how long a list is.
    const [ours, theirs] = [first, other] as Record<string, unknown>[];
    for (const key of new Set([...Object.keys(ours!), ...Object.keys(theirs!)])) {
      if (!(key in ours!) || !(key in theirs!))
        problems.push(`${path}.${key}: only in one of them`);
      else compare(ours![key], theirs![key], `${path}.${key}`);
    }
  } else if (typeof first === 'number' && first !== other) {
    problems.push(`${path}: is ${String(other)} and not ${first}`);
  }
}
for (const locale of LOCALES) compare(TEXTS[FIRST], TEXTS[locale], locale);

/** The language a page is in by its address, and the page by itself. */
function placeOf(file: string) {
  const locale = LOCALES.find((each) => each !== FIRST && file.startsWith(`${each}/`)) ?? FIRST;
  return { locale, page: locale === FIRST ? file : file.slice(locale.length + 1) };
}
const inLanguage = (locale: string, page: string) =>
  locale === FIRST ? page : `${locale}/${page}`;

const sitemap = read('sitemap-0.xml');
for (const locale of LOCALES) {
  const file = locale === FIRST ? '404.html' : `${locale}/404/index.html`;
  if (!files.includes(file)) problems.push(`${file}: not there`);
}

for (const file of files) {
  const html = read(file);
  const say = (problem: string) => problems.push(`${file}: ${problem}`);
  const tags = (name: string) =>
    [...html.matchAll(new RegExp(`<${name}(\\s[^>]*)?>`, 'g'))].map(([tag]) => tag);
  const attribute = (tag: string, name: string) =>
    new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]?.replaceAll('&amp;', '&');

  // What a page has to say about itself.
  const { locale, page } = placeOf(file);
  const addressOf = (each: string) => `${ADDRESS}/${each.replace(/index\.html$/, '')}`;
  const canonical = tags('link').find((tag) => tag.includes('rel="canonical"'));
  const isShared = canonical !== undefined;
  if (!html.includes(`<html lang="${locale}" dir="${TEXTS[locale].dir}"`)) say('another language');
  if (!/<title>[^<]+<\/title>/.test(html)) say('no title');
  if (!/<meta name="description" content="[^"]+/.test(html)) say('no description');
  if (!isShared && !/^404(\.html|\/)/.test(page)) say('no canonical link');
  if (isShared && attribute(canonical, 'href') !== addressOf(file))
    say('not its own canonical link');
  if (isShared && !sitemap.includes(`<loc>${addressOf(file)}</loc>`)) say('not in the sitemap');
  // It is there in every language, and says so in each of them.
  const links = new Map(
    tags('link')
      .filter((tag) => tag.includes('rel="alternate"'))
      .map((tag) => [attribute(tag, 'hreflang'), attribute(tag, 'href')]),
  );
  for (const other of isShared ? LOCALES : []) {
    const wanted = inLanguage(other, page);
    if (!files.includes(wanted)) say(`not there in ${other}`);
    if (links.get(other) !== addressOf(wanted)) {
      say(`no link to it in ${other}`);
    }
  }
  if (isShared && links.get('x-default') !== links.get(FIRST)) say('no link for other languages');

  const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map(([, level]) => Number(level));
  if (levels.filter((level) => level === 1).length !== 1) say('not exactly one h1');
  levels.forEach((level, i) => {
    if (i > 0 && level > levels[i - 1]! + 1) say(`an h${level} right after an h${levels[i - 1]}`);
  });

  for (const tag of tags('img')) {
    const what = attribute(tag, 'src');
    if (!attribute(tag, 'alt')) say(`no words for ${what}`);
    if (!attribute(tag, 'width') || !attribute(tag, 'height')) say(`no size for ${what}`);
  }

  // What a browser loads by itself comes from here, and what is linked inside the site exists.
  const loaded = [
    ...tags('(?:img|source|script|iframe|video|audio)').flatMap((tag) => [
      attribute(tag, 'src'),
      ...(attribute(tag, 'srcset')?.split(', ') ?? []).map((entry) => entry.trim().split(' ')[0]),
    ]),
    ...tags('link')
      .filter((tag) => !/rel="(canonical|alternate|sitemap)"/.test(tag))
      .map((tag) => attribute(tag, 'href')),
    ...[...html.matchAll(/url\((["']?)([^"')]+)\1\)/g)].map(([, , url]) => url),
  ].filter((url): url is string => url !== undefined && !/^(data:|#)/.test(url));
  for (const url of loaded) {
    if (!url.startsWith('/') || url.startsWith('//')) say(`loads ${url}`);
    else if (!existsSync(fileOf(url))) say(`${url} is not there`);
  }
  for (const tag of tags('a')) {
    const href = attribute(tag, 'href') ?? '';
    if (/^(https?|mailto):/.test(href)) continue;
    const [address, id] = href.split('#');
    const path = address!.replace(/\?.*/, '');
    const to = placeOf(`${path.slice(1)}index.html`).locale;
    // Only the menu of languages leads to another one, and says so.
    if (path && to !== (attribute(tag, 'hreflang') ?? locale)) say(`links to ${href}, in ${to}`);
    if (path && !existsSync(fileOf(path))) say(`links to ${href}, which is not there`);
    // Without a path it leads to somewhere on the same page.
    else if (id && !(path ? readFileSync(fileOf(path), 'utf8') : html).includes(`id="${id}"`)) {
      say(`links to ${href}, but nothing there has that id`);
    }
  }
  const card = /property="og:image" content="([^"]+)"/.exec(html)?.[1];
  if (isShared && !(card?.startsWith(ADDRESS) && existsSync(fileOf(card.slice(ADDRESS.length))))) {
    say('no picture for shared links');
  }

  const scripts = tags('script').map((tag) => attribute(tag, 'src'));
  // Facts for search engines stand in such a tag too, but nothing runs there.
  const inline = [...html.matchAll(/<script(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => code!,
  );
  const sizeOf = (all: Iterable<Buffer>) =>
    [...all].reduce((sum, code) => sum + gzipSync(code).length, 0);
  const asked = { now: new Set<string>(), later: new Set<string>() };
  for (const src of scripts) if (src?.startsWith('/')) loadedBy(src, asked);
  // Those bring files of their own, of which some are there already.
  for (const url of asked.later) {
    for (const each of loadedBy(url).now) if (!asked.now.has(each)) asked.later.add(each);
  }
  const contents = (urls: Set<string>) => [...urls].map((url) => readFileSync(fileOf(url)));
  // What stands in the page is compressed with it as one, so the same script twice counts once.
  const size = sizeOf([...contents(asked.now), Buffer.from(inline.join('\n'))]);
  const sound = sizeOf(contents(new Set([...asked.later].filter(isSound))));
  const later = sizeOf(contents(asked.later)) - sound;
  if (size > SCRIPT_LIMIT) say(`${size} bytes of script, more than ${SCRIPT_LIMIT}`);
  if (later > LATER_LIMIT) say(`${later} bytes of script later on, more than ${LATER_LIMIT}`);
  if (sound > SOUND_LIMIT) say(`${sound} bytes of script for the sound, more than ${SOUND_LIMIT}`);
  console.log(
    `${file}: ${gzipSync(html).length} bytes, and ${size} of script (compressed), ${statSync(join(dist, file)).size} before. ${later} of script later on, ${sound} for the sound`,
  );
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
