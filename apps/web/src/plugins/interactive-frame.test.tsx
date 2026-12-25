// @vitest-environment jsdom
import { type KeyShell, type MousePress, PAGE_MESSAGE_MARK } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { MOST_MESSAGES_A_SECOND } from '../../../../plugins/interactive/frame-guard.ts';
import { PageFrame } from '../../../../plugins/interactive/page-frame.tsx';
import { i18n } from '../i18n/i18n.ts';

/** The desktop shell, which the window has before anything of the app is loaded. */
const shell = vi.hoisted(() => {
  const setIn = vi.fn<KeyShell['setIn']>();
  const pressed = new Set<(press: MousePress) => void>();
  const never = () => () => undefined;
  const interactive: KeyShell = {
    setIn,
    onRefused: never,
    onLeft: never,
    onShortcut: never,
    onPressed: (listener) => {
      pressed.add(listener);
      return () => pressed.delete(listener);
    },
  };
  Object.assign(window, { fairuz: { interactive } });
  return { setIn, press: (press: MousePress) => pressed.forEach((listener) => listener(press)) };
});

const on = {
  onSave: vi.fn(),
  onTried: vi.fn(),
  onProblem: vi.fn(),
  onEnter: vi.fn(),
  onMoved: vi.fn(),
  onStopped: vi.fn(),
  onDone: vi.fn(),
};

let close = () => {};
let frame: HTMLIFrameElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.clearAllMocks();
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  act(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <PageFrame
          title="Notice"
          address="http://127.0.0.1:9/interactive/page_1/page"
          look={{ dark: false, lang: 'en', dir: 'ltr' }}
          {...on}
        />
      </I18nProvider>,
    ),
  );
  frame = host.querySelector('iframe')!;
});
afterEach(() => {
  close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Not every test page can be the source of an event in jsdom, so it is set afterwards. */
function send(data: unknown, source: unknown = frame.contentWindow) {
  const event = new MessageEvent('message', { data, origin: 'null' });
  Object.defineProperty(event, 'source', { value: source });
  window.dispatchEvent(event);
}
const message = (rest: object) => ({ mark: PAGE_MESSAGE_MARK, ...rest });

it('locks the page in', () => {
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms');
});

it('lets the keys through to the page that was pressed, by the name the shell has for it', () => {
  frame.getBoundingClientRect = () => new DOMRect(100, 50, 300, 200);
  shell.setIn.mockClear();
  const press = { x: 5, y: 5, isRelease: false };
  shell.press({ ...press, left: 700, top: 50 });
  expect(shell.setIn).not.toHaveBeenCalledWith('page_1');
  shell.press({ ...press, left: 100, top: 50 });
  expect(shell.setIn).toHaveBeenLastCalledWith('page_1');
  expect(on.onEnter).toHaveBeenCalledOnce();
});

it('closes a page that no longer answers, and none that does', () => {
  // Like a real one, it says so only when it is asked.
  const asked = vi
    .spyOn(frame.contentWindow!, 'postMessage')
    .mockImplementation((data: unknown) => {
      expect(data).toEqual(message({ kind: 'ping' }));
      send(message({ kind: 'alive' }));
    });
  vi.advanceTimersByTime(50_000);
  expect(on.onStopped).not.toHaveBeenCalled();
  asked.mockImplementation(() => undefined);
  vi.advanceTimersByTime(20_000);
  expect(on.onStopped.mock.calls).toEqual([['silent']]);
  expect(frame.isConnected).toBe(false);
});

it('says that they came to the end right after how it went, without waiting', () => {
  const heard: string[] = [];
  on.onTried.mockImplementation((text: string) => void heard.push(text));
  on.onDone.mockImplementation(() => void heard.push('done'));
  send(message({ kind: 'tried', text: 'four of five' }));
  send(message({ kind: 'done', text: null }));
  expect(heard).toEqual(['four of five', 'done']);
  send(message({ kind: 'tried', text: 'an older one' }));
  send(message({ kind: 'done', text: 'all five' }));
  expect(heard.slice(2)).toEqual(['all five', 'done']);
  // As from a page that says it each time it draws.
  send(message({ kind: 'done', text: 'all five' }));
  send(message({ kind: 'tried', text: 'all five' }));
  send(message({ kind: 'done', text: null }));
  expect(heard.slice(4)).toEqual(['done', 'done']);
  send(message({ kind: 'done', text: 'four of five' }));
  expect(heard.slice(6)).toEqual(['four of five', 'done']);
  vi.advanceTimersByTime(1_000);
  expect(heard).toHaveLength(8);
});

it('passes on what goes wrong in a page', () => {
  send(message({ kind: 'problem', text: 'x is not defined' }));
  expect(on.onProblem.mock.calls).toEqual([['x is not defined']]);
});

it('gathers what a page tells, however fast it comes', () => {
  for (const text of ['one', 'two', 'three']) send(message({ kind: 'tried', text }));
  send(message({ kind: 'save', saved: '1' }));
  expect(on.onTried).not.toHaveBeenCalled();
  // What is to be kept does not wait: the window can go any time.
  expect(on.onSave.mock.calls).toEqual([['1']]);
  vi.advanceTimersByTime(400);
  expect(on.onTried.mock.calls).toEqual([['three']]);
});

it('takes the word of the page only, but counts what a frame inside it sends', () => {
  const inside = { parent: frame.contentWindow };
  send(message({ kind: 'tried', text: 'made up' }), inside);
  vi.advanceTimersByTime(400);
  expect(on.onTried).not.toHaveBeenCalled();
  for (let i = 0; i <= MOST_MESSAGES_A_SECOND; i++) send(null, inside);
  expect(on.onStopped).toHaveBeenCalledWith('flood');
  expect(frame.isConnected).toBe(false);
});

it('closes at once when something else is shown in the frame', () => {
  frame.dispatchEvent(new Event('load'));
  expect(on.onStopped).not.toHaveBeenCalled();
  frame.dispatchEvent(new Event('load'));
  expect(on.onStopped).toHaveBeenCalledWith('left');
});

it('tells one whose tab was moved from one that went elsewhere, and hears it no more', () => {
  frame.dispatchEvent(new Event('load'));
  // A browser loads a frame again that is put somewhere else, with what it knew at the start.
  const place = frame.parentElement!;
  frame.remove();
  place.append(frame);
  send(message({ kind: 'save', saved: '"old"' }));
  frame.dispatchEvent(new Event('load'));
  expect(on.onMoved).toHaveBeenCalledOnce();
  expect(on.onStopped).not.toHaveBeenCalled();
  expect(on.onSave).not.toHaveBeenCalled();
});
