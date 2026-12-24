// @vitest-environment jsdom
import { expect, it } from 'vite-plus/test';
import { numberAt, withNumbers } from './numbers.ts';

const labelOf = (number: number) => `${number} on the "page"`;

it('makes the numbers of a drawing ones to press, and leaves all others', () => {
  const html = withNumbers('<p title="① here">See ① and ③.</p>', '12', labelOf);
  const host = document.createElement('div');
  host.innerHTML = html;
  expect(host.textContent).toBe('See ① and ③.');
  expect(host.querySelector('p')!.title).toBe('① here');
  const [number, ...others] = host.querySelectorAll('[data-drawn-number]');
  expect(others).toEqual([]);
  expect(number!.getAttribute('aria-label')).toBe('1 on the "page"');
  expect(numberAt(number!)).toBe(1);
  expect(numberAt(host.querySelector('p'))).toBeNull();
});

it('leaves a reply alone that drew nothing', () => {
  expect(withNumbers('Step ①', '', labelOf)).toBe('Step ①');
});
