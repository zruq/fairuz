// @vitest-environment jsdom
import { type MessageStep, type Resource, ResourceSchema } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { TitleOffer } from './title-offer.tsx';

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

const file = (id: string, titleIsOwn = false): Resource => {
  const at = '2026-12-27T10:00:00.000Z';
  return ResourceSchema.parse({
    id,
    projectId: 'p',
    title: `scan_${id}`,
    titleIsOwn,
    sha256: id,
    filePath: `/${id}.pdf`,
    captureProfile: 'text_first',
    pageCount: 2,
    createdAt: at,
    updatedAt: at,
  });
};

async function shown(files: Resource[], isLast = true) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  let resources = files;
  const fileTitles = files.map(({ id }) => ({ resourceId: id, title: `Exam ${id}` }));
  const steps: MessageStep[] = [
    { toolName: 'suggest_file_titles', isError: false, input: { fileTitles } },
  ];
  const show = () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <TitleOffer steps={steps} resources={resources} isLast={isLast} />
        </QueryClientProvider>
      </I18nProvider>,
    );
  const calls: Partial<FairuzRpcClient> = {
    renameResource: (id, title) => {
      resources = resources.map((one) =>
        one.id === id ? { ...one, title, titleIsOwn: true } : one,
      );
      show();
      return Promise.resolve(resources[0]!);
    },
  };
  workbenchStore.setState({
    rpcClient: calls as FairuzRpcClient,
    connection: { status: 'connected' } as never,
  });
  await settle(show);
  return {
    host,
    titles: () => resources.map(({ title }) => title),
    fields: () => [...host.querySelectorAll('textarea')],
    press: (name: string) =>
      settle(() =>
        [...host.querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
      ),
  };
}

it('gives the names that were accepted, as they were changed, and takes them back', async () => {
  const { host, titles, fields, press } = await shown([file('1'), file('2'), file('3')]);
  expect(fields().map(({ value }) => value)).toEqual(['Exam 1', 'Exam 2', 'Exam 3']);
  const write = (field: HTMLTextAreaElement, words: string) =>
    settle(() => {
      const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
      value!.set!.call(field, words);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await write(fields()[0]!, 'My exam');
  await write(fields()[1]!, ' ');
  await press('Use these names');
  expect(titles()).toEqual(['My exam', 'scan_2', 'Exam 3']);
  expect(host.textContent).toBe('Renamed 3 filesUndo');
  await press('Undo');
  expect(titles()).toEqual(['scan_1', 'scan_2', 'scan_3']);
  expect(host.textContent).toBe('');
});

it('asks no more once the learner said no', async () => {
  const { host, titles, press } = await shown([file('1')]);
  await press('No, thanks');
  expect(titles()).toEqual(['scan_1']);
  expect(host.textContent).toBe('');
});

it('is not there for a file that the learner named, nor once they wrote on', async () => {
  const one = await shown([file('1', true), file('2')]);
  expect(one.fields().map(({ value }) => value)).toEqual(['Exam 2']);
  close();
  const { host } = await shown([file('1')], false);
  expect(host.textContent).toBe('');
});
