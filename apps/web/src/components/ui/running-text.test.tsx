// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { RunningText } from './running-text.tsx';

/** jsdom lays nothing out and moves nothing: so wide are the words, and so much room they have. */
let width = 0;
const ROOM = 100;
let runs: { frames: Keyframe[]; ms: unknown; isOn: boolean; end: () => void }[] = [];

let unmount = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => width);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(ROOM);
  runs = [];
  Element.prototype.animate = function (frames, timing) {
    const animation = { cancel: () => (run.isOn = false), onfinish: null as (() => void) | null };
    const run = {
      frames: frames as Keyframe[],
      // In milliseconds, and so for one time.
      ms: timing,
      isOn: true,
      end: () => animation.onfinish?.(),
    };
    runs.push(run);
    return animation as unknown as Animation;
  };
});
afterEach(() => {
  unmount();
  Reflect.deleteProperty(Element.prototype, 'animate');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function show(isNew = false) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() =>
    root.render(
      <button type="button">
        <RunningText isNew={isNew}>Why every operator has an eigenvalue</RunningText>
      </button>,
    ),
  );
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  const row = host.querySelector('button')!;
  const on = (type: string) => row.dispatchEvent(new Event(type));
  const isRunning = () => host.querySelector('[data-running]') !== null;
  return { on, isRunning };
}

it('runs to its end when the pointer comes to its row, and not when it fits', () => {
  width = ROOM;
  const t = show();
  t.on('pointerenter');
  vi.advanceTimersByTime(1000);
  expect(runs).toEqual([]);

  t.on('pointerleave');
  width = ROOM + 80;
  t.on('pointerenter');
  expect(t.isRunning()).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(t.isRunning()).toBe(true);
  expect(runs[0]).toMatchObject({ ms: expect.any(Number), isOn: true });
  expect(runs[0]!.frames[1]).toMatchObject({ translate: '-80px' });

  t.on('pointerleave');
  expect(runs[0]!.isOn).toBe(false);
  runs.at(-1)!.end();
  expect(t.isRunning()).toBe(false);

  // Once, also when the pointer stays.
  runs = [];
  t.on('pointerenter');
  vi.advanceTimersByTime(1000);
  runs[0]!.end();
  vi.advanceTimersByTime(60_000);
  expect(runs).toHaveLength(2);
  expect(t.isRunning()).toBe(false);
});

it('stays as it is for a pointer that only passes over it', () => {
  width = ROOM + 80;
  const t = show();
  t.on('pointerenter');
  vi.advanceTimersByTime(100);
  t.on('pointerleave');
  vi.advanceTimersByTime(2000);
  expect(runs).toEqual([]);
});

it('runs by itself when it is new, also when the pointer goes away meanwhile', () => {
  width = ROOM + 80;
  const t = show(true);
  t.on('pointerleave');
  vi.advanceTimersByTime(2000);
  expect(t.isRunning()).toBe(true);
  // Neither does it begin again for a pointer that comes, nor end with one that goes.
  t.on('pointerenter');
  vi.advanceTimersByTime(1000);
  t.on('pointerleave');
  expect(runs[0]!.isOn).toBe(true);
  expect(runs).toHaveLength(2);
  expect(runs[0]!.ms).toBeLessThan(5000);
  runs[0]!.end();
  expect(t.isRunning()).toBe(false);
});

it('waits to be asked when it would run for long', () => {
  width = ROOM + 500;
  const t = show(true);
  vi.advanceTimersByTime(5000);
  expect(runs).toEqual([]);
  t.on('pointerenter');
  vi.advanceTimersByTime(1000);
  expect(t.isRunning()).toBe(true);
});

it('does not run for who wants no motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  width = ROOM + 80;
  const t = show(true);
  t.on('pointerenter');
  vi.advanceTimersByTime(3000);
  expect(runs).toEqual([]);
});
