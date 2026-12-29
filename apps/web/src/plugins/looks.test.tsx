// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ItemData } from 'fairuz';

import { act, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { MapLook } from '../../../../plugins/concept-map/look.tsx';
import { GlossaryLook } from '../../../../plugins/glossary/look.tsx';
import { PageLook } from '../../../../plugins/interactive/look.tsx';
import { ListLook } from '../../../../plugins/know-first/look.tsx';
import { PlanSchema } from '../../../../plugins/study-plan/plan.ts';
import { PlanLook } from '../../../../plugins/study-plan/look.tsx';
import { i18n } from '../i18n/i18n.ts';
import { createAppQueryClient } from '../state/query-client.ts';
import './api/fairuz.ts';

/** How our plugins draw their items small. */

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function draw(Look: ComponentType<never>, data: ItemData): HTMLElement {
  const Any = Look as ComponentType<{ data: ItemData }>;
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  act(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <QueryClientProvider client={createAppQueryClient()}>
          <Any data={data} />
        </QueryClientProvider>
      </I18nProvider>,
    ),
  );
  return box;
}

it('opens a glossary at its first words', () => {
  const term = (id: number) => ({
    id: `${id}`,
    term: `Word ${id}`,
    meaning: `Of a [[Word 1|word]]`,
  });
  const box = draw(GlossaryLook, { terms: Array.from({ length: 20 }, (_, i) => term(i)) });
  expect([...box.querySelectorAll('b')].map((b) => b.textContent)).toEqual(
    Array.from({ length: 8 }, (_, i) => `Word ${i}`),
  );
  expect(box.textContent).toContain('Of a word');
});

it('draws a map with the names on it, inside its edges', () => {
  const ideas = Array.from({ length: 40 }, (_, i) => ({
    id: `${i}`,
    name: i === 0 ? 'A name that is much too long for this' : `$x_{${i}}$`,
    places: [{ page: i + 1 }],
  }));
  const links = ideas.slice(1).map(({ id }) => ({ from: '0', to: id, says: 'has' }));
  const box = draw(MapLook, { ideas, links });
  const names = [...box.querySelectorAll('text')].map((t) => t.textContent.slice(1, -1));
  expect(names[0]).toBe('A name that is much too…');
  expect(names[1]).toBe('x_1');
  const [width] = box
    .querySelector('svg')!
    .getAttribute('viewBox')!
    .split(' ')
    .slice(2)
    .map(Number);
  for (const rect of box.querySelectorAll('rect')) {
    const [, x] = /translate\((\S+)/.exec(rect.parentElement!.getAttribute('transform')!)!;
    expect(Number(x)).toBeGreaterThanOrEqual(0);
    expect(Number(x) + Number(rect.getAttribute('width'))).toBeLessThanOrEqual(width!);
  }
  expect(box.querySelectorAll('path')).toHaveLength(names.length - 1);
});

it('says what an activity is about, and runs nothing of it', () => {
  const page =
    '<h2>Find <b>two</b> lines</h2><p>Turn the arrow.</p><script>window.ran = 1</script>';
  const text = 'Find two lines Turn the arrow. Start again';
  expect(draw(PageLook, { page, text }).textContent).toBe('Find two linesTurn the arrow.');
  // One that writes its words itself.
  const bare = '<h2>Find lines</h2><div id="a"></div><script>window.ran = 1</script>';
  expect(draw(PageLook, { page: bare, text: 'Find lines Go on' }).textContent).toBe(
    'Find linesGo on',
  );
  expect('ran' in window).toBe(false);
});

it('puts what to know first before the chapter that needs it', () => {
  const part = (id: string, more: object) => ({ id, title: `Chapter ${id}`, needs: [], ...more });
  const box = draw(ListLook, {
    book: { title: 'A book' },
    parts: [
      part('1', {}),
      part('2', { begins: true, needs: [{ id: 'n', name: 'Chivalry', told: 'Tales.' }] }),
      part('3', {}),
    ],
  });
  expect(box.textContent).toBe('ChivalryChapter 2Chapter 3');
});

it('shows what is next in a plan, and what was done once there is nothing left', () => {
  const item = (id: string, more: object) => ({ id, kind: 'read', title: `Part ${id}`, ...more });
  const plan = (items: object[], exam: string | null = null) => PlanSchema.parse({ items, exam });
  const ahead = plan([item('1', { doneOn: '2020-01-01' }), item('2', { date: '2999-01-02' })]);
  const titles = (box: HTMLElement) => [...box.querySelectorAll('bdi')].map((b) => b.textContent);
  expect(titles(draw(PlanLook, ahead))).toEqual(['Part 2']);
  const over = draw(PlanLook, plan([item('1', { doneOn: '2020-01-01' })], '2020-01-03'));
  expect(titles(over)).toEqual(['Part 1']);
  expect(over.textContent).toContain('Exam');
});
