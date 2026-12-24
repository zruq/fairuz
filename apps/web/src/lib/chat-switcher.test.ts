import type { Thread } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { filterChats, moveSwitcherIndex } from './chat-switcher.ts';

function thread(id: string, title: string, patch: Partial<Thread> = {}): Thread {
  return {
    id,
    projectId: 'proj_1',
    scope: 'project',
    title,
    resourceId: null,
    pageNum: null,
    pinned: false,
    providerSessionId: null,
    providerId: null,
    ai: null,
    captureCount: 0,
    messageCount: 2,
    parentThreadId: null,
    parentMessageId: null,
    quote: null,
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    ...patch,
  };
}

describe('chat switcher', () => {
  const chats = [
    thread('a', 'Révision du chapitre 2'),
    thread('b', 'Eigenvalues', { pinned: true }),
    thread('c', 'Side chat', { parentMessageId: 'm1', quote: 'the kernel of $f$' }),
  ];

  it('lists pinned chats first and searches without accents, by shown names too', () => {
    expect(filterChats(chats, '').map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(filterChats(chats, 'revision').map((t) => t.id)).toEqual(['a']);
    // An unnamed side chat shows (and is found) by its passage.
    expect(filterChats(chats, 'kernel').map((t) => t.id)).toEqual(['c']);
  });

  it('moves the highlight with the list keys, wrapping at the ends', () => {
    expect(moveSwitcherIndex('ArrowDown', 3, 4, true)).toBe(0);
    expect(moveSwitcherIndex('ArrowUp', 0, 4, true)).toBe(3);
    expect(moveSwitcherIndex('PageDown', 1, 4, true)).toBe(3);
    expect(moveSwitcherIndex('End', 0, 4, true)).toBe(3);
    // With text typed, Home/End move the caret instead.
    expect(moveSwitcherIndex('Home', 2, 4, false)).toBeNull();
    expect(moveSwitcherIndex('a', 0, 4, true)).toBeNull();
    expect(moveSwitcherIndex('ArrowDown', 0, 0, true)).toBeNull();
  });
});
