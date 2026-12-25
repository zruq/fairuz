// @vitest-environment jsdom
import { expect, it } from 'vite-plus/test';
import { setUpWindow, show } from '../../plugins/testing/window.tsx';
import { keysToShow, ShortcutsPage } from './shortcuts-page.tsx';

setUpWindow();

it('names the keys as this computer does', () => {
  expect(keysToShow(['Mod', 'Shift', 'F'], false, false)).toEqual(['Ctrl', 'Shift', 'F']);
  expect(keysToShow(['Mod', 'Shift', 'F'], true, false)).toEqual(['⇧', '⌘', 'F']);
  // The tabs have the same key on a Mac.
  expect(keysToShow(['Ctrl', 'Shift', 'Tab'], true, false)).toEqual(['⌃', '⇧', 'Tab']);
  expect(keysToShow(['Shift', 'Enter'], true, false)).toEqual(['⇧', '↩']);
  expect(keysToShow(['Mod', 'Alt', 'Shift', 'R'], true, false)).toEqual(['⌥', '⇧', '⌘', 'R']);
});

it('turns pages the way the language reads', () => {
  expect(keysToShow(['Next'], false, false)).toEqual(['→']);
  expect(keysToShow(['Next'], false, true)).toEqual(['←']);
  expect(keysToShow(['Previous'], false, true)).toEqual(['→']);
});

it('lists them by where they work', async () => {
  const t = await show([], <ShortcutsPage />, {}, {});
  const titles = [...t.host.querySelectorAll('h2')].map((one) => one.textContent);
  expect(titles).toEqual(['Anywhere', 'In a project', 'In the chat', 'In a quiz', 'In a file']);
  const rows = [...t.host.querySelectorAll('dl > div')].map((one) => one.textContent);
  expect(rows).toContain('Reopen closed tabCtrlShiftT');
  expect(rows).toContain('Select an area over textAltdrag');
});
