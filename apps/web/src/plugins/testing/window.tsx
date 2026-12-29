import {
  type FinishPluginToolInput,
  type PluginItem,
  type PluginItemDetail,
  type PluginToolCall,
  type ProviderDescriptor,
  type SavePluginToolInput,
  serverMessage,
  type UpdatePluginItemInput,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { DEFAULT_APP_SETTINGS } from '../../state/provider-selection.ts';
import { createAppQueryClient } from '../../state/query-client.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { setTheApp } from '../api/the-app.ts';
import type { Plugin } from '../plugin.ts';
import { allPlugins, replacePlugins } from '../plugins.ts';
import { handleToolEvent } from '../tools/tool-calls.ts';
import { DECK, notable } from './deck.tsx';
import { ServerItems } from './server-items.ts';

/** For tests of what plugins do in the window: it, on a server that keeps what is saved. */

export const deckItem = (more: Partial<PluginItem> = {}): PluginItem => ({
  id: 'pi_deck00000001',
  ...DECK,
  projectId: 'p',
  title: 'Verbs',
  inNote: false,
  notePageId: null,
  signs: [],
  imageDrawingId: null,
  imageStale: false,
  dataVersion: 1,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  learnerUpdatedAt: null,
  tutorChange: null,
  madeInThreadId: null,
  ...more,
});

const TUTOR: ProviderDescriptor = {
  id: 'claude_code',
  displayName: 'Claude',
  capabilities: {
    streaming: true,
    imageInput: true,
    resume: true,
    mcp: true,
    modelSelection: true,
    permissionModes: ['default'],
  },
  health: {
    providerId: 'claude_code',
    available: true,
    authStatus: 'ready',
    version: null,
    warnings: [],
  },
  setup: null,
};

/** Takes away each window that the test opened. */
const closers: (() => void)[] = [];

/** The real one, also in a test with a clock of its own. */
const later = globalThis.setTimeout;

/** Every test in the file starts with a window of its own, on these plugins. */
export function setUpWindow(plugins: readonly Plugin[] = [notable]): void {
  // The first one in a file is slow on a busy computer. Cut off in the middle, it would take all that
  // come after it along.
  vi.setConfig({ testTimeout: 30_000 });
  let putBack = () => {};
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    // Nobody clicked or pressed a key, as far as the browser knows.
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      value: { isActive: false },
    });
    putBack = replacePlugins(plugins);
  });
  afterEach(async () => {
    for (const close of closers.splice(0)) close();
    // Tiptap takes an editor down a moment after React, and needs the window for that. After the
    // last test of a file it could be gone.
    await new Promise((done) => later(done, 5));
    putBack();
    vi.unstubAllGlobals();
  });
}

/** jsdom has no layout, which the editor of notes and messages asks about. */
export function layNothingOut(): void {
  const none = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) as DOMRect;
  Range.prototype.getClientRects = () => [] as never;
  Range.prototype.getBoundingClientRect = none;
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.checkVisibility = () => true;
  document.elementFromPoint = () => null;
  vi.stubGlobal(
    'Highlight',
    class extends Set<Range> {
      priority = 0;
      constructor(...ranges: Range[]) {
        super(ranges);
      }
    },
  );
  vi.stubGlobal('CSS', { escape: (name: string) => name, highlights: new Map() });
}

/**
 * For what they changed and nothing has saved yet: from here on, the pause before it is saved never
 * ends by itself, however slow the computer is. Closing it or `saveAllEditors` saves as ever.
 */
export function holdSaving(): void {
  const start = globalThis.setTimeout;
  const later = (go: () => void, ms = 0) => start(ms < 800 ? go : () => {}, ms);
  vi.stubGlobal('setTimeout', later);
}

/** What is tinted under this name now, from the first to the last in the text. */
export const tintsOf = (name: string): Range[] =>
  [...((CSS.highlights.get(name) ?? []) as Iterable<Range>)].sort((a, b) =>
    a.compareBoundaryPoints(Range.START_TO_START, b),
  );

/**
 * What follows from a change can take a few turns, one after the other. A turn takes as long as the
 * computer needs for it, so this counts them, and not how long they take.
 */
export const settle = (change: () => void = () => undefined) =>
  act(async () => {
    change();
    for (let turn = 0; turn < 5; turn++) await new Promise((done) => setTimeout(done, 1));
  });

