/**
 * `node collect-release.ts <downloads> <out>`: gathers what the release jobs built, one folder per
 * job, into one folder ready to upload.
 *
 * Both macOS jobs write a `latest-mac.yml` that lists only their own files, so those are joined.
 * Any other name that two jobs share is an error, and so is a `latest*.yml` that does not match the
 * files beside it, or a version that updates cannot follow.
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const MAC_FEED = 'latest-mac.yml';

/** Splits a `latest*.yml` into its `files:` entries and the lines before and after them. */
function splitFeed(feed: string): { before: string[]; files: string[]; after: string[] } {
  const lines = feed.trimEnd().split('\n');
  const start = lines.indexOf('files:') + 1;
  if (start === 0) throw new Error('No files listed in the update feed');
  const length = lines.slice(start).findIndex((line) => !line.startsWith(' '));
  const end = length === -1 ? lines.length : start + length;
  return {
    before: lines.slice(0, start),
    files: lines.slice(start, end),
    after: lines.slice(end),
  };
}

export function joinFeeds(feeds: string[]): string {
  const parts = feeds.map(splitFeed);
  const [first] = parts;
  if (!first) throw new Error('No update feed to join');
  if (new Set(parts.map((part) => part.before.join('\n'))).size > 1) {
    throw new Error('The update feeds are for different versions');
  }
  const lines = [...first.before, ...parts.flatMap((part) => part.files), ...first.after];
  return `${lines.join('\n')}\n`;
}

/**
 * What electron-updater can follow (6.8.11): someone on `-rc.1`, or on any other word, is never
 * offered the final version.
 */
const RELEASE_VERSION = /^\d+\.\d+\.\d+(-(alpha|beta)\.\d+)?$/;

/** The file names and checksums an update feed lists. */
export function feedEntries(feed: string): { name: string; sha512: string }[] {
  const text = splitFeed(feed).files.join('\n');
  return [...text.matchAll(/- url: (\S+)\n\s+sha512: (\S+)/g)].map(([, name, sha512]) => ({
    name: name ?? '',
    sha512: sha512 ?? '',
  }));
}

export function collectRelease(downloadsDir: string, outDir: string): string[] {
  mkdirSync(outDir, { recursive: true });
  if (readdirSync(outDir).length > 0) throw new Error(`${outDir} is not empty`);

  const macFeeds: string[] = [];
  for (const job of readdirSync(downloadsDir).toSorted()) {
    for (const name of readdirSync(join(downloadsDir, job))) {
      const source = join(downloadsDir, job, name);
      if (name === MAC_FEED) {
        macFeeds.push(readFileSync(source, 'utf8'));
        continue;
      }
      if (existsSync(join(outDir, name))) throw new Error(`Two jobs built ${name}`);
      copyFileSync(source, join(outDir, name));
    }
  }
  if (macFeeds.length > 0) writeFileSync(join(outDir, MAC_FEED), joinFeeds(macFeeds));

  const names = readdirSync(outDir).toSorted();
  const digest = (name: string, algorithm: string, encoding: 'hex' | 'base64'): string =>
    createHash(algorithm)
      .update(readFileSync(join(outDir, name)))
      .digest(encoding);

  for (const feed of names.filter((name) => name.endsWith('.yml'))) {
    const text = readFileSync(join(outDir, feed), 'utf8');
    const version = /^version: (.*)$/m.exec(text)?.[1] ?? '';
    if (!RELEASE_VERSION.test(version)) {
      throw new Error(`Version "${version}" must be like 1.2.3, 1.2.3-alpha.1 or 1.2.3-beta.1`);
    }
    const entries = feedEntries(text);
    if (entries.length === 0) throw new Error(`${feed} lists no files`);
    for (const { name, sha512 } of entries) {
      if (!names.includes(name)) throw new Error(`${feed} lists ${name}, which was not built`);
      if (digest(name, 'sha512', 'base64') !== sha512) {
        throw new Error(`${feed} has the wrong checksum for ${name}`);
      }
    }
  }

  writeFileSync(
    join(outDir, 'SHA256SUMS'),
    names.map((name) => `${digest(name, 'sha256', 'hex')}  ${name}\n`).join(''),
  );
  return [...names, 'SHA256SUMS'];
}

if (import.meta.main) {
  const [downloads, out] = process.argv.slice(2);
  if (!downloads || !out) throw new Error('Usage: collect-release.ts <downloads> <out>');
  console.log(collectRelease(resolve(downloads), resolve(out)).join('\n'));
}
