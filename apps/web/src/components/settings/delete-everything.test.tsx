// @vitest-environment jsdom
import type { ProviderDescriptor } from '@fairuz/contracts';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { DeleteEverything } from './delete-everything.tsx';

setUpWindow();
afterEach(() => vi.unstubAllGlobals());

const provider = (id: string, canUninstall: boolean) =>
  ({ id, displayName: id, setup: { canUninstall } }) as unknown as ProviderDescriptor;

async function open({
  uninstallProviders = async () => undefined,
  prepare = async () => undefined,
}: { uninstallProviders?: () => Promise<void>; prepare?: () => Promise<void> } = {}) {
  const did: string[] = [];
  vi.stubGlobal('fairuz', {
    deletion: { prepare, deleteEverything: async () => void did.push('delete') },
  });
  const t = await show(
    [],
    <DeleteEverything />,
    {},
    {
      listProviders: async () => ({
        providers: [provider('codex_cli', true), provider('claude_code', false)],
      }),
      uninstallProviders: async () => {
        did.push('uninstall');
        await uninstallProviders();
      },
    },
  );
  await settle();
  await t.press('Delete…');
  const dialog = () => document.querySelector('[role="dialog"]')!;
  const keepTools = () =>
    settle(() => dialog().querySelector<HTMLElement>('input[type="checkbox"]')!.click());
  return { ...t, did, dialog, keepTools };
}

it('says what goes, and deletes only after a yes', async () => {
  const t = await open();
  expect(t.dialog().textContent).toContain('all your projects');
  expect(t.dialog().textContent).toContain('Uninstall Codex too');
  expect(t.dialog().textContent).not.toContain('Claude');
  await t.press('Cancel');
  expect(t.did).toEqual([]);

  await t.press('Delete…');
  await t.press('Delete everything');
  await settle();
  expect(t.did).toEqual(['uninstall', 'delete']);
});

it('goes on without an app that cannot be uninstalled, when they say so', async () => {
  const t = await open({
    uninstallProviders: () => Promise.reject(new Error('Codex is still open.')),
  });
  await t.press('Delete everything');
  await settle();
  expect(t.did).toEqual(['uninstall']);
  expect(t.dialog().textContent).toContain('Codex is still open.');
  await t.keepTools();
  await t.press('Delete everything');
  await settle();
  expect(t.did).toEqual(['uninstall', 'delete']);
});

it('uninstalls nothing when the rest could not be deleted', async () => {
  const t = await open({ prepare: () => Promise.reject(new Error('ENOSPC')) });
  await t.press('Delete everything');
  await settle();
  expect(t.did).toEqual([]);
  expect(t.dialog().textContent).toContain('Nothing was deleted. The disk may be full.');
});

it('is not there when the folder may have other things in it', async () => {
  vi.stubGlobal('fairuz', {});
  const t = await show([], <DeleteEverything />);
  expect(t.host.textContent).toBe('');
});
