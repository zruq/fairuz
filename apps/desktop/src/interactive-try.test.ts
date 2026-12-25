import { EventEmitter } from 'node:events';
import type { PageTryRequest, PageTryResult } from '@fairuz/contracts';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { errorOf, servePageTries } from './interactive-try.ts';

vi.mock('electron', () => ({ app: {}, BrowserWindow: class {}, session: {} }));

const FINE: PageTryResult = {
  errors: [],
  stoppedAt: null,
  text: 'Guess',
  tried: null,
  saved: null,
  done: false,
  isTooWide: false,
  moved: [],
  picture: null,
};

let server: EventEmitter & { send: ReturnType<typeof vi.fn>; connected: boolean };
/** Those that are being tried. */
let running: Array<{ id: string; end: (result?: PageTryResult) => void; fail: () => void }>;
beforeEach(() => {
  running = [];
  server = Object.assign(new EventEmitter(), { send: vi.fn(), connected: true });
  servePageTries(server as never, ({ id }: PageTryRequest, signal: AbortSignal) => {
    const { promise, resolve, reject } = Promise.withResolvers<PageTryResult>();
    const stop = () => resolve({ ...FINE, errors: ['Stopped.'] });
    signal.addEventListener('abort', stop, { once: true });
    const fail = () => reject(new Error('no window'));
    running.push({ id, end: (result = FINE) => resolve(result), fail });
    return promise;
  });
});
const ask = (id: string) => {
  const address = 'http://127.0.0.1:1/interactive/x/page';
  server.emit('message', { kind: 'page_try.request', id, address, steps: [], width: 720 });
};
const settle = () => new Promise((done) => setTimeout(done, 0));
const answers = () =>
  server.send.mock.calls.map(([{ id, result }]) => [id, ...result.errors] as string[]);

it('tries one after the other, and answers each', async () => {
  ask('a');
  ask('b');
  await settle();
  expect(running.map(({ id }) => id)).toEqual(['a']);
  running[0]!.end();
  await settle();
  expect(running.map(({ id }) => id)).toEqual(['a', 'b']);
  running[1]!.end();
  await settle();
  expect(answers()).toEqual([['a'], ['b']]);
});

it('is free for the next one as soon as one is stopped, also one that waits', async () => {
  for (const id of ['a', 'b', 'c']) ask(id);
  await settle();
  server.emit('message', { kind: 'page_try.stop', id: 'b' });
  server.emit('message', { kind: 'page_try.stop', id: 'a' });
  await settle();
  expect(running.map(({ id }) => id)).toEqual(['a', 'c']);
  expect(answers()).toEqual([
    ['a', 'Stopped.'],
    ['b', 'It could not be tried: Stopped.'],
  ]);
});

it('names the line of the page, and none of the kit', () => {
  const page = 'http://127.0.0.1:1/interactive/x/page?theme=light';
  const error = { message: 'x is not defined', lineNumber: 5 };
  expect(errorOf({ ...error, sourceId: page }, page)).toBe('x is not defined (line 5)');
  const kit = page.replace(/page.*/, 'shelf/kit.js');
  expect(errorOf({ ...error, sourceId: kit }, page)).toBe('x is not defined');
});

it('answers also when there was no window for it', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  ask('a');
  await settle();
  running[0]!.fail();
  await settle();
  expect(answers()).toEqual([['a', 'It could not be tried: no window']]);
  log.mockRestore();
});
