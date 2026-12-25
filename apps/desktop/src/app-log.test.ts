import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { AppLog, inLines } from './app-log.ts';
import { LogText } from './log-text.ts';

const text = new LogText({
  app: ['/opt/Fairuz'],
  data: '/home/leila/data',
  home: '/home/leila',
  user: 'leila',
});
let dir: string;
let log: AppLog;
const inFile = () => readFileSync(join(dir, 'fairuz.log'), 'utf8');

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'fairuz-log-')), 'logs');
  log = new AppLog(dir, text, () => new Date(2026, 11, 26, 9, 5, 7));
});
afterEach(() => rmSync(join(dir, '..'), { recursive: true, force: true }));

it('writes what went wrong, when and where, for nobody else to read', () => {
  log.note('started');
  log.printed(
    'server',
    '[fairuz] reading failed: Error: my secret title\n    at read (/opt/Fairuz/cli.mjs:1:2)\n',
  );
  log.printed('window', 'my secret title');
  expect(inFile()).toBe(
    [
      '2026-12-26 09:05:07 shell  started',
      '2026-12-26 09:05:07 server [fairuz] reading failed: Error: ‹…›',
      '    at read (‹app›/cli.mjs:1:2)',
      '',
    ].join('\n'),
  );
  if (process.platform !== 'win32') expect(statSync(join(dir, 'fairuz.log')).mode & 0o077).toBe(0);
});

it('does not say the same thing over and over', () => {
  for (let i = 0; i < 50; i++) log.note('the same');
  log.note('another');
  expect(inFile().split('\n')).toHaveLength(6);
});

it('never grows past two files, and gives the end of both', () => {
  log.note('the first');
  writeFileSync(join(dir, 'fairuz.log'), `${'x'.repeat(99)}\n`.repeat(6_000));
  log.note('the last');
  expect(inFile()).toBe('2026-12-26 09:05:07 shell  the last\n');
  const tail = log.tail();
  expect(tail.endsWith('the last')).toBe(true);
  expect(tail.length).toBeLessThanOrEqual(16_000);
  expect(tail.split('\n')[0]).toBe('x'.repeat(99));
});

it('goes on without a place to write', () => {
  writeFileSync(join(dir, '..', 'file'), '');
  const nowhere = new AppLog(join(dir, '..', 'file', 'logs'), text);
  nowhere.note('started');
  expect(nowhere.tail()).toBe('');
});

it('keeps the lines of an error together, however they come', async () => {
  vi.useFakeTimers();
  const got: string[] = [];
  const { push, flush } = inLines((lines) => got.push(lines));
  push('[fairuz] a: Err');
  push('or: b\n    at c');
  expect(got).toEqual([]);
  await vi.advanceTimersByTimeAsync(60);
  expect(got).toEqual(['[fairuz] a: Error: b\n    at c']);
  push('[fairuz] the last');
  flush();
  expect(got.at(-1)).toBe('[fairuz] the last');
  vi.useRealTimers();
});
