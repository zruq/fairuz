import { expect, it } from 'vite-plus/test';
import { isSecondPress, notePress } from './second-press.ts';

it('tells the second click of a double click from a press of its own', () => {
  expect(isSecondPress(0)).toBe(false);
  notePress(1000);
  expect(isSecondPress(1150)).toBe(true);
  expect(isSecondPress(1600)).toBe(false);
});
