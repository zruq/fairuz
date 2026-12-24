// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import {
  endMessageEdit,
  keepMessageEdit,
  startMessageEdit,
  useMessageEdits,
} from './message-edits.ts';

beforeEach(() => useMessageEdits.setState({}, true));

it('keeps an edit under way in each chat until it ends', () => {
  startMessageEdit('chat_1', 'message_1');
  keepMessageEdit('chat_1', 'message_1', 'Why a basis?');
  startMessageEdit('chat_2', 'message_2');
  expect(useMessageEdits.getState()['chat_1']).toEqual({
    messageId: 'message_1',
    text: 'Why a basis?',
  });

  endMessageEdit('chat_1');
  expect(useMessageEdits.getState()).toEqual({ chat_2: { messageId: 'message_2' } });

  startMessageEdit('chat_2', 'message_3');
  expect(useMessageEdits.getState()['chat_2']?.text).toBeUndefined();
});

it('has it again after a restart, and none that ended', async () => {
  keepMessageEdit('chat_1', 'message_1', 'Why a basis?');
  startMessageEdit('chat_2', 'message_2');
  endMessageEdit('chat_2');
  const again = async () => {
    vi.resetModules();
    return (await import('./message-edits.ts')).useMessageEdits.getState();
  };
  expect(await again()).toEqual({ chat_1: { messageId: 'message_1', text: 'Why a basis?' } });
  window.localStorage.setItem('fairuz.message-edits', '{"chat_1": 3');
  expect(await again()).toEqual({});
});
