import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NativeImage } from 'electron';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { AppLog } from './app-log.ts';
import { LogText } from './log-text.ts';
import { Reports, sendReport, systemName } from './reports.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fairuz-reports-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const PROBLEM = { kind: 'problem', text: 'It stopped.' };
const answers = (status: number) =>
  vi.fn((_url: unknown, _init?: RequestInit) => Promise.resolve(new Response('', { status })));
const make = (fetch: typeof globalThis.fetch = answers(200), isFromStore = false) => {
  const text = new LogText({ app: [], data: '/d', home: '/home/leila', user: 'leila' });
  const log = new AppLog(join(dir, 'logs'), text);
  return {
    log,
    reports: new Reports({
      log,
      appVersion: '0.1.0',
      packaging: isFromStore ? null : { kind: 'deb' },
      isFromStore,
      fetch,
    }),
  };
};

it('sends what it was given, and only when that is a report', async () => {
  const fetch = answers(200);
  expect(await sendReport(PROBLEM, { fetch })).toBe(true);
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe('https://reports.fairuz.app/');
  expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' });
  expect(JSON.parse(init!.body as string)).toEqual(PROBLEM);
  for (const wrong of [null, {}, { ...PROBLEM, more: 1 }, { ...PROBLEM, text: ' ' }])
    expect(await sendReport(wrong, { fetch })).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('says when it did not get there', async () => {
  expect(await sendReport(PROBLEM, { fetch: answers(429) })).toBe(false);
  const offline = () => Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED'));
  expect(await sendReport(PROBLEM, { fetch: offline })).toBe(false);
});

it('gives the version, the system, the log, and what an error said without what is private', () => {
  const { log, reports } = make();
  log.note('started');
  const {
    about,
    log: lines,
    said,
  } = reports.facts(`agy exited with code 1: could not read '/home/leila/Divorce papers.pdf'`);
  expect(about).toMatch(/^Fairuz 0\.1\.0, \.deb\n.+, \w+$/);
  expect(about).toContain(systemName());
  expect(lines).toMatch(/shell {2}started$/);
  expect(said).toBe('agy exited with code 1: could not read ‹…›');
  const { about: fromStore } = make(answers(200), true).reports.facts();
  expect(fromStore).toMatch(/^Fairuz 0\.1\.0, Microsoft Store\n/);
});

it('makes a picture that is not too wide, and goes on without one', async () => {
  const { reports } = make();
  const resize = vi.fn(() => image);
  const image = {
    isEmpty: () => false,
    getSize: () => ({ width: 2880, height: 1840 }),
    toJPEG: () => Buffer.from('jpeg'),
    resize,
  } as unknown as NativeImage;
  expect(await reports.picture({ capturePage: () => Promise.resolve(image) })).toBe(
    Buffer.from('jpeg').toString('base64'),
  );
  expect(resize).toHaveBeenCalledWith({ width: 1600 });
  expect(await reports.picture({ capturePage: () => Promise.reject(new Error('No.')) })).toBeNull();
});

it('asks about a crash until that was answered', () => {
  const { reports } = make();
  expect(reports.crash).toBeNull();
  reports.crashed('window');
  expect(reports.crash).toBe('window');
  reports.dismissCrash();
  expect(reports.crash).toBeNull();
});
