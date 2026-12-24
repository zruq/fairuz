import { createMemoryHistory } from '@tanstack/react-router';
import { describe, expect, it } from 'vite-plus/test';
import { createAppRouter } from '../router.tsx';
import {
  chatRefFromSearch,
  sideChatSearch,
  tabLocation,
  tabRefFromLocation,
} from './tab-location.ts';
import {
  isTabPath,
  parseWorkbenchSearch,
  pluginInSettings,
  readSettingsPlace,
  settingsAt,
  TAB_PATHS,
} from './workbench-search.ts';

describe('@fairuz/web router search params and routes', () => {
  it('applies defaults when search params are omitted', () => {
    expect(parseWorkbenchSearch({})).toEqual({
      projectId: undefined,
      resourceId: undefined,
      page: 1,
      threadId: undefined,
      draftThread: false,
      artifactId: undefined,
    });
  });

  it('parses valid workspace identifiers and page numbers', () => {
    expect(
      parseWorkbenchSearch({
        projectId: ' proj_1 ',
        resourceId: 'res_2',
        page: 7,
        threadId: 'thr_4',
        draftThread: true,
        artifactId: 'art_9',
      }),
    ).toEqual({
      projectId: 'proj_1',
      resourceId: 'res_2',
      page: 7,
      threadId: 'thr_4',
      draftThread: true,
      artifactId: 'art_9',
    });
  });

  it('falls back safely on invalid page values and blank identifiers', () => {
    expect(
      parseWorkbenchSearch({
        projectId: '',
        resourceId: '   ',
        page: 0,
        threadId: 123,
        draftThread: 'not-a-bool',
        artifactId: '  ',
      }),
    ).toEqual({
      projectId: undefined,
      resourceId: undefined,
      page: 1,
      threadId: undefined,
      draftThread: false,
      artifactId: undefined,
    });

    expect(parseWorkbenchSearch({ page: -4 }).page).toBe(1);
    expect(parseWorkbenchSearch({ page: 2.5 }).page).toBe(1);
    expect(parseWorkbenchSearch({ page: 'abc' }).page).toBe(1);
  });

  it('reads the focused tab from the URL and builds the URL back from a tab', () => {
    const search = parseWorkbenchSearch({
      projectId: 'p',
      resourceId: 'res_1',
      artifactId: 'art_1',
      itemId: 'pi_1',
      threadId: 'thr_1',
      chatTab: 'thr_2',
    });
    expect(tabRefFromLocation(TAB_PATHS.pdf, search)).toEqual({ kind: 'pdf', id: 'res_1' });
    expect(tabRefFromLocation(TAB_PATHS.artifact, search)).toEqual({
      kind: 'artifact',
      id: 'art_1',
    });
    expect(tabRefFromLocation(TAB_PATHS.plugin_item, search)).toEqual({
      kind: 'plugin_item',
      id: 'pi_1',
    });
    // The chat tab is `chatTab`; `threadId` is the chat beside the reader.
    expect(tabRefFromLocation(TAB_PATHS.chat, search)).toEqual({ kind: 'chat', id: 'thr_2' });
    expect(chatRefFromSearch(search)).toEqual({ kind: 'chat', id: 'thr_1' });
    expect(tabRefFromLocation('/settings', search)).toBeNull();
    expect(tabRefFromLocation(TAB_PATHS.pdf, parseWorkbenchSearch({ projectId: 'p' }))).toBeNull();
    expect(isTabPath('/chat')).toBe(true);
    expect(isTabPath('/settings')).toBe(false);

    expect(chatRefFromSearch({ threadId: undefined, draftThread: true })).toEqual({
      kind: 'chat',
      id: 'draft',
    });
    expect(chatRefFromSearch({ threadId: undefined, draftThread: false })).toBeNull();

    const pdf = tabLocation({ kind: 'pdf', id: 'res_2', page: 7 });
    expect(pdf.to).toBe('/');
    expect(pdf.search({ projectId: 'p', artifactId: 'art_1' })).toEqual({
      projectId: 'p',
      artifactId: 'art_1',
      resourceId: 'res_2',
      page: 7,
    });
    // A chat tab brought forward is the chat at hand from then on.
    expect(tabLocation({ kind: 'chat', id: 'thr_2' }).search({ threadId: 'thr_1' })).toEqual({
      threadId: 'thr_2',
      draftThread: false,
      chatTab: 'thr_2',
    });
    expect(sideChatSearch({ kind: 'chat', id: 'draft' })).toEqual({
      threadId: undefined,
      draftThread: true,
    });
  });

  it('validates search params, strips default page=1, preserves Back/Forward history, and loads lazy /artifact', async () => {
    const history = createMemoryHistory({
      initialEntries: ['/?projectId=proj_1&resourceId=res_1&page=-5&threadId='],
    });
    const router = createAppRouter({ history });

    // Route matching runs rootRoute.validateSearch: page=-5 -> 1 and blank threadId -> undefined
    const initialMatches = router.matchRoutes(router.state.location);
    const rootMatch = initialMatches.find((m) => m.routeId === '__root__');
    expect(rootMatch?.search).toEqual({
      projectId: 'proj_1',
      resourceId: 'res_1',
      page: 1,
      threadId: undefined,
      draftThread: false,
      artifactId: undefined,
    });

    // Jumping to [p. 3] preserves project/resource and emits page=3
    const citationJump = router.buildLocation({
      to: '/',
      search: (prev) => ({ ...prev, page: 3 }),
    });
    expect(citationJump.href).toBe('/?projectId=proj_1&resourceId=res_1&page=3');

    // Switching to /artifact preserves workspace search params and strips default page=1
    const artifactLoc = router.buildLocation({
      to: '/artifact',
      search: (prev) => prev,
    });
    expect(artifactLoc.href).toBe('/artifact?projectId=proj_1&resourceId=res_1');

    // Switching projects clears resourceId/threadId and strips default page=1
    const switchProjectLoc = router.buildLocation({
      to: '.',
      search: () => ({
        projectId: 'proj_2',
        resourceId: undefined,
        threadId: undefined,
        page: 1,
      }),
    });
    expect(switchProjectLoc.href).toBe('/?projectId=proj_2');

    // Verify history push + Back/Forward restores prior page/thread location
    history.push(citationJump.href);
    expect(history.location.href).toBe('/?projectId=proj_1&resourceId=res_1&page=3');
    history.back();
    expect(history.location.href).toBe('/?projectId=proj_1&resourceId=res_1&page=-5&threadId=');
    history.forward();
    expect(history.location.href).toBe('/?projectId=proj_1&resourceId=res_1&page=3');

    // Verify file-based /artifact route matches and resolves search params
    const artifactRouter = createAppRouter({
      history: createMemoryHistory({
        initialEntries: ['/artifact?projectId=proj_1&page=2'],
      }),
    });
    const artifactMatches = artifactRouter.matchRoutes(artifactRouter.state.location);
    const artifactMatch = artifactMatches.find((m) => m.routeId === '/artifact');
    expect(artifactMatch).toBeDefined();
    expect(artifactMatch?.search).toEqual({
      projectId: 'proj_1',
      resourceId: undefined,
      page: 2,
      threadId: undefined,
      draftThread: false,
      artifactId: undefined,
    });

    const artifactRoute = artifactRouter.routesById['/artifact'];
    await artifactRouter.loadRouteChunk(artifactRoute);
    expect(artifactRoute.options.component).toBeDefined();

    // Verify file-based /settings route matches cleanly
    const settingsRouter = createAppRouter({
      history: createMemoryHistory({
        initialEntries: ['/settings?projectId=proj_1'],
      }),
    });
    const settingsMatches = settingsRouter.matchRoutes(settingsRouter.state.location);
    expect(settingsMatches.find((m) => m.routeId === '/settings')).toBeDefined();

    // Verify draftThread=true persists in URL and strips cleanly when false
    const draftLoc = router.buildLocation({
      to: '/',
      search: (prev) => ({ ...prev, threadId: undefined, draftThread: true }),
    });
    expect(draftLoc.href).toBe('/?projectId=proj_1&resourceId=res_1&draftThread=true');
    const resolvedDraftLoc = router.buildLocation({
      to: '/',
      search: (prev) => ({ ...prev, threadId: 'thr_9', draftThread: false }),
    });
    expect(resolvedDraftLoc.href).toBe('/?projectId=proj_1&resourceId=res_1&threadId=thr_9');
  });
});

describe('the address of a page of Settings', () => {
  it('names the page, or the plugin whose page is open', () => {
    expect(readSettingsPlace('')).toEqual({ page: 'general', plugin: null });
    expect(readSettingsPlace('ai')).toEqual({ page: 'ai', plugin: null });
    expect(readSettingsPlace('plugins')).toEqual({ page: 'plugins', plugin: null });
    // One from outside can have the name of one of ours.
    for (const plugin of [
      { id: 'whiteboards', isAdded: false },
      { id: 'whiteboards', isAdded: true },
    ]) {
      const { hash } = settingsAt(pluginInSettings(plugin));
      expect(readSettingsPlace(hash!)).toEqual({ page: 'plugins', plugin });
    }
  });

  it('opens on the first page where it says nothing it knows', () => {
    // Updates are on that page.
    for (const hash of ['updates', 'gone', 'plugins2'])
      expect(readSettingsPlace(hash).page).toBe('general');
    for (const hash of ['plugins/', 'plugins/added/'])
      expect(readSettingsPlace(hash)).toEqual({ page: 'plugins', plugin: null });
  });
});
