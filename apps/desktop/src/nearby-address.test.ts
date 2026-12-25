import { describe, expect, it } from 'vite-plus/test';
import { guardOf, isNearby } from './nearby-address.ts';

describe('addresses around this computer', () => {
  it('knows this computer and the network it is on', () => {
    for (const address of [
      '127.0.0.1',
      '127.8.8.8',
      '0.0.0.0',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '::1',
      '::',
      'fe80::1',
      'fd12:3456::1',
      '::ffff:127.0.0.1',
      '::ffff:192.168.0.10',
    ]) {
      expect(isNearby(address), address).toBe(true);
    }
  });

  it('leaves the rest of the internet alone', () => {
    for (const address of ['8.8.8.8', '172.32.0.1', '193.168.1.1', '2606:4700::1111']) {
      expect(isNearby(address), address).toBe(false);
    }
  });
});

describe('what a page may ask for', () => {
  const HOSTS: Record<string, string[]> = {
    'site.example': ['93.184.216.34'],
    'pictures.example': ['2606:4700::1111'],
    'router.example': ['192.168.1.1'],
    'both.example': ['93.184.216.34', '127.0.0.1'],
    'school.lan': ['10.0.0.8'],
    localhost: ['127.0.0.1', '::1'],
    '::1': ['::1'],
  };
  const guard = (page: string, { hosts = HOSTS, proxy = false } = {}) =>
    guardOf(page, {
      resolve: async (host) => {
        const found = hosts[host];
        if (!found) throw new Error('ERR_NAME_NOT_RESOLVED');
        return found;
      },
      usesProxy: () => Promise.resolve(proxy),
    });

  it('is the internet, and nothing around this computer', async () => {
    const isAllowed = guard('https://site.example/page');
    for (const url of [
      'https://site.example/a.css',
      'https://pictures.example/a.png',
      'wss://site.example/live',
      'data:image/png;base64,AA==',
    ]) {
      expect(await isAllowed(url), url).toBe(true);
    }
    for (const url of [
      'http://router.example/',
      'http://localhost:9000/',
      'http://[::1]/',
      'http://both.example/',
      'http://nowhere.example/',
      'file:///etc/passwd',
    ]) {
      expect(await isAllowed(url), url).toBe(false);
    }
  });

  it('is its own host too when that one is nearby, but no other', async () => {
    for (const page of ['http://school.lan/course', 'http://localhost:8080/', 'http://[::1]:80/']) {
      const isAllowed = guard(page);
      expect(await isAllowed(new URL('/style.css', page).href), page).toBe(true);
      expect(await isAllowed('http://router.example/'), page).toBe(false);
    }
  });

  it('is no longer its own host once that leads to this computer', async () => {
    const hosts = { ...HOSTS };
    const isAllowed = guard('https://site.example/page', { hosts });
    expect(await isAllowed('https://site.example/page')).toBe(true);
    for (const addresses of [['127.0.0.1'], ['93.184.216.34', '192.168.1.1'], []]) {
      hosts['site.example'] = addresses;
      expect(await isAllowed('https://site.example/api'), addresses.join()).toBe(false);
    }
    // Nor one that said so from the start, next to an address on the internet.
    expect(await guard('http://both.example/')('http://both.example/')).toBe(false);
  });

  it('is its own host when only the proxy can look it up', async () => {
    const page = 'https://elsewhere.example/page';
    expect(await guard(page)(page)).toBe(false);
    const isAllowed = guard(page, { proxy: true });
    expect(await isAllowed(page)).toBe(true);
    expect(await isAllowed('http://router.example/')).toBe(false);
  });
});
