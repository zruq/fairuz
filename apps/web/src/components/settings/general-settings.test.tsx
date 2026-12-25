// @vitest-environment jsdom
import type { AppSettings, InterfaceSize, OfficeState, Spelling } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { DEFAULT_APP_SETTINGS } from '../../state/provider-selection.ts';
import { useSpellingSync } from '../../state/use-spelling.ts';
import { GeneralSettings } from './general-settings.tsx';

setUpWindow();
afterEach(() => vi.unstubAllGlobals());

const OFFERED = ['de', 'en-GB', 'en-US', 'es', 'fr'];

/** The page over a shell that says what was asked of it. */
async function open(more: Partial<FairuzRpcClient> = {}, shell: object = {}) {
  const sizes: InterfaceSize[] = [];
  const checked: Spelling[] = [];
  let settings: AppSettings = DEFAULT_APP_SETTINGS;
  let tell: (size: InterfaceSize) => void = () => undefined;
  vi.stubGlobal('fairuz', {
    interfaceSize: {
      get: async () => 1,
      set: async (size: InterfaceSize) => {
        sizes.push(size);
        tell(size);
      },
      onChange: (listener: typeof tell) => {
        tell = listener;
        return () => undefined;
      },
    },
    spelling: {
      languages: async () => ({ offered: OFFERED, usual: ['en-US'] }),
      check: async (spelling: Spelling) => void checked.push(spelling),
    },
    ...shell,
  });
  function Page() {
    useSpellingSync();
    return <GeneralSettings />;
  }
  const t = await show(
    [],
    <Page />,
    {},
    {
      getSettings: async () => settings,
      updateSettings: async (patch) => (settings = { ...settings, ...patch } as AppSettings),
      officeState: async () => ({ phase: 'missing', isOwn: false, downloadMb: 223 }) as OfficeState,
      ...more,
    },
  );
  await settle();
  const row = (name: string) => document.querySelector<HTMLElement>(`[aria-label^="${name}"]`);
  const choices = () =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')].map((one) => ({
      name: one.textContent,
      isOn: one.getAttribute('aria-checked') === 'true',
      press: () => settle(() => one.click()),
    }));
  return {
    ...t,
    sizes,
    checked,
    row,
    choices,
    tell: (size: InterfaceSize) => settle(() => tell(size)),
  };
}

describe('the size of the interface', () => {
  it('shows the one there is, also when the keys change it', async () => {
    const t = await open();
    expect(t.row('Interface size')?.textContent).toBe('100%');
    await t.tell(1.25);
    expect(t.row('Interface size')?.textContent).toBe('125%');

    await settle(() => t.row('Interface size')!.click());
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((one) => one.textContent)).toEqual([
      '80%',
      '90%',
      '100%',
      '110%',
      '125%',
      '150%',
    ]);
    await settle(() => options[1]!.click());
    expect(t.sizes).toEqual([0.9]);
    expect(t.row('Interface size')?.textContent).toBe('90%');
  });
});

describe('the spelling', () => {
  it('starts with the languages of the computer, and changes one at a time', async () => {
    const t = await open();
    expect(t.checked).toEqual([null]);
    expect(t.row('Spelling')?.textContent).toBe('English (United States)');
    await settle(() => t.row('Spelling')!.click());
    // What is on comes first, and the others by name.
    expect(t.choices().map(({ name }) => name)).toEqual([
      'English (United States)',
      'English (United Kingdom)',
      'French',
      'German',
      'Spanish',
    ]);
    await t.choices()[2]!.press();
    await settle();
    // The list stays open, and nothing in it moves away from under the pointer.
    expect(t.choices().map(({ isOn }) => isOn)).toEqual([true, false, true, false, false]);
    expect(t.checked.at(-1)).toEqual(['en-US', 'fr']);
    expect(t.row('Spelling')?.textContent).toBe('English (United States), French');

    await t.choices()[0]!.press();
    await t.choices()[2]!.press();
    await settle();
    expect(t.checked.at(-1)).toEqual([]);
    expect(t.row('Spelling')?.textContent).toBe('Off');
  });

  it('is left to the system on a Mac', async () => {
    const t = await open({}, { spelling: undefined });
    expect(t.host.textContent).not.toContain('Spelling');
  });
});

describe('LibreOffice', () => {
  it('is only there to be taken away, and not one of their own', async () => {
    const says = async (state: object) =>
      (await open({ officeState: async () => state as OfficeState })).host.textContent;
    expect(await says({ phase: 'missing', isOwn: false, downloadMb: 223 })).not.toContain('Libre');
    expect(await says({ phase: 'ready', isOwn: true, downloadMb: null })).not.toContain('Libre');
    expect(await says({ phase: 'ready', isOwn: false, downloadMb: null })).toContain('Libre');
  });
});

it('says which Fairuz it is, and what it is made of', async () => {
  const openLicenses = vi.fn();
  const t = await open({}, { openLicenses });
  expect(t.host.textContent).not.toContain('SQLite');
  await t.press('Licenses');
  expect(openLicenses).toHaveBeenCalledOnce();
});
