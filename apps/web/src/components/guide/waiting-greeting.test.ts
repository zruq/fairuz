import { describe, expect, it } from 'vite-plus/test';
import { afterGreeting, NOT_WAITING } from './waiting-greeting.ts';

describe('a greeting that waits for the tutor', () => {
  it('is tried until the tutor is free', () => {
    const once = afterGreeting(NOT_WAITING, NOT_WAITING, 'a', false);
    expect(once).toEqual({ threadId: 'a', tries: 1 });
    const twice = afterGreeting(once, once, 'a', false);
    expect(twice).toEqual({ threadId: 'a', tries: 2 });
    expect(afterGreeting(twice, twice, 'a', true)).toBe(NOT_WAITING);
  });

  it('is not lost when the one before it is heard later', () => {
    // They went on while the first was still on its way to the tutor.
    const second = afterGreeting(NOT_WAITING, NOT_WAITING, 'a', false);
    expect(afterGreeting(second, NOT_WAITING, 'a', true)).toBe(second);
  });

  it('is not lost to another chat', () => {
    const waiting = { threadId: 'a', tries: 1 };
    expect(afterGreeting(waiting, waiting, 'b', true)).toBe(waiting);
    expect(afterGreeting(waiting, waiting, 'b', false)).toEqual({ threadId: 'b', tries: 1 });
  });
});
