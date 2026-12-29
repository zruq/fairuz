// @vitest-environment jsdom
import {
  type AssessmentItem,
  AssessmentItemSchema,
  EMPTY_ANSWER,
  type RunAnswer,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../../i18n/i18n.ts';
import { workbenchStore } from '../../../state/workbench-store.ts';
import { QuizQuestion } from './quiz-question.tsx';

const bootstrap = {
  httpUrl: 'http://127.0.0.1:1',
  wsUrl: 'ws://127.0.0.1:1',
  sessionToken: 'token-of-sixteen-signs',
  serverVersion: '1',
};
const picture = (words: string, id: string) => `![${words}](fairuz-drawing:${id})`;
const QUESTION = AssessmentItemSchema.parse({
  id: 'q1',
  kind: 'mcq',
  prompt: `${picture('A graph', 'drw_q')}\n\nWhich is its slope?`,
  choices: ['A line', 'A curve', 'A step'].map((words, i) => ({
    id: 'abc'[i],
    text: picture(words, `drw_${i}`),
    right: i === 1,
  })),
  explanation: `As in ${picture('Both together', 'drw_why')}`,
  citation: { resourceId: 'res_1', pageNum: 7 },
});

let host: HTMLElement;
let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  workbenchStore.setState({ connection: { status: 'connected', bootstrap } as never });
});
afterEach(() => {
  close();
  workbenchStore.setState({ connection: { status: 'idle' } as never });
  vi.unstubAllGlobals();
});

function render(node: ReactNode) {
  host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>{node}</I18nProvider>
      </QueryClientProvider>,
    ),
  );
}

let answer: RunAnswer;
function Asked({ item, helps }: { item: AssessmentItem; helps: boolean }) {
  const [now, setNow] = useState(EMPTY_ANSWER);
  answer = now;
  const change = (patch: Partial<RunAnswer>) => setNow((was) => ({ ...was, ...patch }));
  return (
    <ol>
      <QuizQuestion item={item} number={1} answer={now} onChange={change} helps={helps} />
    </ol>
  );
}
const ask = (item = QUESTION, helps = true) => render(<Asked item={item} helps={helps} />);

const radios = () => [...host.querySelectorAll<HTMLElement>('[role=radio]')];
const pictures = (within: ParentNode = host) =>
  [...within.querySelectorAll('img')].map(({ alt }) => alt);
const buttons = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('button')].filter((button) =>
    (button.ariaLabel ?? button.getAttribute('aria-label') ?? button.textContent)?.includes(name),
  );
const press = (key: string) =>
  act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });

it('shows its pictures with their descriptions, and none that says more before the answer', () => {
  ask();
  expect(pictures()).toEqual(['A graph', 'A line', 'A curve', 'A step']);
  expect(host.querySelector('img')!.src).toContain('/drawings/drw_q?token=');
  // They are what a screen reader has for the choices.
  expect(radios().map((radio) => pictures(radio))).toEqual([['A line'], ['A curve'], ['A step']]);
  expect(host.innerHTML).not.toContain('drw_why');

  act(() => radios()[0]!.click());
  act(() => buttons('Check answer')[0]!.click());
  expect(pictures()).toContain('Both together');
});

it('says which page it is from only afterwards, since a figure can be cut out of it', () => {
  ask();
  expect(host.textContent).not.toContain('p. 7');
  act(() => radios()[0]!.click());
  act(() => buttons('Check answer')[0]!.click());
  expect(host.textContent).toContain('p. 7');
  close();
  // With words alone, the page is a help on the way, as before.
  ask({
    ...QUESTION,
    prompt: 'Which?',
    choices: QUESTION.choices.map((c) => ({ ...c, text: c.id })),
  });
  expect(host.textContent).toContain('p. 7');
});

it('shows a picture larger without picking a choice, and hears no letters meanwhile', () => {
  ask();
  const larger = buttons('See larger: A curve');
  expect(larger).toHaveLength(1);
  // A radio hides what is inside of it from a screen reader.
  expect(larger[0]!.closest('[role=radio]')).toBeNull();
  act(() => larger[0]!.click());
  const dialog = document.querySelector('[role=dialog]')!;
  expect(dialog.querySelector('img')!.src).toContain('/drawings/drw_1?');
  expect(dialog.textContent).toContain('A curve');
  act(() => {
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
  });
  expect(answer.response).toBe('');
  act(() => buttons('Close')[0]!.click());
  expect(document.querySelector('[role=dialog]')).toBeNull();

  // One in the question is pressed itself.
  act(() => host.querySelector<HTMLElement>('button.fairuz-drawing')!.click());
  expect(document.querySelector('[role=dialog] img')!.getAttribute('src')).toContain('drw_q');
});

it('goes from choice to choice with all four arrows, by the side its question begins at', () => {
  ask();
  act(() => radios()[0]!.focus());
  press('ArrowRight');
  expect(answer.response).toBe('b');
  press('ArrowLeft');
  expect(answer.response).toBe('a');
  close();
  ask({ ...QUESTION, prompt: 'ما ميله؟' });
  act(() => radios()[0]!.focus());
  press('ArrowLeft');
  expect(answer.response).toBe('b');
  press('ArrowDown');
  expect(answer.response).toBe('c');
  expect(document.activeElement).toBe(radios()[2]);
});

it('says in words what is on a picture that can’t be shown', () => {
  workbenchStore.setState({ connection: { status: 'idle' } as never });
  ask();
  expect(pictures()).toEqual([]);
  expect(radios()[0]!.textContent).toContain('[image: A line]');
  expect(buttons('See larger')).toEqual([]);
});

it('has tables, code, formulas and a passage in the question and in the choices', () => {
  const table = '| n | n² |\n| - | - |\n| 2 | 4 |';
  const code = '```python\nprint(1)\n```';
  const texts = [table, code, '$x^2$'];
  ask({
    ...QUESTION,
    prompt: `> Call me Ishmael.\n\n${table}\n\n${code}\n\nWho?`,
    choices: texts.map((text, i) => ({ id: 'abc'[i]!, text, right: i === 0 })),
  });
  expect(host.querySelector('blockquote')!.textContent).toContain('Ishmael');
  expect(host.querySelectorAll('table')).toHaveLength(2);
  expect(host.querySelectorAll('pre')).toHaveLength(2);
  expect(radios()[2]!.querySelector('.katex')).not.toBeNull();
});
