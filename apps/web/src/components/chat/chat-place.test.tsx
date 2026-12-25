// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { useChatPlace } from './use-chat-place.ts';

/** Where somebody is in a chat, while that is still finding its size. */

const LINE = 100;
let grows: () => void = () => undefined;
let chat: ReturnType<typeof useChatPlace>;
let scroller: HTMLElement;
let width = 600;
const host = document.createElement('div');

/** Ten lines of text in a window of three, each as high as `LINE`, after `above` that came late. */
function Chat({ above = 0 }: { above?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const nothing = () => undefined;
  chat = useChatPlace({
    chatKey: 'c',
    scroller: ref,
    isSent: false,
    footRoom: 0,
    onMoved: nothing,
  });
  return (
    <div ref={ref} data-above={above}>
      <div data-message-id="m1" className="fairuz-prose">
        {Array.from({ length: 10 }, (_, i) => (
          <p key={i}>{i}</p>
        ))}
      </div>
    </div>
  );
}
const root = () => createRoot(host);
let shown: ReturnType<typeof root>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('CSS', { escape: (name: string) => name });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(change: () => void) {
        grows = change;
      }
      observe() {}
      disconnect() {}
    },
  );
  const above = () => Number(host.firstElementChild?.getAttribute('data-above') ?? 0);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const at = this.matches('p') ? above() + Number(this.textContent) * LINE : 0;
    return { top: at - (this.matches('p') ? host.firstElementChild!.scrollTop : 0) } as DOMRect;
  });
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => above() + 10 * LINE);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(3 * LINE);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  Element.prototype.scrollTo = function (this: Element, to?: ScrollToOptions | number) {
    if (typeof to === 'object') this.scrollTop = to.top ?? 0;
  } as typeof Element.prototype.scrollTo;
  document.body.append(host);
  shown = root();
  act(() => shown.render(<Chat />));
  scroller = host.firstElementChild as HTMLElement;
});
afterEach(() => {
  act(() => shown.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('stays where a search or a quote brought them, when the chat gets its size only then', () => {
  // The browser would stop at the end: the last three lines are on the page.
  expect(scroller.scrollTop).toBe(10 * LINE);
  act(() => chat.release());
  scroller.scrollTop = 4 * LINE;
  act(() => chat.holdHere());
  act(() => shown.render(<Chat above={250} />));
  width = 400;
  // The browser says both a moment later. By then it looks as if the layout had moved the page.
  scroller.dispatchEvent(new Event('scroll'));
  act(() => grows());
  expect(scroller.scrollTop).toBe(250 + 4 * LINE);
});
