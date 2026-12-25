// @vitest-environment jsdom
import {
  type AboutChange,
  aboutFile,
  type MessageStep,
  type Resource,
  ResourceSchema,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { AboutFileRows } from './about-file-rows.tsx';

const BEFORE = 'It has exercises. The numbers are 20 too high.';
const AFTER = 'It has exercises. The numbers are 21 too high.';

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

const file = (id: string, about: Partial<Resource>): Resource => {
  const at = '2026-12-27T10:00:00.000Z';
  return ResourceSchema.parse({
    id,
    projectId: 'p',
    title: `File ${id}`,
    sha256: id,
    filePath: `/${id}.pdf`,
    captureProfile: 'text_first',
    pageCount: 2,
    createdAt: at,
    updatedAt: at,
    ...about,
  });
};

async function shown(files: Resource[], aboutChanges: AboutChange[]) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  const steps: MessageStep[] = [{ toolName: 'note_about_files', isError: false, aboutChanges }];
  let resources = files;
  const show = () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <AboutFileRows steps={steps} resources={resources} />
        </QueryClientProvider>
      </I18nProvider>,
    );
  const change = (id: string, about: Partial<Resource>) => {
    resources = resources.map((one) => (one.id === id ? { ...one, ...about } : one));
    show();
  };
  const saved: string[] = [];
  const calls: Partial<FairuzRpcClient> = {
    setAboutFile: (id, about) => {
      saved.push(about);
      change(id, { aboutOwn: about, aboutNoted: '' });
      return Promise.resolve(resources[0]!);
    },
  };
  workbenchStore.setState({
    rpcClient: calls as FairuzRpcClient,
    connection: { status: 'connected' } as never,
  });
  await settle(show);
  const press = (name: string) =>
    settle(() =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
    );
  return {
    host,
    saved,
    press,
    now: () => aboutFile(resources[0]!),
    change: (id: string, about: Partial<Resource>) => settle(() => change(id, about)),
  };
}

it('shows what went and came, and takes it back and forth beside the words of the learner', async () => {
  const { host, saved, press } = await shown(
    [file('a', { aboutOwn: 'Mine.', aboutNoted: AFTER })],
    [{ resourceId: 'a', from: BEFORE, to: AFTER }],
  );
  expect(host.querySelector('del')?.textContent).toBe('20');
  expect(host.querySelector('ins')?.textContent).toBe('21');
  expect(host.textContent).not.toContain('It has exercises');
  await press('Undo');
  expect(host.textContent).toBe('What Fairuz knows about “\u2068File a\u2069” is as it was. Undo');
  await press('Undo');
  expect(host.textContent).toContain('Updated what Fairuz knows about');
  expect(saved).toEqual([`Mine.\n${BEFORE}`, `Mine.\n${AFTER}`]);
});

it('says nothing once it was changed again, or the file is gone', async () => {
  const { host, change } = await shown(
    [file('a', { aboutNoted: AFTER })],
    [
      { resourceId: 'a', from: '', to: AFTER },
      { resourceId: 'gone', from: '', to: AFTER },
    ],
  );
  expect(host.textContent).toContain(AFTER);
  expect(host.textContent).not.toContain('gone');
  await change('a', { aboutOwn: 'Something else.', aboutNoted: '' });
  expect(host.textContent).toBe('');
});

it('folds what a setup notes about every file', async () => {
  const ids = ['a', 'b', 'c'];
  const { host, press, change } = await shown(
    ids.map((id) => file(id, { aboutNoted: AFTER })),
    ids.map((resourceId) => ({ resourceId, from: '', to: AFTER })),
  );
  const list = host.querySelector<HTMLElement>('div')!;
  expect(list.hidden).toBe(true);
  await press('Updated what Fairuz knows about 3 files');
  expect(list.hidden).toBe(false);
  expect(list.querySelectorAll('ins')).toHaveLength(3);
  for (const id of ids) await change(id, { aboutNoted: 'Something else.' });
  expect(host.textContent).toBe('');
});

it('makes it theirs when they change it in the dialog, and not when they only look', async () => {
  const { saved, press, now } = await shown(
    [file('a', { aboutNoted: AFTER })],
    [{ resourceId: 'a', from: '', to: AFTER }],
  );
  const open = () => press('Updated what Fairuz knows about “\u2068File a\u2069”');
  const save = () => settle(() => document.querySelector('form')!.requestSubmit());
  await open();
  await save();
  expect(document.querySelector('form')).toBeNull();
  expect(saved).toEqual([]);
  await open();
  await settle(() => {
    const field = document.querySelector('textarea')!;
    const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    value!.set!.call(field, 'The second edition. ');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await save();
  expect(now()).toBe('The second edition.');
});
