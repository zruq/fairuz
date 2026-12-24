import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createTestDir, removeTestDir, writeShellScript } from '../test-support.ts';
import { addressIn } from './account.ts';
import { AgyAcpProviderAdapter } from './agy-acp-adapter.ts';

describe('whose account it is', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) removeTestDir(dir);
  });

  /** An `agy` that says this about its sign-in. */
  function agy(status: string) {
    const dir = createTestDir('agy-probe-');
    dirs.push(dir);
    const binaryPath = join(dir, 'agy');
    writeShellScript(
      binaryPath,
      `case "$*" in --version) echo 1.6.4;; "login --status") ${status};; esac`,
    );
    return new AgyAcpProviderAdapter({
      binaryPath,
      settingsFilePath: join(dir, 'settings.json'),
    }).probe();
  }

  it.skipIf(process.platform === 'win32')(
    'is in what the Antigravity CLI says about its sign-in',
    async () => {
      const health = await agy('echo "Signed in as sam@example.com (Google OAuth)."');
      expect(health).toMatchObject({ authStatus: 'ready', version: '1.6.4' });
      expect(health.account).toEqual({ email: 'sam@example.com', plan: null });
    },
  );

  it.skipIf(process.platform === 'win32')(
    'is left out when it says nothing of it, or nobody is signed in',
    async () => {
      const silent = await agy('echo "Signed in (API key)."');
      expect([silent.authStatus, silent.account]).toEqual(['ready', undefined]);
      const out = await agy('echo "Error: sam@example.com was signed out" >&2; exit 1');
      expect([out.authStatus, out.account]).toEqual(['unauthenticated', undefined]);
    },
  );

  it('is found in a sentence, without what stands around it', () => {
    expect(addressIn('Signed in as a.b+c@mail.example.co.uk.')).toBe('a.b+c@mail.example.co.uk');
    expect(addressIn('Account: <sam@example.com>, active')).toBe('sam@example.com');
    expect(addressIn('Signed in as سام@مثال.إختبار (Google)')).toBe('سام@مثال.إختبار');
    expect(addressIn('Signed in @ home.')).toBeNull();
  });
});
