// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { setUpWindow, settle, show } from '../plugins/testing/window.tsx';
import { useLookAgain } from './use-look-again.ts';

setUpWindow();
afterEach(() => vi.restoreAllMocks());

// The only test in here: a window of another one would listen as well.
it('looks for AIs again when they come back to the window, but not each time', async () => {
  let looks = 0;
  let isSlow = false;
  let now = 1_800_000_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  function Page() {
    useLookAgain();
    return null;
  }
  await show(
    [],
    <Page />,
    {},
    {
      listProviders: async () => {
        looks += 1;
        if (isSlow) await new Promise(() => undefined);
        return { providers: [] };
      },
    },
  );
  await settle();
  const comeBack = async () => {
    await settle(() => window.dispatchEvent(new Event('focus')));
    await settle();
  };
  await comeBack();
  expect(looks).toBe(1);
  now += 11_000;
  await comeBack();
  expect(looks).toBe(2);
  await comeBack();
  expect(looks).toBe(2);

  // One that takes its time is not started again and again meanwhile.
  isSlow = true;
  now += 11_000;
  for (let i = 0; i < 5; i++) {
    now += 4_000;
    await comeBack();
  }
  expect(looks).toBe(3);
});
