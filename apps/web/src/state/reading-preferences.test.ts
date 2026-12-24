// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vite-plus/test';
import { USUAL_TEXT } from '../lib/text-style.ts';
import { useReadingPreferences } from './reading-preferences.ts';

const reopen = async (saved: unknown) => {
  window.localStorage.setItem('fairuz.reading', JSON.stringify({ state: saved, version: 0 }));
  await useReadingPreferences.persist.rehydrate();
  return useReadingPreferences.getState();
};
beforeEach(() => useReadingPreferences.setState({ text: USUAL_TEXT, files: {} }));

it('comes back with what was chosen, and with the usual for what makes no sense', async () => {
  const text = { size: 24, spacing: 'wide', font: 'sans' };
  const files = { a: { left: { part: 1, at: 2, page: 3 } } };
  expect((await reopen({ text, files })).text).toEqual(text);
  expect(useReadingPreferences.getState().files).toEqual(files);
  expect((await reopen({ text: { size: 'big', spacing: 'none', font: 'sans' } })).text).toEqual({
    ...USUAL_TEXT,
    font: 'sans',
  });
  expect((await reopen(null)).text).toEqual(USUAL_TEXT);
});

it('knows where the learner stopped, for the latest files', () => {
  const { keep } = useReadingPreferences.getState();
  const left = (page: number) => ({ left: { part: 1, at: 2, page } });
  keep('a', left(3));
  const files = () => useReadingPreferences.getState().files;
  for (let i = 0; i < 299; i++) keep(`f${i}`, left(1));
  keep('a', left(4));
  keep('new', left(1));
  expect(Object.keys(files())).toHaveLength(300);
  expect(files()['a']).toEqual(left(4));
  expect(files()['f0']).toBeUndefined();
});
