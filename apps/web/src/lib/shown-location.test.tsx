// @vitest-environment jsdom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vite-plus/test';
import { useShownLocation, useShownPath } from './shown-location.ts';

it('stays with the page that is drawn until the next one is there', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const seen: string[] = [];
  let arrive = () => {};
  const root = createRootRoute({
    component: function Frame() {
      seen.push(`${useShownPath()} ${useShownLocation().hash}`);
      return <Outlet />;
    },
  });
  const from = createRoute({ getParentRoute: () => root, path: '/from', component: () => 'From' });
  const to = createRoute({
    getParentRoute: () => root,
    path: '/to',
    loader: () => new Promise<void>((done) => (arrive = done)),
    component: () => 'To',
  });
  const router = createRouter({
    routeTree: root.addChildren([from, to]),
    history: createMemoryHistory({ initialEntries: ['/from#a'] }),
  });
  const host = document.createElement('div');
  await act(async () => createRoot(host).render(<RouterProvider router={router as never} />));
  expect(host.textContent).toBe('From');

  let going: Promise<void> | undefined;
  await act(async () => {
    going = router.navigate({ to: '/to' as never, hash: 'b' });
    await Promise.resolve();
  });
  expect(router.state.location.pathname).toBe('/to');
  expect(host.textContent).toBe('From');
  expect(new Set(seen)).toEqual(new Set(['/from a']));

  await act(async () => {
    arrive();
    await going;
  });
  expect(host.textContent).toBe('To');
  expect(seen.at(-1)).toBe('/to b');
});
