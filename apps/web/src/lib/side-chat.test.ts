import type { Thread } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { clampQuote, isListedThread, shownChatIds, withoutOpenMath } from './side-chat.ts';
import { emptyProjectTabs } from '../state/workbench-tabs.ts';
import { placeSelectionBar } from '../components/chat/use-reply-selection.ts';

function thread(patch: Partial<Thread>): Thread {
  return {
    id: 'thr_1',
    projectId: 'proj_1',
    scope: 'project',
    title: 'Side chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
    providerSessionId: null,
    providerId: null,
    ai: null,
    captureCount: 0,
    messageCount: 0,
    parentThreadId: null,
    parentMessageId: null,
    quote: null,
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    ...patch,
  };
}

describe('side chats', () => {
  it('keeps side chats out of lists until something is sent, unless on screen', () => {
    const empty = thread({ parentThreadId: 'thr_0', parentMessageId: 'msg_1' });
    const none = new Set<string>();
    expect(isListedThread(empty, none)).toBe(false);
    expect(isListedThread(empty, new Set(['thr_1']))).toBe(true);
    expect(isListedThread({ ...empty, pinned: true }, none)).toBe(true);
    expect(isListedThread({ ...empty, messageCount: 2 }, none)).toBe(true);
    // An ordinary new chat is listed even before its first message.
    expect(isListedThread(thread({}), none)).toBe(true);
  });

  it('counts the chat beside the reader and chats in tabs as shown', () => {
    const ids = shownChatIds(
      {
        ...emptyProjectTabs(),
        groups: [
          { tabs: [{ kind: 'pdf', id: 'res_1', preview: false }], activeKey: null },
          { tabs: [{ kind: 'chat', id: 'thr_2', preview: false }], activeKey: null },
        ],
      },
      'thr_1',
    );
    expect([...ids].sort()).toEqual(['thr_1', 'thr_2']);
  });

  it('trims long passages at a word', () => {
    expect(clampQuote('  short\n\n\n\npassage ')).toBe('short\n\npassage');
    const long = 'word '.repeat(100);
    const clamped = clampQuote(long, 42);
    expect(clamped.length).toBeLessThanOrEqual(42);
    expect(clamped.endsWith('word…')).toBe(true);
  });

  it('never cuts a quote inside a link', () => {
    const link = '[p. 5](fairuz-resource:book#page=5 "the \\"least\\" $5 (of all)")';
    const quote = `${'word '.repeat(6)}${link} and ${'more '.repeat(20)}`;
    for (let max = 32; max < quote.length; max++) {
      const cut = clampQuote(quote, max);
      expect(cut.includes('](') ? cut.includes(link) : !cut.includes('['), cut).toBe(true);
    }
  });

  it('never cuts a quote inside an equation', () => {
    expect(withoutOpenMath('so $a+b$ and $\\ker f = \\{ v')).toBe('so $a+b$ and ');
    expect(withoutOpenMath('see $$x^2$$ then $$\\int_0')).toBe('see $$x^2$$ then ');
    expect(withoutOpenMath('costs \\$5 and $x$')).toBe('costs \\$5 and $x$');
    const words = 'word '.repeat(20);
    expect(clampQuote(`${words}$a + b + c + d$`, 110)).toBe(`${words.trimEnd()}…`);
  });

  it('keeps the bar for a selection in view, and off the message box', () => {
    const bounds = { left: 0, right: 400, top: 100, bottom: 700 };
    const bar = { width: 200, height: 36 };
    const line = (top: number, left = 50, right = 300) => ({ left, right, top, bottom: top + 18 });
    // Under the last line, in the middle of it.
    expect(placeSelectionBar([line(200)], bounds, bar)).toEqual({ left: 75, top: 224 });
    expect(placeSelectionBar([line(200), line(220, 50, 90)], bounds, bar)?.left).toBe(8);
    expect(placeSelectionBar([line(200, 350, 398)], bounds, bar)?.left).toBe(192);
    // Without room below it goes over the first line.
    expect(placeSelectionBar([line(640), line(670)], bounds, bar)?.top).toBe(598);
    // Of a selection that runs out of view, only what is in view counts.
    expect(placeSelectionBar([line(600), line(900)], bounds, bar)?.top).toBe(624);
    expect(placeSelectionBar([line(20)], bounds, bar)).toBeNull();
  });
});
