import { describe, expect, it } from 'vite-plus/test';
import { kindOfStep, WorkStepSchema } from './work.ts';

describe('what a step is', () => {
  it('goes by its pages unless it says itself whether they read', () => {
    const step = (more: object) =>
      kindOfStep(WorkStepSchema.parse({ id: '1', text: 'x', ...more }));
    const pages = { resourceId: 'book', from: 1, to: 2 };
    expect(step({})).toBeNull();
    expect(step({ pages })).toBe('read');
    expect(step({ pages, isReading: false })).toBe('away');
    expect(step({ isReading: true })).toBe('read');
    expect(step({ isFromMemory: true })).toBe('away');
    expect(step({ pages, doneIn: { quiz: true } })).toBe('quiz');
  });
});
