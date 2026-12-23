import { expect, it } from 'vite-plus/test';
import { FairuzDatabase } from '../db.ts';
import { DaysService } from './days-service.ts';

it('goes by the day of the window that asks, while that can be right', () => {
  const db = new FairuzDatabase(':memory:');
  const days = new DaysService({ db, today: () => '2026-12-24' });
  const today = (windowDay?: string) => days.now(windowDay).today;
  expect(today()).toBe('2026-12-24');
  // Around midnight, or with the server a moment ahead.
  expect(today('2026-12-25')).toBe('2026-12-25');
  expect(today('2026-12-23')).toBe('2026-12-23');
  expect(today('2026-12-26')).toBe('2026-12-24');
  // A day that has passed can't be kept free, by the same day.
  expect(() => days.change({ free: ['2026-12-23'] })).toThrow();
  days.change({ free: ['2026-12-23'] }, { windowDay: '2026-12-23' });
  expect(days.now().freeDays).toEqual(['2026-12-23']);
  db.close();
});
