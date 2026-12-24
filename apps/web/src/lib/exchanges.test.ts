import type { ThreadMessage } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { toExchanges } from './exchanges.ts';

const say = (id: string, role: 'user' | 'assistant') => ({ id, role }) as ThreadMessage;

describe('toExchanges', () => {
  it('begins one with each message of the learner’s', () => {
    const messages = [
      say('q1', 'user'),
      say('a1', 'assistant'),
      say('a2', 'assistant'),
      say('q2', 'user'),
    ];
    expect(toExchanges(messages).map(({ id, messages: m }) => [id, m.length])).toEqual([
      ['q1', 3],
      ['q2', 1],
    ]);
  });

  it('keeps what the tutor said before anything was asked', () => {
    const messages = [say('a0', 'assistant'), say('q1', 'user')];
    expect(toExchanges(messages).map(({ id }) => id)).toEqual(['a0', 'q1']);
    expect(toExchanges([])).toEqual([]);
  });
});
