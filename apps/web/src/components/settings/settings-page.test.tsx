// @vitest-environment jsdom
import type { AddedPlugin } from '@fairuz/contracts';
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { parseWorkbenchSearch, settingsAt } from '../../lib/workbench-search.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import type { Plugin } from '../../plugins/plugin.ts';
import { layNothingOut, setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { learnerNote } from '../../state/use-learner-note.ts';
import { useUpdateState } from '../../state/update-state.ts';
import { SettingsPage } from './settings-page.tsx';

const stars: Plugin = {
  id: 'stars',
  name: { id: 'Stars' },
  about: { id: 'A sky full of them.' },
  page: { View: () => null, icon: () => null },
};
setUpWindow([stars]);
// The note loads its editor when it is first shown, which can take longer than a test may.
beforeAll(() => import('../rich-field/rich-field-editor.tsx'), 60_000);
beforeEach(() => {
  vi.stubGlobal('scrollTo', () => undefined);
  useUpdateState.setState({ state: { phase: 'off' } });
});

/** The app around Settings, as far as it matters: what is before it, and the page of a plugin. */
async function open(
  address: string,
  plugins: AddedPlugin[] = [],
  more: Partial<FairuzRpcClient> = {},
) {
  window.location.hash = `#${address}`;
  const root = createRootRoute({ component: Outlet, validateSearch: parseWorkbenchSearch });
  const at = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      at('/', () => <p>All projects</p>),
      at('/settings', SettingsPage),
      at('/plugin/$pluginId', () => <p>The sky</p>),
    ]),
    // As in the app, where the page of Settings is a second `#` in the address.
    history: createHashHistory(),
  });
  const t = await show(
    [],
    <RouterProvider router={router as never} />,
    {},
    {
      listProjects: async () => [],
      listPlugins: async () => ({ plugins, isPaused: false, oursWithItems: [] }),
      ...more,
    },
  );
  await settle();
  return {
    ...t,
    title: () => t.host.querySelector('h2')?.textContent,
    chosen: () => t.host.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
    at: () => {
      const { pathname, hash } = router.state.location;
      return hash ? `${pathname}#${hash}` : pathname;
    },
  };
}

it('has a few pages as tabs, and each has an address', async () => {
  const t = await open('/settings');
  expect([t.title(), t.chosen()]).toEqual(['Look and language', 'General']);
  expect(t.host.textContent).toContain('Language');
  await t.press('AI');
  expect([t.title(), t.chosen(), t.at()]).toEqual(['New chats start with', 'AI', '/settings#ai']);
  expect(t.host.textContent).toContain('About you');
  expect(t.host.textContent).not.toContain('Language');
  await t.press('Plugins');
  expect(t.host.textContent).toContain('A sky full of them.');
  await t.press('Shortcuts');
  expect(t.host.textContent).toContain('Reopen closed tab');
  await t.press('Back to \u2068Projects\u2069');
  expect(t.at()).toBe('/');
});

it('goes from the shelf to the page of a plugin, which stays when the window starts again', async () => {
  const t = await open('/settings#plugins');
  await t.press('Stars');
  expect(t.at()).toBe('/settings#plugins/stars');
  expect([t.title(), t.chosen()]).toEqual(['Stars', 'Plugins']);

  const again = await open(t.at());
  expect(again.title()).toBe('Stars');
  await again.press('Open');
  expect(again.at()).toBe('/plugin/stars');
});

it('keeps the keyboard where they are, on the way to a page and back', async () => {
  const t = await open('/settings#plugins');
  const at = () => document.activeElement?.textContent;
  await settle(() => t.button('Stars')!.focus());
  await t.press('Stars');
  expect(at()).toBe('Stars');
  expect(document.activeElement?.tagName).toBe('H2');
  await t.press('All plugins');
  // To the card that they came from, which is in sight again with that.
  expect(at()).toBe('Stars');
  expect(document.activeElement?.tagName).toBe('BUTTON');
  // The tabs keep it: they may go on to the next page.
  await settle(() => t.button('AI')!.focus());
  await t.press('AI');
  expect(at()).toBe('AI');
});

it('has the updates on its first page', async () => {
  useUpdateState.setState({ state: { phase: 'idle' } });
  const { hash } = settingsAt('updates');
  const t = await open(`/settings#${hash}`);
  expect(t.chosen()).toBe('General');
  expect(t.host.querySelector(`#${hash}`)?.textContent).toContain('Updates');
});

it('has the note about them on the page of the AI, at an address of its own', async () => {
  const { hash } = settingsAt('about-you');
  const t = await open(`/settings#${hash}`);
  expect(t.chosen()).toBe('AI');
  expect(t.host.querySelector(`#${hash}`)?.textContent).toContain('Fairuz reads this');
});

