import { describe, expect, it } from 'vite-plus/test';
import { tellOnce, useIsTelling } from './telling-tutor.ts';

describe('tellOnce', () => {
  it('ignores a second click until the first is through', async () => {
    let told = 0;
    let finish = () => {};
    const saved = new Promise<void>((resolve) => (finish = resolve));
    const tell = async () => {
      await saved;
      told++;
    };
    const first = tellOnce(tell);
    const second = tellOnce(tell);
    expect(useIsTelling.getState().isTelling).toBe(true);
    finish();
    await Promise.all([first, second]);
    expect(told).toBe(1);
    await tellOnce(tell);
    expect(told).toBe(2);
  });

  it('can be tried again after it failed', async () => {
    await expect(tellOnce(() => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
    expect(useIsTelling.getState().isTelling).toBe(false);
  });
});
