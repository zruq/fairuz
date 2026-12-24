import { expect, it } from 'vite-plus/test';
import { ShownEarly } from './shown-early.ts';

it('ends on what was saved last, once nothing is on its way', () => {
  const early = new ShownEarly<string>();
  early.start('chat', 'a');
  early.start('chat', 'b (shown, not saved)');
  early.start('other', 'x');
  early.keep('chat', 'b');
  expect(early.end('chat', true)).toBeNull();
  expect(early.end('chat', false)).toMatchObject({ saved: 'b', hasFailed: true });
  expect(early.end('other', true)).toMatchObject({ saved: 'x', hasFailed: false });
  // One that failed counts, also when it is not the last one back.
  early.start('chat', 'b');
  early.start('chat', 'c (shown, not saved)');
  expect(early.end('chat', false)).toBeNull();
  early.keep('chat', 'd');
  expect(early.end('chat', true)).toMatchObject({ saved: 'd', hasFailed: true });
  // It starts over with what is there by then.
  early.start('chat', 'c');
  expect(early.end('chat', false)).toMatchObject({ saved: 'c' });
});
