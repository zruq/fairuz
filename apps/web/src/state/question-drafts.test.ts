import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  clearChatQuestionDrafts,
  clearQuestionDraft,
  getQuestionDraft,
  setQuestionDraft,
} from './question-drafts.ts';

describe('answers not sent yet', () => {
  let stored = new Map<string, string>();
  beforeEach(() => {
    stored = new Map();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('are kept for each card until they are sent, emptied or their chat is deleted', () => {
    setQuestionDraft('chat_1', 'reply_1', [['An exam'], []]);
    setQuestionDraft('chat_1', 'reply_1', [['An exam'], ['45']]);
    setQuestionDraft('chat_1', 'reply_2', [['Yes']]);
    setQuestionDraft('chat_2', 'reply_3', [['No']]);
    expect(getQuestionDraft('reply_1')).toEqual([['An exam'], ['45']]);

    clearQuestionDraft('reply_1');
    expect(getQuestionDraft('reply_1')).toBeNull();
    setQuestionDraft('chat_2', 'reply_3', [[], []]);
    expect(getQuestionDraft('reply_3')).toBeNull();
    clearChatQuestionDrafts('chat_1');
    expect(getQuestionDraft('reply_2')).toBeNull();
  });

  it('forget the oldest of many cards', () => {
    for (let i = 0; i < 40; i++) setQuestionDraft('chat', `reply_${i}`, [['x']]);
    expect(getQuestionDraft('reply_0')).toBeNull();
    expect(getQuestionDraft('reply_39')).toEqual([['x']]);
  });

  it('do without storage that is full, off or unreadable', () => {
    for (const key of ['fairuz.question-drafts']) stored.set(key, '{"not":"a list"}');
    expect(getQuestionDraft('reply_1')).toBeNull();
    vi.stubGlobal('window', {});
    setQuestionDraft('chat', 'reply_1', [['x']]);
    expect(getQuestionDraft('reply_1')).toBeNull();
  });
});
