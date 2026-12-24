import { MutationObserver, onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createAppQueryClient } from './query-client.ts';

describe('createAppQueryClient', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('loads and saves without a network: the server is on this computer', async () => {
    onlineManager.setOnline(false);
    const client = createAppQueryClient({ onError: () => undefined });
    const saved = new MutationObserver(client, { mutationFn: async () => 'saved' }).mutate();
    const loaded = client.fetchQuery({ queryKey: ['x'], queryFn: async () => 'loaded' });
    const late = new Promise((resolve) => setTimeout(() => resolve('waits for the network'), 200));
    expect(await Promise.race([saved, late])).toBe('saved');
    expect(await Promise.race([loaded, late])).toBe('loaded');
    client.clear();
  });
});
