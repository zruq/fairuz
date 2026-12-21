import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_NOTE_TITLE,
  defaultTitleNumber,
  nextDefaultTitle,
  pageTitleSource,
  savedItemsIn,
  savedItemsReply,
} from './default-text.ts';
import { RpcErrorSchema } from './rpc.ts';
import { parseServerMessage, serverMessage, ServerMessageSchema } from './server-messages.ts';

describe('server messages', () => {
  it('round-trips a coded message and keeps raw output apart from it', () => {
    const message = serverMessage(
      'turn_failed',
      { provider: 'Claude' },
      'Claude could not finish.',
      '  exit code 1\n',
    );
    expect(message.detail).toBe('exit code 1');
    expect(ServerMessageSchema.parse(JSON.parse(JSON.stringify(message)))).toEqual(message);
    expect(RpcErrorSchema.parse(message)).toMatchObject(message);
    expect(parseServerMessage(message)).toEqual({
      code: 'turn_failed',
      params: { provider: 'Claude' },
    });
    expect(serverMessage('chat_not_found', {}, 'Gone', '  ')).not.toHaveProperty('detail');
  });

  it('passes an unknown code over the wire, and does not recognise it or bad params', () => {
    const later = ServerMessageSchema.parse({ code: 'from_a_newer_server', message: 'New.' });
    expect(later.params).toEqual({});
    expect(parseServerMessage(later)).toBeNull();
    expect(parseServerMessage({ code: 'turn_failed', params: {} })).toBeNull();
    expect(parseServerMessage({ code: 'toString', params: {} })).toBeNull();
  });
});

describe('default names and replies', () => {
  it('recognises the names it makes and nothing else', () => {
    const second = nextDefaultTitle('Whiteboard', new Set(['Whiteboard']));
    expect(second).toBe('Whiteboard 2');
    expect(defaultTitleNumber(second, 'Whiteboard')).toBe(2);
    expect(defaultTitleNumber('Notes', DEFAULT_NOTE_TITLE)).toBe(1);
    for (const own of ['Notes 1', 'Notes 02', 'Notes on limits', 'notes', 'Notes 2 ']) {
      expect(defaultTitleNumber(own, DEFAULT_NOTE_TITLE)).toBeNull();
    }
  });

  it('finds the PDF in a page name only for that page', () => {
    expect(pageTitleSource('Analysis I, p. 12', 12)).toBe('Analysis I');
    expect(pageTitleSource('Analysis I, p. 12', 2)).toBeNull();
    expect(pageTitleSource('Analysis I, p. 12', null)).toBeNull();
  });

  it('recognises its own reply, not the tutor’s', () => {
    const artifactIds = ['a', 'b'];
    expect(savedItemsIn({ artifactIds, content: savedItemsReply(2) })).toBe(2);
    expect(savedItemsIn({ artifactIds, content: 'I saved two quizzes.' })).toBeNull();
  });
});
