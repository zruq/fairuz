// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { DayPicker } from './day-picker.tsx';

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // It opens at the month of today.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 9) });
});
afterEach(() => {
  close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function pickFrom(min: string, limits: { max?: string; days?: ReadonlySet<string> } = {}) {
  const picked: string[] = [];
  const Picker = () => {
    const [value, setValue] = useState<string | null>(null);
    const pick = (day: string) => {
      picked.push(day);
      setValue(day);
    };
    return <DayPicker value={value} min={min} {...limits} label="Day" onPick={pick} />;
  };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <Picker />
      </I18nProvider>,
    ),
  );
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  const buttons = () => [...host.querySelectorAll<HTMLElement>('button, [role="button"]')];
  const find = (words: string) =>
    buttons().find((b) => b.ariaLabel === words || b.textContent === words);
  return {
    picked,
    find,
    click: (words: string) => act(() => find(words)?.click()),
    /** The months that can be picked. */
    months: () =>
      [...host.querySelectorAll<HTMLButtonElement>('.day-picker-months > button:enabled')].map(
        ({ ariaLabel }) => ariaLabel,
      ),
    chosen: () => host.querySelector('[data-chosen]')?.textContent,
    rows: () => host.querySelectorAll('tbody tr').length,
    /** A day of the month itself. */
    day: (day: string) =>
      [...host.querySelectorAll<HTMLElement>('.day-picker-cell:not([data-beside])')].find(
        ({ textContent }) => textContent === day,
      ),
    beside: (day: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('[data-beside]:enabled')].find(
        ({ textContent }) => textContent === day,
      ),
  };
}

it('goes to any month of any year, but to none that is over', () => {
  const t = pickFrom('2026-12-26');
  t.click('December 2026');
  expect(t.months()).toEqual(['December 2026']);
  expect(t.find('Previous year')).toHaveProperty('disabled', true);
  t.click('Next year');
  t.click('Next year');
  expect(t.months()).toHaveLength(12);
  t.click('June 2028');
  expect(t.find('June 2028')).toBeDefined();
  expect(t.months()).toEqual([]);
});

it('keeps its height from month to month, and lets the days around a month be picked', () => {
  const t = pickFrom('2026-12-26');
  expect(t.rows()).toBe(6);
  // Of November and before today, then of January.
  expect(t.beside('30')).toBeUndefined();
  act(() => t.beside('5')?.click());
  expect(t.picked).toEqual(['2027-01-05']);
  // It is on its own month now, and marked there.
  expect(t.find('January 2027')).toBeDefined();
  expect(t.chosen()).toBe('5');
  t.click('Previous month');
  expect(t.chosen()).toBe('5');
  t.click('Next month');
  t.click('Next month');
  expect(t.find('February 2027')).toBeDefined();
  expect(t.rows()).toBe(6);
});

it('lets only the days it is given be picked, also around the month, and no month after them', () => {
  const t = pickFrom('2027-01-08', {
    max: '2027-02-05',
    days: new Set(['2027-01-08', '2027-01-29', '2027-02-05']),
  });
  const press = (day: string) => act(() => t.day(day)?.click());
  press('9');
  expect(t.picked).toEqual([]);
  press('29');
  expect(t.picked).toEqual(['2027-01-29']);
  expect(t.beside('4')).toBeUndefined();
  act(() => t.beside('5')?.click());
  expect(t.picked).toEqual(['2027-01-29', '2027-02-05']);
  t.click('February 2027');
  expect(t.months()).toEqual(['January 2027', 'February 2027']);
  expect(t.find('Next year')).toHaveProperty('disabled', true);
});
