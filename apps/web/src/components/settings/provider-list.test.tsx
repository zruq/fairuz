// @vitest-environment jsdom
import { type ProviderDescriptor, type ProviderSetupState, serverMessage } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { useRefreshProviders } from '../../state/use-workbench-data.ts';
import { ProviderList } from './provider-list.tsx';

setUpWindow();

const claude = (health: object = {}) =>
  ({
    id: 'claude_code',
    displayName: 'Claude',
    capabilities: {},
    setup: { canInstall: true, canSignIn: true, installCommand: '' },
    health: {
      providerId: 'claude_code',
      available: true,
      authStatus: 'ready',
      version: null,
      warnings: [],
      ...health,
    },
  }) as unknown as ProviderDescriptor;
const signedOut = { authStatus: 'unauthenticated' };

it('can look for AIs again when it could not look at all', async () => {
  let looks = 0;
  const t = await show(
    [],
    <ProviderList />,
    {},
    {
      listProviders: async () => {
        looks += 1;
        if (looks === 1) throw new Error('Too slow');
        return { providers: [claude(signedOut)] };
      },
    },
  );
  await settle();
  expect(t.host.textContent).toBe('Check again');
  await t.press('Check again');
  expect(t.host.textContent).toContain('Claude');
  expect(t.button('Sign in')).toBeDefined();
});

it('says whose account it is, as far as that is known', async () => {
  const says = async (account?: object) => {
    const t = await show(
      [],
      <ProviderList />,
      {},
      { listProviders: async () => ({ providers: [claude({ account })] }) },
    );
    await settle();
    return t.host.textContent;
  };
  expect(await says({ email: 'sam@example.com', plan: 'max' })).toContain(
    'sam@example.com, Max plan',
  );
  expect(await says({ email: 'sam@example.com', plan: null })).toContain('sam@example.comSign out');
  expect(await says({ email: null, plan: 'team_plus' })).toContain('Team plus plan');
  expect(await says()).toContain('Uses your Claude Pro or Max plan.');
});

/** As the server has every window do when signing out is over. */
function Look() {
  const look = useRefreshProviders();
  return <button onClick={() => void look()}>Look</button>;
}

/** A window with Claude signed in, and an app that says `phase` when asked to sign out. */
async function leaving(phase: 'succeeded' | 'failed', after: object) {
  const signedOutOf: string[] = [];
  let health: object = {};
  let done: ProviderSetupState | null = null;
  const t = await show(
    [],
    <>
      <ProviderList />
      <Look />
    </>,
    {},
    {
      listProviders: async () => ({ providers: [claude(health)] }),
      providerSetupStatus: async () => (done ? [done] : []),
      signOutProvider: async (providerId) => {
        signedOutOf.push(providerId);
        health = after;
        done = {
          providerId,
          operation: 'sign_out',
          phase,
          message:
            phase === 'failed'
              ? serverMessage('sign_out_failed', { account: 'Claude' }, 'Couldn’t.')
              : null,
          signInUrl: null,
          acceptsCode: false,
          startedAt: null,
          updatedAt: new Date().toISOString(),
        };
        return done;
      },
    },
  );
  await settle();
  const leave = () => t.host.querySelector<HTMLElement>('[aria-label="Sign out of Claude"]');
  const dialog = () => document.querySelector('[role="dialog"]');
  const signOut = async () => {
    await settle(() => leave()!.focus());
    await settle(() => leave()!.click());
    const [yes] = [...dialog()!.querySelectorAll('button')].filter(
      ({ textContent }) => textContent === 'Sign out',
    );
    await settle(() => yes!.click());
    await settle();
    await t.press('Look');
  };
  return { ...t, signedOutOf, leave, dialog, signOut };
}

it('asks before it signs out, since that reaches further than Fairuz', async () => {
  const t = await leaving('succeeded', signedOut);
  await settle(() => t.leave()!.click());
  expect(t.dialog()?.textContent).toContain(
    'You’ll also be signed out of Claude Code in the terminal.',
  );
  await t.press('Go back');
  expect(t.signedOutOf).toEqual([]);
  await t.signOut();
  expect(t.signedOutOf).toEqual(['claude_code']);
  expect(t.leave()).toBeNull();
  expect(t.button('Sign in')).toBeDefined();
  // The button that had the keyboard is gone.
  expect(document.activeElement).toBe(t.button('Sign in'));
});

it('says so when signing out failed, or changed nothing', async () => {
  const failed = await leaving('failed', {});
  await failed.signOut();
  expect(failed.host.textContent).toContain('Couldn’t sign out of Claude. Try again.');
  expect(failed.host.textContent).not.toContain('still signed in');
  expect(document.activeElement).toBe(failed.leave());

  const same = await leaving('succeeded', {});
  await same.signOut();
  expect(same.host.textContent).toContain('Claude is still signed in.');
  expect(document.activeElement).toBe(same.leave());
});

it('uninstalls an app that Fairuz installed, after it asked', async () => {
  const uninstalled: string[] = [];
  let shown = claude();
  const t = await show(
    [],
    <>
      <ProviderList />
      <Look />
    </>,
    {},
    {
      listProviders: async () => ({ providers: [shown] }),
      providerSetupStatus: async () => [],
      uninstallProvider: async (providerId) => {
        uninstalled.push(providerId);
        shown = claude({ available: false, authStatus: 'missing_binary' });
        return {
          providerId,
          operation: 'uninstall',
          phase: 'succeeded',
          message: null,
          signInUrl: null,
          acceptsCode: false,
          startedAt: null,
          updatedAt: new Date().toISOString(),
        };
      },
    },
  );
  await settle();
  // Their own one is not for Fairuz to take away.
  expect(t.button('Uninstall')).toBeUndefined();
  shown = { ...shown, setup: { ...shown.setup!, canUninstall: true } };
  await t.press('Look');

  await settle(() => t.button('Uninstall')!.focus());
  await t.press('Uninstall');
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('Uninstall Claude Code?');
  expect(dialog.textContent).toContain('Your chats and your sign-in stay.');
  expect(uninstalled).toEqual([]);
  const [yes] = [...dialog.querySelectorAll('button')].filter(
    ({ textContent }) => textContent === 'Uninstall',
  );
  await settle(() => yes!.click());
  await settle();
  await t.press('Look');
  expect(uninstalled).toEqual(['claude_code']);
  expect(t.button('Uninstall')).toBeUndefined();
  expect(document.activeElement).toBe(t.button('Install'));
});
