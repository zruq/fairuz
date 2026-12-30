// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { msg } from '@lingui/core/macro';
import { expect, it, onTestFinished, vi } from 'vite-plus/test';
import { replacePlugins } from '../../plugins/plugins.ts';
import type { StreamingToolEvent } from '../../state/workbench-store.ts';
import { toRows } from './step-rows.ts';
import { useLiveSteps } from './use-live-steps.ts';

const event = (id: string, toolName: string, isError = false): StreamingToolEvent[] => [
  { id: `${id}_call`, kind: 'tool.call', label: '', detail: '{}', toolName, input: {} },
  { id: `${id}_res`, kind: 'tool.result', label: '', detail: '{}', toolName, isError },
];

function Tools({ events }: { events: StreamingToolEvent[] }) {
  return useLiveSteps({ toolEvents: events }).liveSteps.map(
    ({ toolName, isError }) => `${toolName}${isError ? ' failed' : ''}`,
  );
}
const stepsOf = (...events: StreamingToolEvent[]) =>
  renderToStaticMarkup(<Tools events={events} />);

it('has no step while the tutor gets a recipe, so the chat still says that it is thinking', () => {
  const recipe = event('a', 'mcp__fairuz__get_recipe');
  expect(stepsOf(recipe[0]!)).toBe('');
  expect(stepsOf(...recipe, ...event('b', 'get_recipe', true))).toBe('');
  expect(stepsOf(...recipe, ...event('c', 'read_pdf_page'))).toBe('read_pdf_page');
});

it('knows which recipes the tutor got, though they are no step', () => {
  const [call, result] = event('a', 'mcp__fairuz__get_recipe');
  const Recipes = () =>
    useLiveSteps({ toolEvents: [{ ...call!, input: { skillId: 'practice-drill' } }, result!] })
      .recipes;
  expect(renderToStaticMarkup(<Recipes />)).toBe('practice-drill');
});

it('does not take the result of a recipe for that of an earlier step with the same id', () => {
  const steps = stepsOf(...event('a', 'read_pdf_page'), ...event('a', 'get_recipe', true));
  expect(steps).toBe('read_pdf_page');
});

it('says of nothing that it failed while the reply is written, since it may be tried again', () => {
  const Steps = ({ events }: { events: StreamingToolEvent[] }) => {
    const { liveSteps } = useLiveSteps({ toolEvents: events });
    return toRows(liveSteps)
      .map(({ label, tone }) => `${label} (${tone})`)
      .join(', ');
  };
  const rows = (...events: StreamingToolEvent[]) => renderToStaticMarkup(<Steps events={events} />);
  const [call, failed] = event('a', 'save_quiz', true);
  const [again, done] = event('b', 'save_quiz');
  const read = event('c', 'get_weak_spots');
  const SAVED = 'Saved to project (done)';
  expect(rows(call!)).toBe(SAVED);
  expect(rows(call!, failed!)).toBe(SAVED);
  expect(rows(call!, failed!, ...read)).toBe(`${SAVED}, Checked your weak spots (done)`);
  // From when it is tried again it is that try, whatever comes of it.
  const last = `Checked your weak spots (done), ${SAVED}`;
  expect(rows(call!, failed!, ...read, again!)).toBe(last);
  expect(rows(call!, failed!, ...read, again!, { ...done!, isError: true })).toBe(last);
  expect(rows(call!, failed!, ...read, again!, done!)).toBe(last);
  // A limit is no try that can work the next time.
  const [page, refused] = event('d', 'read_pdf_page', true);
  expect(rows(page!, { ...refused!, detail: '{"limit":"reply"}' })).toBe(
    'Reached the reading limit for one reply (failed)',
  );
});

it('shows what takes long from when it is written, and only that', () => {
  const label = msg`Made it`;
  const run = async () => '';
  const tools = { slow_make: { label, doing: msg`Making it`, run }, quick: { label, run } };
  onTestFinished(replacePlugins([{ id: 'slow', name: label, tools }]));
  const text = (state: Parameters<typeof useLiveSteps>[0]) => {
    const Steps = () =>
      useLiveSteps(state).liveSteps.map(
        ({ toolName, isUnderWay }) => `${toolName}${isUnderWay ? '…' : ''}`,
      );
    return renderToStaticMarkup(<Steps />);
  };
  expect(text({ toolEvents: [], writing: 'mcp__fairuz__slow_make' })).toBe(
    'mcp__fairuz__slow_make…',
  );
  expect(text({ toolEvents: [], writing: 'mcp__fairuz__quick' })).toBe('');
  const [call, result] = event('a', 'slow_make');
  expect(text({ toolEvents: [call!] })).toBe('slow_make…');
  expect(text({ toolEvents: [call!, result!] })).toBe('slow_make');
});

it('says that it draws while it looks at what it drew, and is one step for each drawing', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  onTestFinished(() => act(() => root.unmount()));
  const Steps = ({ events, text }: { events: StreamingToolEvent[]; text?: string }) =>
    useLiveSteps({ toolEvents: events, text }).liveSteps.map(
      ({ toolName, isUnderWay }) => `${toolName}${isUnderWay ? '…' : ''} `,
    );
  const said = (events: StreamingToolEvent[], text?: string) => {
    act(() => root.render(<Steps events={events} text={text} />));
    return host.textContent!.trim();
  };
  const remark = 'Let me look at the table first.';
  const draws = (id: string, output: object, textBefore = 0): StreamingToolEvent[] => {
    const [call, result] = event(id, 'draw_on_page');
    return [call!, { ...result!, detail: JSON.stringify(output), textBefore }];
  };
  const drew = { resourceId: 'r', pageNum: 1, drawingId: 'd', numbers: [] };
  const looks = draws('a', { drew, picture: { width: 1, height: 1 } }, remark.length);
  expect(said(looks, remark)).toBe('draw_on_page…');
  expect(said(looks, `${remark} A little off.`)).toBe('draw_on_page…');
  expect(said(looks, `${remark}${' It melts at 95 degrees below zero.'.repeat(5)}`)).toBe(
    'draw_on_page',
  );
  expect(said([...looks, ...draws('e', { takenBack: 'd' })])).toBe('');
  expect(said([...looks, ...draws('b', { drew })])).toBe('draw_on_page');
  // What came to nothing is nothing to know of.
  expect(said(draws('c', { notDrawn: [] }))).toBe('');
});
