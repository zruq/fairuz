import { type GuidedReading, GuidedReadingSchema } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { isAwayFrom, readNow, wayInReading } from './current-reading.ts';

const NOON = '2026-12-24T12:00:00.000Z';
const reading = (more: Partial<GuidedReading> = {}): GuidedReading => ({
  ...GuidedReadingSchema.parse({
    threadId: 'chat',
    projectId: 'project',
    resourceId: 'book',
    title: 'Chapter 13',
    parts: [
      { title: 'Equals', from: 1, to: 2, lookFor: 'What makes them equal?' },
      { title: 'War', from: 2, to: 3, lookFor: 'What is it?', question: 'Is this war?' },
    ],
    next: { title: 'Chapter 14', page: 4 },
    usedAt: NOON,
  }),
  ...more,
});

describe('what is read now', () => {
  const one = reading();
  const other = reading({ threadId: 'other' });
  const done = reading({ threadId: 'done', stage: 'done' });
  const all = [one, other, done];

  it('is the one of the chat on screen, or else the one they were last at', () => {
    expect(readNow(all, ['other'], 'chat')).toEqual({ reading: other, isChatOnScreen: true });
    expect(readNow(all, ['something else'], 'chat')).toEqual({
      reading: one,
      isChatOnScreen: false,
    });
    expect(readNow(all, ['something else'], null)).toBeNull();
  });

  it('shows one that is read only with its own chat, after one that goes on', () => {
    expect(readNow(all, ['done'], null)?.reading).toBe(done);
    expect(readNow(all, ['done'], 'chat')?.reading).toBe(one);
    expect(readNow(all, [], 'done')).toBeNull();
  });
});

describe('the way on', () => {
  const way = (more: Partial<GuidedReading>, at = { isOnScreen: true, isAway: false }) =>
    wayInReading(reading(more), at);

  it('goes from part to part, past a question, to the end', () => {
    expect(way({})).toBe('next');
    // The question comes first, so this is not the end yet.
    expect(way({ at: 1 })).toBe('next');
    expect(way({ at: 1, stage: 'asked' })).toBe('skip');
    expect(way({ at: 1, stage: 'answered' })).toBe('done');
    expect(way({ at: 1, spoken: ['question 1'] })).toBe('done');
    expect(way({ stage: 'done' })).toBe('start');
    expect(way({ stage: 'done', next: null })).toBeNull();
  });

  it('first brings back the book, and then the place they were at', () => {
    expect(way({}, { isOnScreen: false, isAway: true })).toBe('open');
    expect(way({}, { isOnScreen: true, isAway: true })).toBe('resume');
  });

  it('takes them for away only when nothing was read or said', () => {
    const later = Date.parse(NOON) + 4 * 60 * 60 * 1000;
    expect(isAwayFrom(reading(), undefined, later)).toBe(true);
    expect(isAwayFrom(reading(), new Date(later - 1000).toISOString(), later)).toBe(false);
    expect(isAwayFrom(reading({ usedAt: new Date(later).toISOString() }), NOON, later)).toBe(false);
  });
});
