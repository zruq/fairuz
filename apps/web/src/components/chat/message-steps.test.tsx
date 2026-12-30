// @vitest-environment jsdom
import { type MessageStep, type ThreadMessage } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { MessageSteps, ReplySteps } from './message-steps.tsx';
import { askedQuizIn, itemsIn } from './use-quizzes-taken.ts';

const calculation = (claim: string): MessageStep => ({
  toolName: 'run_python_sandbox',
  isError: false,
  output: { claim, code: 'print(3)', stdout: '3', stderr: '', passed: true, durationMs: 1 },
});

let close = () => {};
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => {
  close();
  workbenchStore.setState({ connection: { status: 'idle' } as never });
  vi.unstubAllGlobals();
});

/** A reply with two calculations. Its chat's quiz was handed in at `handedIn`, or not yet. */
function shown(
  quizIds: string[] | null,
  handedIn: string | null = null,
  isOwn = true,
  steps: MessageStep[] = [calculation('The answer is 3'), calculation('It is not 4')],
  askedQuizIds?: string[] | null,
) {
  const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  cache.setQueryData(queryKeys.quizRun('p', 'quiz'), {
    run: { submittedAt: handedIn, itemIds: null, status: handedIn ? 'submitted' : 'in_progress' },
    history: [],
  });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  act(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={cache}>
          <ReplySteps
            projectId="p"
            ownQuizIds={isOwn ? quizIds : []}
            quizIds={quizIds}
            askedQuizIds={askedQuizIds}
            savedAt="2026-12-24T10:00"
            steps={steps}
            plotNotes={{ targets: [], onCopy: () => {} }}
          />
        </QueryClientProvider>
      </I18nProvider>,
    ),
  );
  return host;
}

it('opens a calculation to show what was worked out', () => {
  const host = shown([]);
  const [first, second] = host.querySelectorAll('button');
  expect([first?.textContent, second?.disabled]).toEqual(['Ran a calculation', false]);
  expect(host.textContent).not.toContain('The answer is 3');
  act(() => first!.click());
  expect(host.textContent).toContain('The answer is 3print(3)3');
});

/** With a plot for the learner, of a reply that its chat's quiz can be about. */
function plotted(quizIds: string[], handedIn: string | null = null) {
  const bootstrap = { httpUrl: 'http://127.0.0.1:1', sessionToken: 'token' };
  workbenchStore.setState({ connection: { status: 'connected', bootstrap } as never });
  const { output, ...step } = calculation('Its slope is 3');
  const pictures = [{ drawingId: 'drw_1', width: 9, height: 3 }];
  const plot = { ...step, output: { ...(output as object), pictures, showsPictures: true } };
  return shown(quizIds, handedIn, true, [plot]);
}

it('shows a plot larger, and nothing of it while a quiz waits', () => {
  const host = plotted([]);
  act(() => host.querySelector<HTMLElement>('button:has(img)')!.click());
  const dialog = document.querySelector('[role=dialog]')!;
  expect(dialog.querySelector('img')!.src).toContain('/drawings/drw_1');
  expect(dialog.textContent).toContain('Its slope is 3');
  close();

  const hidden = plotted(['quiz']);
  expect(hidden.querySelector('img')).toBeNull();
  expect(hidden.querySelectorAll('button')).toHaveLength(1);
  expect(hidden.innerHTML).not.toMatch(/slope|drw_1|larger|note/);
});

it('keeps calculations closed until the quiz of the reply was taken: they hold its answers', () => {
  const isOpen = (...of: Parameters<typeof shown>) => {
    const buttons = [...shown(...of).querySelectorAll('button')];
    close();
    return buttons.map((button) => !button.disabled);
  };
  expect(isOpen(['quiz'])).toEqual([false]);
  // Not known yet which of its items are quizzes.
  expect(isOpen(null)).toEqual([false]);
  expect(isOpen(['quiz'], '2026-12-24T09:00')).toEqual([false]);
  expect(isOpen(['quiz'], '2026-12-24T11:00')).toEqual([true, true]);
  // A reply about a question of a quiz that another chat made.
  expect(isOpen(['quiz'], null, false)).toEqual([false]);
  expect(isOpen(['quiz'], '2026-12-24T09:00', false)).toEqual([true, true]);
});

