import { describe, expect, it } from 'vite-plus/test';
import { canSendQueued, isQueuePaused } from './chat-queue.ts';

const reply = { role: 'assistant' as const, stopReason: 'end_turn' };
const idleAfterReply = { replying: false, last: reply, hasError: false };

describe('chat queue', () => {
  it('sends the next message once the reply is in', () => {
    expect(canSendQueued(idleAfterReply, { sendNow: false })).toBe(true);
    expect(canSendQueued({ ...idleAfterReply, replying: true }, { sendNow: false })).toBe(false);
    expect(canSendQueued(idleAfterReply, null)).toBe(false);
  });

  it('waits after a Stop or an error unless sent now', () => {
    const stopped = {
      ...idleAfterReply,
      last: { role: 'user' as const, stopReason: null },
    };
    const stoppedMidway = { ...idleAfterReply, last: { ...reply, stopReason: 'cancelled' } };
    const failed = { ...idleAfterReply, hasError: true };
    expect(isQueuePaused(stopped, null)).toBe(true);
    expect(isQueuePaused(stoppedMidway, null)).toBe(true);
    expect(canSendQueued(stoppedMidway, { sendNow: true })).toBe(true);
    expect(isQueuePaused(failed, null)).toBe(true);
    expect(canSendQueued(stopped, { sendNow: false })).toBe(false);
    // From before a restart: opening the app sends nothing.
    expect(isQueuePaused(idleAfterReply, { sendNow: false, held: true })).toBe(true);
    expect(canSendQueued(idleAfterReply, { sendNow: false, held: true })).toBe(false);
    expect(canSendQueued(idleAfterReply, { sendNow: true, held: true })).toBe(true);
    expect(canSendQueued(failed, { sendNow: true })).toBe(true);
    // Send now still waits for the stopped reply to wind down.
    expect(canSendQueued({ ...stopped, replying: true }, { sendNow: true })).toBe(false);
  });
});
