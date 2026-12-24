import { describe, expect, it } from 'vite-plus/test';
import { formatElapsed, isAwaitingRecheck } from './provider-setup.ts';

describe('isAwaitingRecheck', () => {
  const updatedAt = '2026-12-26T10:00:00.000Z';
  const [before, after] = [Date.parse(updatedAt) - 1, Date.parse(updatedAt) + 1];
  const succeeded = { phase: 'succeeded', updatedAt } as const;

  it('holds the card back while the re-check after a successful step is in flight', () => {
    const now = { setup: succeeded, lookedAt: before };
    expect(isAwaitingRecheck({ ...now, providersFetching: true })).toBe(true);
    expect(isAwaitingRecheck({ ...now, providersFetching: false })).toBe(false);
  });

  it('does not hide buttons at every check after that, even if the old state lingers', () => {
    expect(isAwaitingRecheck({ setup: succeeded, lookedAt: after, providersFetching: true })).toBe(
      false,
    );
  });

  it('leaves a failed or cancelled step retryable straight away', () => {
    for (const phase of ['failed', 'cancelled'] as const) {
      const setup = { phase, updatedAt };
      expect(isAwaitingRecheck({ setup, lookedAt: before, providersFetching: true })).toBe(false);
    }
    expect(isAwaitingRecheck({ setup: undefined, lookedAt: before, providersFetching: true })).toBe(
      false,
    );
  });
});

describe('formatElapsed', () => {
  it('formats minutes and seconds', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(9_400)).toBe('0:09');
    expect(formatElapsed(624_000)).toBe('10:24');
  });

  it('adds hours past sixty minutes', () => {
    expect(formatElapsed(3_725_000)).toBe('1:02:05');
  });

  it('reads a negative span as zero', () => {
    expect(formatElapsed(-5_000)).toBe('0:00');
  });
});
