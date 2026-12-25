// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { providerModelsQueryOptions, providersQueryOptions } from '../../state/query-options.ts';
import { keepLook, passLook, uncoverWhenQuiet } from './last-look.ts';

/** What moves in the page. The browser of these tests knows nothing of it. */
class Transition {
  finished: Promise<unknown>;
  constructor(finished: Promise<unknown>) {
    this.finished = finished;
  }
}
let moving: object[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  moving = [];
  vi.stubGlobal('CSSTransition', Transition);
  document.getAnimations = () => moving as Animation[];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** Whether `work` is over once it is so many ms later. */
function follow(work: Promise<unknown>) {
  let isOver = false;
  void work.then(() => (isOver = true));
  return async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    return isOver;
  };
}

it('does not keep the window waiting for its picture', async () => {
  expect(await follow(keepLook())(0)).toBe(true);
  vi.stubGlobal('fairuz', { look: { keep: async () => undefined } });
  expect(await follow(keepLook())(40)).toBe(true);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fairuz', { look: { keep: async () => Promise.reject(new Error('No.')) } });
  expect(await follow(keepLook())(40)).toBe(true);

  vi.stubGlobal('fairuz', { look: { keep: () => new Promise(() => {}) } });
  const isOver = follow(keepLook());
  expect(await isOver(290)).toBe(false);
  expect(await isOver(50)).toBe(true);
});

it('takes the picture once what was clicked is where it goes', async () => {
  const keep = vi.fn(async () => undefined);
  vi.stubGlobal('fairuz', { look: { keep } });
  const there = Promise.withResolvers<void>();
  // What goes on for ever, such as the mark while it works, is nothing to wait for.
  moving = [new Transition(there.promise), { finished: new Promise(() => {}) }];
  const isOver = follow(keepLook());
  await isOver(150);
  expect(keep).not.toHaveBeenCalled();
  there.resolve();
  expect(await isOver(40)).toBe(true);
  expect(keep).toHaveBeenCalledOnce();

  moving = [new Transition(new Promise(() => {}))];
  expect(await follow(keepLook())(260)).toBe(true);
  expect(keep).toHaveBeenCalledTimes(2);
});

it('passes a picture on only while it is new', async () => {
  const pass = vi.fn();
  vi.stubGlobal('fairuz', { look: { keep: async () => undefined, pass } });
  await follow(keepLook())(40);
  passLook();
  expect(pass).toHaveBeenCalledOnce();
  // Saving took long, and they may have gone on meanwhile.
  await vi.advanceTimersByTimeAsync(600);
  passLook();
  expect(pass).toHaveBeenCalledOnce();
});

it('is no reason to keep the window when it can not be passed on', async () => {
  const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const pass = () => {
    throw new Error('The storage is full.');
  };
  vi.stubGlobal('fairuz', { look: { keep: async () => undefined, pass } });
  await follow(keepLook())(40);
  expect(passLook).not.toThrow();
  expect(said).toHaveBeenCalledOnce();
});

it('shows the page once nothing is loading any more and nothing is added', async () => {
  const uncover = vi.fn();
  vi.stubGlobal('fairuz', { look: { uncover } });
  const queryClient = new QueryClient();
  const loaded = Promise.withResolvers<string>();
  void queryClient.fetchQuery({ queryKey: ['plugins'], queryFn: () => loaded.promise });
  const isOver = follow(uncoverWhenQuiet(queryClient));
  expect(await isOver(400)).toBe(false);
  loaded.resolve('three');
  expect(await isOver(50)).toBe(false);
  document.body.append('three');
  expect(await isOver(70)).toBe(false);
  expect(uncover).not.toHaveBeenCalled();
  expect(await isOver(30)).toBe(true);
  expect(uncover).toHaveBeenCalledOnce();
});

it('shows a page that never comes to rest all the same', async () => {
  const uncover = vi.fn();
  vi.stubGlobal('fairuz', { look: { uncover } });
  const queryClient = new QueryClient();
  void queryClient.fetchQuery({ queryKey: ['plugins'], queryFn: () => new Promise(() => {}) });
  const isOver = follow(uncoverWhenQuiet(queryClient));
  expect(await isOver(950)).toBe(false);
  expect(await isOver(60)).toBe(true);
  expect(uncover).toHaveBeenCalledOnce();
});

it('does not wait for what the AI tools answer', async () => {
  vi.stubGlobal('fairuz', { look: { uncover: () => undefined } });
  const queryClient = new QueryClient();
  const queryFn = () => new Promise<never>(() => {});
  void queryClient.fetchQuery({ ...providersQueryOptions(true), queryFn });
  const { queryKey, meta } = providerModelsQueryOptions('claude_code', true);
  void queryClient.fetchQuery({ queryKey, meta, queryFn });
  expect(queryClient.isFetching()).toBe(2);
  expect(await follow(uncoverWhenQuiet(queryClient))(100)).toBe(true);
});

it('has nothing to do in a window that starts as always', async () => {
  vi.stubGlobal('fairuz', { look: { uncover: null } });
  expect(await follow(uncoverWhenQuiet(new QueryClient()))(0)).toBe(true);
});
