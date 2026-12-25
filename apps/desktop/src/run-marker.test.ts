import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vite-plus/test';
import { RunMarker, screenSince } from './run-marker.ts';

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fairuz-run-'));
  path = join(dir, 'running');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const start = ({ now = 1_000, since = 0, running = [] as number[], canShare = true } = {}) =>
  new RunMarker(path, canShare, {
    now: () => now,
    sessionSince: () => since,
    isRunning: (pid) => running.includes(pid),
  });
/** As another process left it. */
const left = (pid: number) => writeFileSync(path, JSON.stringify({ pid, startedAt: 1_000 }));

it('knows a run that did not get to its end', () => {
  const first = start();
  expect(first.begin()).toBe(false);
  first.end();
  expect(existsSync(path)).toBe(false);
  expect(start().begin()).toBe(false);
  // That one was never ended.
  expect(start().begin()).toBe(true);
});

it('says nothing when the computer was off or the session ended since', () => {
  left(1);
  expect(start({ now: 9_000, since: 5_000 }).begin()).toBe(false);
  expect(start({ now: 9_500, since: 5_000 }).begin()).toBe(true);
});

it('knows how long its screen has been there', () => {
  writeFileSync(join(dir, 'wayland-0'), '');
  const began = screenSince({ XDG_RUNTIME_DIR: dir, WAYLAND_DISPLAY: 'wayland-0' });
  expect(Math.abs(began - Date.now())).toBeLessThan(60_000);
  expect(screenSince({ XDG_RUNTIME_DIR: dir, WAYLAND_DISPLAY: 'wayland-9' })).toBe(0);
  expect(screenSince({})).toBe(0);
});

it('leaves the file of another one that is still running', () => {
  left(4711);
  const second = start({ running: [4711] });
  expect(second.begin()).toBe(false);
  second.end();
  expect(existsSync(path)).toBe(true);
});

it('takes no other program for Fairuz where only one can run', () => {
  left(4711);
  const next = start({ running: [4711], canShare: false });
  expect(next.begin()).toBe(true);
  next.end();
  expect(start({ canShare: false }).begin()).toBe(false);
});

it('leaves the file when the next start has to ask, and that of a newer one', () => {
  const broken = start();
  broken.begin();
  broken.keep();
  broken.end();
  expect(existsSync(path)).toBe(true);
  left(4711);
  start({ running: [4711] }).end();
  expect(existsSync(path)).toBe(true);
});

it('takes a file it cannot read for none', () => {
  writeFileSync(path, 'null');
  expect(start().begin()).toBe(false);
});
