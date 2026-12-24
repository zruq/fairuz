// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { showQuoted } from '../components/chat/use-quotes.ts';
import { layNothingOut, tintsOf } from '../plugins/testing/window.tsx';
import { useShownMatch, useShowMatch } from './shown-match.ts';

/** What a chat was opened for is shown in it once it is there, and stays. */

const makeWay = vi.fn<() => void>();
const onShown = vi.fn<() => void>();
let root: ReturnType<typeof createRoot>;
const host = document.createElement('div');
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  layNothingOut();
  makeWay.mockClear();
  onShown.mockClear();
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useShownMatch.setState({ waiting: null });
  vi.unstubAllGlobals();
});

function Chat({ said }: { said: string | null }) {
  const chat = useRef<HTMLDivElement>(null);
  useShowMatch({ kind: 'chat', id: 'thr_1' }, chat, makeWay, onShown);
  return <div ref={chat}>{said ? <p data-message-id="msg_1">{said}</p> : null}</div>;
}

it('says once that what a search found is in view', async () => {
  act(() => root.render(<Chat said={null} />));
  const match = { kind: 'chat', id: 'thr_1', messageId: 'msg_1', query: 'wall' } as const;
  act(() => useShownMatch.getState().show(match));
  expect(onShown).not.toHaveBeenCalled();
  await act(async () => root.render(<Chat said="It has a wall." />));
  expect(onShown).toHaveBeenCalledTimes(1);
  // After what else keeps the scroll position has let go.
  expect(makeWay.mock.invocationCallOrder[0]).toBeLessThan(onShown.mock.invocationCallOrder[0]!);
});

it('keeps the tint of a quote when its reply is drawn again', async () => {
  act(() => root.render(<Chat said="It has a wall." />));
  const reply = host.querySelector('p')!;
  /** The words before what is tinted. */
  const before = () =>
    tintsOf('quoted').map((r) => r.startContainer.textContent!.slice(0, r.startOffset));
  showQuoted(reply, 'a wall');
  expect(before()).toEqual(['It has ']);
  await act(async () => {
    reply.innerHTML = 'Now it has a wall.';
  });
  expect(before()).toEqual(['Now it has ']);
});