/** A window on a server that keeps what is saved. */
export async function show(
  items: PluginItem[],
  page: ReactNode,
  saved: Record<string, string> = {},
  more: Partial<FairuzRpcClient> = {},
) {
  const data = new ServerItems();
  for (const item of items) data.add(item);
  for (const [id, json] of Object.entries(saved)) data.set(id, json);
  const list = new Map(items.map((item) => [item.id, item]));
  const updates: UpdatePluginItemInput[] = [];
  const switches: Record<string, boolean> = {};
  const toolSaves: SavePluginToolInput[] = [];
  const answers = new Map<string, FinishPluginToolInput['answer']>();
  const stopped = new Set<string>();
  const pluginOfCall = new Map<string, string | undefined>();
  const projectOfCall = new Map<string, string>();
  let replies = 1;
  let changes = 0;
  const change = (id: string, more: Partial<PluginItem>) => {
    const second = String(++changes).padStart(2, '0');
    const item = { ...list.get(id)!, ...more, updatedAt: `2026-12-21T00:00:${second}.000Z` };
    list.set(id, item);
    return item;
  };
  /** Where the tutor's change is by now. */
  const changeData = (id: string, more: Partial<PluginItem> = {}) => {
    const { tutorChange, dataVersion, signs } = data.store.get(id)!;
    return change(id, { imageStale: true, tutorChange, dataVersion, signs, ...more });
  };
  const ownData = (pluginId: string): PluginItemDetail | null => {
    const item = data.store.ownData(pluginId);
    return item && { item, data: data.store.saved(item.id).data };
  };
  const detailOf = (id: string): PluginItemDetail => ({
    item: changeData(id),
    data: data.get(id) ?? null,
  });
  const calls: Partial<FairuzRpcClient> = {
    setTutorChange: async (input) => {
      const done = data.store.setTutorChange(input);
      if ('later' in done) return done;
      const { item } = done;
      const detail = item.projectId === null ? ownData(item.pluginId)! : detailOf(item.id);
      return { later: null, detail };
    },
    discardPluginItem: async ({ itemId, content }) => {
      data.store.discard(itemId, content);
      return detailOf(itemId);
    },
    listWorkPlaces: async () => [],
    renewParts: async ({ itemId, parts, basedOnUpdatedAt }) =>
      data.store.renewParts(itemId, parts, basedOnUpdatedAt),
    listPluginItems: async () => [...list.values()],
    getPluginItem: async (id): Promise<PluginItemDetail> => {
      const item = list.get(id);
      if (!item) throw new RpcError(serverMessage('plugin_item_not_found', {}, 'It is gone.'));
      return { item, data: data.get(id) ?? null };
    },
    updateSettings: async ({ plugins }) => {
      Object.assign(switches, plugins);
      // Slow enough to press two switches meanwhile.
      await new Promise((done) => setTimeout(done, 2));
      return { ...DEFAULT_APP_SETTINGS, plugins: { ...switches } };
    },
    updatePluginItem: async (input) => {
      updates.push(input);
      const { itemId, title, data: next, dataVersion, markdown, notes, parts, isEmpty } = input;
      const { imageDrawingId } = input;
      const picture = imageDrawingId === undefined ? {} : { imageDrawingId, imageStale: false };
      if (!next) return change(itemId, { ...(title ? { title } : {}), ...picture });
      data.store.update(itemId, { data: next, dataVersion, markdown, notes, parts, isEmpty });
      return changeData(itemId, picture);
    },
    createPluginItem: async ({ content, title, projectId, kind, pluginId }) => {
      const id = `pi_made0000000${list.size}`;
      const made = deckItem({ id, pluginId, projectId, kind, title });
      list.set(id, made);
      data.add(made, content);
      return changeData(id);
    },
    getOwnData: async (pluginId) => ownData(pluginId),
    saveOwnData: async ({ pluginId, content }) => data.store.saveOwnData(pluginId, content),
    listItemsOfPlugin: async ({ pluginId, withData }) =>
      [...list.values()]
        .filter((item) => item.pluginId === pluginId && !item.inNote)
        .map((item) => ({ item, data: withData ? (data.get(item.id) ?? null) : null })),
    savePluginTool: async (input) => {
      if (stopped.has(input.callId))
        throw new RpcError(serverMessage('plugin_item_not_found', {}, 'Too late.'));
      const { target, content } = input;
      const pluginId = pluginOfCall.get(input.callId)!;
      if (target.to === 'own_data') {
        const reply = { turnId: `turn_${replies}` };
        const own = data.store.ownData(pluginId);
        const done = own
          ? data.store.changeByTutor(own.id, { content, reply, before: target.before })
          : { item: data.store.createOwnData(pluginId, content, reply) };
        if ('later' in done) return done;
        toolSaves.push(input);
        return { later: null, item: done.item };
      }
      const id = target.to === 'item' ? target.itemId : `pi_made0000000${list.size}`;
      if (target.to !== 'item') {
        const note =
          target.to === 'note' && 'notePageId' in target.note ? target.note.notePageId : null;
        const { kind, title } = target;
        const made = deckItem({
          id,
          pluginId,
          projectId: projectOfCall.get(input.callId)!,
          kind,
          title,
          inNote: note !== null,
          notePageId: note,
        });
        list.set(id, made);
        data.add(made, content);
      } else {
        const { learner, before } = target;
        const reply = { turnId: `turn_${replies}` };
        const done = data.store.changeByTutor(id, { learner, content, reply, before });
        if ('later' in done) return done;
      }
      toolSaves.push(input);
      return { later: null, item: changeData(id) };
    },
    finishPluginTool: async ({ callId, answer }) => {
      answers.set(callId, answer);
    },
    ...more,
  };
  const held = new Map<string | symbol, Promise<void>>();
  let trouble: ((when: 'call' | 'answer', name: string) => Promise<void>) | null = null;
  type Call = (...input: unknown[]) => Promise<unknown>;
  const client = new Proxy(calls as FairuzRpcClient, {
    get: (own, name) => {
      const call = Reflect.get(own, name) as Call | undefined;
      if (!call) return () => new Promise(() => {});
      if (!held.has(name) && !trouble) return call;
      return async (...input: unknown[]) => {
        await trouble?.('call', String(name));
        const answer = await call(...input);
        await held.get(name);
        await trouble?.('answer', String(name));
        return answer;
      };
    },
  });
  // The app's own, so that what fails is said where it is said there.
  const cache = createAppQueryClient();
  cache.setDefaultOptions({ queries: { staleTime: Infinity, retry: false } });
  cache.setQueryData(queryKeys.pluginItems('p'), [...list.values()]);
  // A test that answers for the settings itself is about not having them yet.
  if (!more.getSettings) cache.setQueryData(queryKeys.settings, DEFAULT_APP_SETTINGS);
  // The same goes for the providers.
  if (!more.listProviders) {
    cache.setQueryData(queryKeys.providers, {
      providers: [TUTOR],
    });
  }
  workbenchStore.setState({
    rpcClient: client,
    connection: {
      status: 'connected',
      health: { serverVersion: '0.1.0', sqliteVersion: '3.54.1' },
    } as never,
    globalError: null,
  });
  /** Where plugins sent the learner. */
  const went: unknown[] = [];
  const navigate = async (to: unknown) => void went.push(to);
  const router = { navigate, state: { location: { search: { projectId: 'p' } } } };
  setTheApp({ queryClient: cache, router: router as never });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const render = (shown: ReactNode) =>
    settle(() =>
      root.render(
        <QueryClientProvider client={cache}>
          <I18nProvider i18n={i18n}>{shown}</I18nProvider>
        </QueryClientProvider>,
      ),
    );
  closers.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await render(page);
  await settle();
  /** In a question when there is one: nothing under it can be pressed then. */
  const button = (name: string) => {
    const shown = document.querySelector('[role="dialog"]') ?? host;
    return [...shown.querySelectorAll<HTMLButtonElement>('button, [role="switch"]')].find(
      (b) => b.textContent === name || b.getAttribute('aria-label') === name,
    );
  };
  let timesUsed = 0;
  /** The tutor uses a tool. */
  const useTool = (
    toolName: string,
    input: unknown,
    { work = null, projectId = 'p' }: Partial<Pick<PluginToolCall, 'work' | 'projectId'>> = {},
  ) => {
    const callId = `ptc_${++timesUsed}`;
    const replyId = `reply_${replies}`;
    const call = { callId, projectId, toolName, replyId, input, work };
    projectOfCall.set(callId, projectId);
    pluginOfCall.set(callId, allPlugins().find(({ tools }) => tools?.[toolName])?.id);
    handleToolEvent({ kind: 'pluginTool.called', call }, cache);
    return callId;
  };
  return {
    host,
    cache,
    went,
    render,
    /** What the tools do from now on is of another reply. */
    startNextReply: () => {
      replies++;
    },
    updates,
    switches,
    data,
    toolSaves,
    answers,
    /** An item changed somewhere else. */
    changeElsewhere: (item: PluginItem) =>
      settle(() => {
        cache.setQueryData<PluginItem[]>(queryKeys.pluginItems('p'), (all = []) =>
          all.map((one) => (one.id === item.id ? item : one)),
        );
      }),
    cached: () => cache.getQueryData<PluginItem[]>(queryKeys.pluginItems('p')) ?? [],
    /** The server does this at once, and its answer comes when the function this returns is called. */
    holdAnswer: (name: keyof FairuzRpcClient) => {
      const { promise, resolve } = Promise.withResolvers<void>();
      held.set(name, promise);
      return () => {
        held.delete(name);
        return settle(resolve);
      };
    },
    /** Runs before each call gets to the server, and before its answer comes. Null for none. */
    makeTrouble: (how: typeof trouble) => {
      trouble = how;
    },
    useTool,
    /** The same, and waits for what it says. */
    toolAnswer: async (...what: Parameters<typeof useTool>) => {
      let callId = '';
      await settle(() => {
        callId = useTool(...what);
      });
      for (let i = 0; i < 20 && !answers.has(callId); i++) await settle();
      // It is saved by then, and on screen a moment later.
      await settle();
      return answers.get(callId);
    },
    stopTool: (callId: string) => {
      stopped.add(callId);
      handleToolEvent({ kind: 'pluginTool.stopped', callId }, cache);
    },
    button,
    /** Once it is there: on a busy computer that can take a moment. */
    press: async (name: string) => {
      for (let i = 0; i < 40 && !button(name); i++) await settle();
      await settle(() => button(name)!.click());
      await settle();
    },
  };
}
