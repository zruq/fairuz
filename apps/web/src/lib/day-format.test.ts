import { describe, expect, it } from 'vite-plus/test';
import { createFormatters } from '../i18n/format.ts';
import { createDayFormat } from './day-format.ts';

const MONDAY_FIRST = { firstDay: 1, weekend: [6, 7] };
const SATURDAY_FIRST = { firstDay: 6, weekend: [5, 6] };

describe('createDayFormat', () => {
  it('follows the region’s week', () => {
    const monday = createDayFormat(createFormatters('en'), MONDAY_FIRST);
    expect(monday.week).toEqual([1, 2, 3, 4, 5, 6, 0]);
    // 2026-12-27 is a Sunday: the end of a week that starts on Monday.
    expect(monday.weekStart('2026-12-27')).toBe('2026-12-21');
    expect(monday.isWeekend('2026-12-27')).toBe(true);

    const saturday = createDayFormat(createFormatters('ar'), SATURDAY_FIRST);
    expect(saturday.week).toEqual([6, 0, 1, 2, 3, 4, 5]);
    expect(saturday.weekStart('2026-12-25')).toBe('2026-12-19');
    expect(saturday.isWeekend('2026-12-27')).toBe(false);
  });

  it('names days and durations in the interface language', () => {
    const en = createDayFormat(createFormatters('en'), MONDAY_FIRST);
    expect(en.day('2027-01-01')).toBe('Fri, Jan 1');
    expect(en.weekday(0, 'long')).toBe('Sunday');
    expect([en.duration(45), en.duration(60), en.duration(95)]).toEqual([
      '45 min',
      '1 hr',
      '1 hr 35 min',
    ]);
    expect([en.shortDuration(45), en.shortDuration(95)]).toEqual(['45m', '1h 35m']);
    expect(en.month('2027-01-01')).toBe('January 2027');
    const fr = createDayFormat(createFormatters('fr'), MONDAY_FIRST);
    expect(fr.weekday(3)).toBe('mer.');
  });

  it('names a week by its first and last day, also across months', () => {
    const en = createDayFormat(createFormatters('en'), MONDAY_FIRST);
    // Intl puts thin spaces around the dash.
    const span = (first: string) => en.span(first).replaceAll(/\s+/g, ' ');
    expect(span('2026-12-21')).toBe('December 21 – 27, 2026');
    expect(span('2026-12-28')).toBe('December 28, 2026 – January 3, 2027');
  });

  it('names study days as a stretch when they follow each other in the local week', () => {
    const en = createDayFormat(createFormatters('en'), MONDAY_FIRST);
    const days = (weekdays: number[]) => en.weekdays(weekdays).replaceAll(/\s+/g, ' ');
    expect(days([1, 2, 3, 4, 5])).toBe('Monday – Friday');
    expect(days([0, 6])).toBe('Sat, Sun');
    expect(days([5, 1, 3])).toBe('Mon, Wed, Fri');
    const ar = createDayFormat(createFormatters('ar'), SATURDAY_FIRST);
    expect(ar.weekdays([6, 0, 1])).toContain('السبت');
  });

  it('keeps titles in another script in one piece', () => {
    const ar = createDayFormat(createFormatters('ar'), SATURDAY_FIRST);
    expect(ar.names(['Cyclic groups', 'Cosets'])).toBe(
      '\u2068Cyclic groups\u2069 و\u2068Cosets\u2069',
    );
  });
});
