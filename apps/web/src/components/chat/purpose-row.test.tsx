// @vitest-environment jsdom
import { type MessageStep, type Project, ProjectSchema } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { create } from 'zustand';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { TAB_PATHS, WorkbenchSearchSchema } from '../../lib/workbench-search.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { PurposeRow } from './purpose-row.tsx';

const FIRST = 'He is 12. The test is on 14 January.';
const LAST = 'He is 12. The test is on 20 January.';
const step = (from: string, to: string): MessageStep => ({
  toolName: 'update_purpose',
  isError: false,
  purposeChange: { from, to },
});

let close = () => {};
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

const settle = (change: () => void) =>
  act(async () => {
    change();
    await new Promise((done) => setTimeout(done, 5));
  });

async function shown(purpose: string, steps: MessageStep[]) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  const project = create<{ now: Project | null }>(() => ({ now: null }));
  const window = createRootRoute({
    validateSearch: WorkbenchSearchSchema,
    component: function Reply() {
      const now = project((s) => s.now);
      return now ? <PurposeRow project={now} steps={steps} /> : null;
    },
  });
  const pages = Object.values(TAB_PATHS).map((path) =>
    createRoute({ getParentRoute: () => window, path, component: () => null }),
  );
  const router = createRouter({
    routeTree: window.addChildren(pages),
    history: createMemoryHistory({ initialEntries: ['/?projectId=p'] }),
  });
  root.render(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router as never} />
      </QueryClientProvider>
    </I18nProvider>,
  );
  const show = (now: string) => {
    const at = '2026-12-26T10:00:00.000Z';
    const next = ProjectSchema.parse({
      id: 'p',
      name: 'French',
      purpose: now,
      createdAt: at,
      updatedAt: at,
    });
    project.setState({ now: next });
  };
  const saved: Array<Partial<Project>> = [];
  const calls: Partial<FairuzRpcClient> = {
    updateProject: (_projectId, changes) => {
      saved.push(changes);
      show(changes.purpose!);
      return Promise.resolve({} as Project);
    },
  };
  workbenchStore.setState({
    rpcClient: calls as FairuzRpcClient,
    connection: { status: 'connected' } as never,
  });
  await settle(() => show(purpose));
  const undo = () =>
    settle(() =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!.click(),
    );
  return { host, saved, undo, address: () => router.state.location };
}

it('shows what went and came, and takes it back and forth', async () => {
  const { host, saved, undo } = await shown(LAST, [step(FIRST, LAST)]);
  expect(host.querySelector('del')?.textContent).toBe('14');
  expect(host.querySelector('ins')?.textContent).toBe('20');
  expect(host.textContent).not.toContain('He is 12');
  await undo();
  expect(host.textContent).toBe('What this project is for is as it was. Undo');
  await undo();
  expect(host.textContent).toContain('Updated what this project is for');
  expect(saved).toEqual([{ purpose: FIRST }, { purpose: LAST }]);
});

it('says nothing once it was changed again', async () => {
  const { host } = await shown('Something else.', [step(FIRST, LAST)]);
  expect(host.textContent).toBe('');
});

it('leads to the page with all of it', async () => {
  const { host, address } = await shown(LAST, [step(FIRST, LAST)]);
  await settle(() => host.querySelector('button')!.click());
  expect(address()).toMatchObject({ pathname: TAB_PATHS.page, search: { section: 'about' } });
});

it('shows signs as they were typed, and hides nothing of what a link leads to', async () => {
  const { host } = await shown('Use x\\_2 and [this](https://a.example/b).', [
    step('Use x\\_1.', 'Use x\\_2 and [this](https://a.example/b).'),
  ]);
  expect(host.textContent).toContain('x_2');
  expect(host.textContent).toContain('https://a.example/b');
  expect(host.textContent).not.toContain('\\');
});
