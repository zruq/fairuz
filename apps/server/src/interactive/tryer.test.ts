import { expect, it } from 'vite-plus/test';
import { desktopPageTryer } from './tryer.ts';

it('tells the shell when nobody waits for a try any more', async () => {
  const sent: Array<{ kind: string; id: string }> = [];
  let answer: (message: unknown) => void = () => undefined;
  const tryPage = desktopPageTryer({
    send: (message) => sent.push(message) > 0,
    on: (event: string, listener: (message: unknown) => void) => {
      if (event === 'message') answer = listener;
    },
  })!;
  const stop = new AbortController();
  const tried = tryPage({ address: 'x', steps: [], width: 720 }, stop.signal);
  stop.abort();
  expect(sent.map(({ kind }) => kind)).toEqual(['page_try.request', 'page_try.stop']);
  expect(sent[1]!.id).toBe(sent[0]!.id);
  const result = { errors: ['Stopped.'], stoppedAt: null, text: '', tried: null, saved: null };
  const whole = { ...result, done: false, isTooWide: false, moved: [], picture: null };
  answer({ kind: 'page_try.reply', id: sent[0]!.id, result: whole });
  expect(await tried).toEqual(whole);
});

it('is not there without a desktop app', () => {
  expect(desktopPageTryer({ on: () => undefined })).toBeUndefined();
});
