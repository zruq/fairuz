// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { threadErrorFromNotice } from '../../lib/server-messages.ts';
import { TurnFailure } from './turn-failure.tsx';

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('says when a limit resets, until that is over', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 14, 0) });
  const resetsAt = new Date(2026, 11, 28, 14, 5).toISOString();
  const error = threadErrorFromNotice({
    code: 'turn_quota_exceeded',
    params: { provider: 'Gemini', resetsAt },
    message: 'No.',
  });
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <TurnFailure error={error} canRetry onRetry={() => undefined} onDismiss={() => undefined} />
      </I18nProvider>,
    ),
  );
  const said = () => document.querySelector('p')!.textContent;
  expect(said()).toMatch(/Gemini usage limit\. It resets at 2:05\sPM\. Try again then/u);
  // It stays in the chat, and nobody touches it.
  await act(async () => vi.advanceTimersByTime(5 * 60_000));
  expect(said()).toMatch(/Gemini usage limit\. It should have reset by now, so try again\.$/u);
  act(() => root.unmount());
});
