import { expect, it } from 'vite-plus/test';
import { lineOf } from './log-errors.ts';

it('takes our own words and an error with where it came from', () => {
  const err = new TypeError('It broke.', { cause: new Error('Before that.') });
  const line = lineOf(['[fairuz] a note could not be read:', err, { title: 'my secret title' }])!;
  expect(line).toMatch(/^\[fairuz\] a note could not be read: TypeError: It broke\.\n\s+at /);
  expect(line).toMatch(/\n {2}\[cause\]: Error: Before that\.\n\s+at /);
  expect(line).not.toContain('secret');
});

it('finds the error in what React prints, and nothing in what others do', () => {
  expect(lineOf(['%o\n\n%s\n', new Error('It broke.'), 'my secret title'])).toMatch(
    /^Error: It broke\.\n/,
  );
  expect(lineOf(['my secret title', { a: 1 }])).toBeNull();
  expect(lineOf([])).toBeNull();
});