it('says where the tutor looked for a quiz only once it was taken', () => {
  const steps: MessageStep[] = [
    { toolName: 'read_pdf_page', isError: false, input: { resourceId: 'r', pageNum: 12 } },
    { toolName: 'crop_region', isError: false, input: { resourceId: 'r', pageNum: 13 } },
    { toolName: 'read_pdf_page', isError: true, input: { resourceId: 'r', pageNum: 14 } },
    { toolName: 'search_pages', isError: false, input: { query: 'chain rule' } },
    { toolName: 'find_items', isError: false, input: { kind: 'note', query: 'chain rule' } },
    {
      toolName: 'web_search',
      isError: false,
      input: { query: 'chain rule' },
      webPages: [{ url: 'https://example.org/chain-rule', title: 'Chain rule' }],
    },
  ];
  const words = (...args: Parameters<typeof shown>) => {
    const { textContent } = shown(...args);
    close();
    return textContent;
  };
  for (const quizIds of [['quiz'], null]) {
    const waiting = words(quizIds, null, true, steps);
    expect(waiting).toContain('Looked into your files');
    expect(waiting).toContain('Looked through your notes');
    expect(waiting).not.toMatch(/\d|chain|example/i);
  }
  const all = [/page 12/, /page 13/, /page 14/, /sources for “chain rule”/];
  for (const said of all) expect(words(['quiz'], '2026-12-24T11:00', true, steps)).toMatch(said);
  // It only speaks of the quiz: what it read then was for something else.
  for (const said of all) expect(words(['quiz'], null, false, steps)).toMatch(said);
  // But when it was asked about a question that is still open, it was for that.
  expect(words(['quiz'], null, false, steps, ['quiz'])).not.toMatch(/page 1|chain/);
  expect(words(['quiz'], null, false, steps, null)).not.toMatch(/page 1|chain/);
  // The quiz was handed in before they asked.
  for (const said of all) {
    expect(words(['quiz'], '2026-12-24T09:00', false, steps, ['quiz'])).toMatch(said);
  }

  // While the reply is written, from the moment that it has a quiz.
  const live = (now: MessageStep[]) =>
    renderToStaticMarkup(
      <I18nProvider i18n={i18n}>
        <MessageSteps steps={now} live />
      </I18nProvider>,
    );
  expect(live(steps)).toContain('page 12');
  expect(live([...steps, { toolName: 'save_quiz', isError: false }])).not.toMatch(/page 1|chain/);
});

it('takes what comes after a question about a quiz for one about it as well', () => {
  const about = (artifactId: string) =>
    ({ role: 'user', quizRef: { artifactId } }) as unknown as ThreadMessage;
  const other = { quizRef: null } as unknown as ThreadMessage;
  expect(askedQuizIn([other, about('one'), other, other])).toEqual(['one']);
  expect(askedQuizIn([about('one'), other, about('two')])).toEqual(['two']);
  expect(askedQuizIn([other])).toEqual([]);
});

it('knows what a chat is about from what it made, what was asked about, and mentions', () => {
  const message = (more: Partial<ThreadMessage>) =>
    ({ content: '', artifactIds: [], quizRef: null, ...more }) as ThreadMessage;
  expect(
    itemsIn([
      message({ artifactIds: ['made'] }),
      message({ quizRef: { artifactId: 'asked', runId: 'r', itemId: 'q' } }),
      message({ content: 'See [Quiz](fairuz-ref:artifact/named) and [Groups](fairuz-ref:note/n)' }),
    ]),
  ).toEqual(['made', 'asked', 'named']);
});