describe('the note about them', () => {
  const [short, example] = [
    'Keep answers short unless I ask for more.',
    'Give me a concrete example for every new idea.',
  ];
  /** On a server whose answers wait for `answer`, and which can be broken. */
  async function openNote() {
    layNothingOut();
    learnerNote.store.setState(learnerNote.store.getInitialState());
    const server = { saved: [] as string[], tried: 0, isBroken: false, answer: () => {} };
    const profile = (content: string) => ({
      content,
      updatedAt: '2026-12-25T10:00:00.000Z',
      filePath: 'p',
      version: `v${server.saved.length}`,
    });
    const t = await open('/settings#about-you', [], {
      getProfile: async () => profile(server.saved.at(-1) ?? ''),
      updateProfile: async (content) => {
        server.tried++;
        const { isBroken } = server;
        await new Promise<void>((done) => (server.answer = done));
        if (isBroken) throw new Error('No.');
        server.saved.push(content);
        return profile(content);
      },
    });
    // The list of AIs is on the page as well, and the note waits for its text.
    await vi.waitFor(async () => {
      await settle();
      expect(t.host.querySelector('#about-you ul')).not.toBeNull();
    });
    const tried = (times: number) =>
      vi.waitFor(async () => {
        await settle();
        expect(server.tried).toBe(times);
      }, 5000);
    const answer = async () => {
      await settle(() => server.answer());
      await settle();
    };
    return {
      ...t,
      server,
      tried,
      answer,
      said: () => t.host.querySelector('#about-you')!.textContent!,
    };
  }

  /** The note takes the keyboard with the next one. */
  const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

  it('says nothing of saving while that works', async () => {
    const t = await openNote();
    await t.press(short!);
    await t.tried(1);
    expect(t.said()).not.toMatch(/sav(?:e|ing)/i);
    await t.answer();
    expect(t.server.saved[0]).toContain(short);
    expect(t.said()).not.toMatch(/sav(?:e|ing)/i);
  });

  it('says that it is not saved until it is, also while that is tried again', async () => {
    const t = await openNote();
    t.server.isBroken = true;
    await t.press(example!);
    await t.tried(1);
    await t.answer();
    expect(t.said()).toContain('Your last changes aren’t saved.');
    t.server.isBroken = false;
    await settle(() => t.button('Try again')!.focus());
    await t.press('Try again');
    await t.tried(2);
    expect(t.said()).toContain('Your last changes aren’t saved.');
    expect(t.button('Try again')).toBeDefined();
    await t.answer();
    expect(t.said()).not.toContain('aren’t saved');
    expect(t.button('Try again')).toBeUndefined();
    // Whoever can't see the words go is told.
    expect(t.host.querySelector('#about-you [role="status"]')?.textContent).toBe('Saved');
    // The button is gone, and the keyboard goes on in the note.
    await frame();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Note to Fairuz');
  });

  it('leaves the keyboard where they went meanwhile', async () => {
    const t = await openNote();
    t.server.isBroken = true;
    await t.press(example!);
    await t.tried(1);
    await t.answer();
    t.server.isBroken = false;
    await settle(() => t.button('Try again')!.focus());
    await t.press('Try again');
    await t.tried(2);
    await settle(() => t.button('AI')!.focus());
    await t.answer();
    expect(t.button('Try again')).toBeUndefined();
    await frame();
    expect(document.activeElement?.textContent).toBe('AI');
  });

  it('says it anew each time that it failed, for whoever only hears it', async () => {
    const t = await openNote();
    t.server.isBroken = true;
    await t.press(example!);
    await t.tried(1);
    await t.answer();
    const words = () => t.host.querySelector('#about-you [role="status"]')!.firstElementChild;
    const before = words();
    expect(before?.textContent).toBe('Your last changes aren’t saved.');
    await t.press('Try again');
    await t.tried(2);
    expect(words()).toBe(before);
    await t.answer();
    expect(words()?.textContent).toBe(before?.textContent);
    expect(words()).not.toBe(before);
    // The note is one for the whole window, so the next test gets it saved.
    t.server.isBroken = false;
    await t.press('Try again');
    await t.tried(3);
    await t.answer();
    expect(t.server.saved).toHaveLength(1);
  });

  it('asks which one to keep only while that is open', async () => {
    const t = await openNote();
    const theirs = { content: 'Theirs', updatedAt: null, filePath: 'p', version: 'v9' };
    await settle(() => learnerNote.store.setState({ text: 'Mine', theirs, status: 'conflict' }));
    expect(t.said()).toContain('Which one do you want to keep?');
    await t.press('Keep mine');
    await t.tried(1);
    expect(t.said()).not.toContain('Which one do you want to keep?');
    await t.answer();
    expect(t.server.saved).toEqual(['Mine']);
  });
});
