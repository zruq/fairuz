// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { notePress } from '../../components/guide/second-press.ts';
import { RememberKnown } from './remember-known.tsx';

/** Two of these fill a line of the note. */
const long = (letter: string) => letter.repeat(80);
const NAMES = [long('A'), long('B'), long('C')];

let close = () => {};
let items = 0;
/** What the window goes by to know a double click, so that a slow computer makes none of one. */
let now = 0;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  notePress(Number.NEGATIVE_INFINITY);
});
afterEach(() => {
  close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));

/** The offer under a list on which `names` were just ticked, and the learner's note. */
async function shown(names: string[], before = '', onAnswer = (_ids: readonly string[]) => {}) {
  let note = before;
  const profile = () => ({
    content: note,
    updatedAt: null,
    version: `v${note}`,
    filePath: 'profile.md',
  });
  const calls: Partial<FairuzRpcClient> = {
    getProfile: () => Promise.resolve(profile()),
    updateProfile: (content) => {
      note = content;
      return Promise.resolve(profile());
    },
  };
  workbenchStore.setState({
    rpcClient: new Proxy(calls as FairuzRpcClient, {
      get: (own, name) => (Reflect.get(own, name) as unknown) ?? (() => new Promise(() => {})),
    }),
  });
  const itemId = `pi_${items++}`;
  const all = names.map((name, i) => ({ id: `${i}`, name }));
  function List() {
    const [answered, setAnswered] = useState<readonly string[]>([]);
    return (
      <RememberKnown
        itemId={itemId}
        known={all.filter(({ id }) => !answered.includes(id))}
        onAnswer={(ids) => {
          onAnswer(ids);
          setAnswered((before) => [...before, ...ids]);
        }}
        className="around"
      />
    );
  }
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  close = () => {
    act(() => root.unmount());
    place.remove();
  };
  act(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <List />
      </I18nProvider>,
    ),
  );
  const press = async (name: string) => {
    const button = [...place.querySelectorAll('button')].find((b) => b.textContent === name);
    if (!button) return false;
    act(() => button.click());
    await wait(20);
    return true;
  };
  return { place, note: () => note, text: () => place.textContent ?? '', press };
}

/** After this a press is one of its own, not the second of a double click. */
const pause = () => {
  now += 520;
};

describe('the offer to remember what they know', () => {
  it('writes only the line that was read, also with a double click', async () => {
    const { note, press, text } = await shown(NAMES);
    await press('Remember');
    await press('Remember');
    expect(note()).toContain(NAMES[1]);
    expect(note()).not.toContain(NAMES[2]);
    expect(text()).toContain(`you know this: ${NAMES[2]}?`);
    pause();
    await press('Remember');
    expect(note()).toContain(NAMES[2]);
  });

  it('turns down only what was read, and takes nothing back, also with a double click', async () => {
    const { note, press, text } = await shown(NAMES);
    await press('No, thanks');
    await press('No, thanks');
    expect(text()).toContain(`you know this: ${NAMES[2]}?`);
    pause();
    await press('Remember');
    await press('Undo');
    expect(note()).toContain(NAMES[2]);
  });

  it('says what is remembered beside the next offer, and Undo takes all of that out', async () => {
    const { place, note, press, text } = await shown(NAMES, 'I read slowly.');
    await press('Remember');
    expect(text()).toMatch(/Remembered in every project: A+ and B+/);
    pause();
    await press('Remember');
    expect(text()).toMatch(/Remembered in every project: A+, B+, and C+/);
    pause();
    await press('Undo');
    expect(note()).toBe('I read slowly.');
    expect(text()).toBe('');
    // There is no empty space where it was, and the keyboard goes on from there.
    expect(place.querySelector('.around')).toBeNull();
    expect(place.contains(document.activeElement)).toBe(true);
  });

  it('keeps the way back after the next offer is turned down', async () => {
    const { note, press, text } = await shown(NAMES);
    await press('Remember');
    pause();
    await press('No, thanks');
    expect(text()).toMatch(/^Remembered in every project: A+ and B+Undo$/);
    pause();
    await press('Undo');
    expect(note()).toBe('');
  });

  it('keeps the way back when the plugin fails to save that they answered', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { note, press, text } = await shown(NAMES.slice(0, 1), '', () => {
      throw new Error('It could not be saved.');
    });
    await press('Remember');
    expect(note()).toContain(NAMES[0]);
    expect(text()).toContain('Remembered in every project');
    // It is nothing that the learner could do anything about.
    expect(workbenchStore.getState().globalError).toBeNull();
    pause();
    await press('Undo');
    expect(note()).toBe('');
  });

  it('leaves a line that was in the note before', async () => {
    const own = `I have already learned: ${NAMES[0]} and ${NAMES[1]}.`;
    const { note, press, text } = await shown(NAMES, own);
    await press('Remember');
    expect(await press('Undo')).toBe(false);
    pause();
    await press('Remember');
    pause();
    await press('Undo');
    expect(note()).toBe(own);
    expect(text()).toMatch(/^Remembered in every project: A+ and B+$/);
  });
});
