import { expect, it } from 'vite-plus/test';
import { joinHalves } from './letter-halves.ts';

it('puts the halves of a letter back together, and leaves a lone half alone', () => {
  const chars = Array.from({ length: 'a𝑢b'.length }, (_, i) => ({ text: 'a𝑢b'[i]!, x: i }));
  expect(joinHalves(chars)).toEqual([
    { text: 'a', x: 0 },
    { text: '𝑢', x: 1 },
    { text: 'b', x: 3 },
  ]);
  const lone = [{ text: '\ud835' }, { text: 'b' }, { text: '\udc62' }];
  expect(joinHalves(lone)).toEqual(lone);
});
