import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { collectRelease, feedEntries } from './collect-release.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fairuz-release-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const sha512 = (text: string) => createHash('sha512').update(text).digest('base64');

/** A job's files, with an update feed in electron-builder's format. */
function job(name: string, feed: string, files: Record<string, string>, version = '0.1.0'): void {
  const dir = join(root, 'jobs', name);
  mkdirSync(dir, { recursive: true });
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
  const [first = '', text = ''] = Object.entries(files)[0] ?? [];
  writeFileSync(
    join(dir, feed),
    [
      `version: ${version}`,
      'files:',
      ...Object.entries(files).flatMap(([file, content]) => [
        `  - url: ${file}`,
        `    sha512: ${sha512(content)}`,
        `    size: ${content.length}`,
      ]),
      `path: ${first}`,
      `sha512: ${sha512(text)}`,
      "releaseDate: '2026-12-22T00:00:00.000Z'",
      '',
    ].join('\n'),
  );
}
const collect = () => collectRelease(join(root, 'jobs'), join(root, 'out'));

describe('collectRelease', () => {
  it('lists the files of both macOS jobs in one latest-mac.yml', () => {
    job('macos-arm64', 'latest-mac.yml', { 'M-arm64.zip': 'a', 'M-arm64.dmg': 'b' });
    job('macos-x64', 'latest-mac.yml', { 'M-x64.zip': 'c', 'M-x64.dmg': 'd' });
    job('linux-x64', 'latest-linux.yml', { 'M.AppImage': 'e' });

    expect(collect()).toEqual([
      'M-arm64.dmg',
      'M-arm64.zip',
      'M-x64.dmg',
      'M-x64.zip',
      'M.AppImage',
      'latest-linux.yml',
      'latest-mac.yml',
      'SHA256SUMS',
    ]);
    const feed = readFileSync(join(root, 'out/latest-mac.yml'), 'utf8');
    expect(feedEntries(feed)).toEqual([
      { name: 'M-arm64.zip', sha512: sha512('a') },
      { name: 'M-arm64.dmg', sha512: sha512('b') },
      { name: 'M-x64.zip', sha512: sha512('c') },
      { name: 'M-x64.dmg', sha512: sha512('d') },
    ]);
    expect(feed.match(/^(version|files|path|sha512|releaseDate):/gm)).toHaveLength(5);
  });

  it('refuses a file name that two jobs share', () => {
    job('a', 'latest.yml', { 'M.exe': 'a' });
    job('b', 'latest-linux.yml', { 'M.exe': 'b' });
    expect(collect).toThrow('Two jobs built M.exe');
  });

  it('refuses macOS builds of different versions', () => {
    job('a', 'latest-mac.yml', { 'a.zip': 'a' }, '0.1.0');
    job('b', 'latest-mac.yml', { 'b.zip': 'b' }, '0.2.0');
    expect(collect).toThrow('different versions');
  });

  it('refuses a version that updates cannot follow', () => {
    job('a', 'latest.yml', { 'M.exe': 'a' }, '0.2.0-rc.1');
    expect(collect).toThrow('0.2.0-rc.1');
    rmSync(join(root, 'out'), { recursive: true });
    job('a', 'latest.yml', { 'M.exe': 'a' }, '0.2.0-beta.12');
    expect(collect()).toContain('M.exe');
  });

  it('refuses an update feed that does not match the files', () => {
    job('a', 'latest.yml', { 'M.exe': 'a' });
    writeFileSync(join(root, 'jobs/a/M.exe'), 'changed');
    expect(collect).toThrow('wrong checksum for M.exe');
  });
});
