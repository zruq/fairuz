// @vitest-environment jsdom
import type { Crop, TutorDrawing } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { HighlightList } from './highlight-list.tsx';

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const highlight = (pageNum: number, more: Partial<Crop> = {}): Crop => ({
  id: `h${pageNum}${more.byTutor ? 't' : ''}`,
  projectId: 'p',
  resourceId: 'r',
  threadId: null,
  pageNum,
  spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.5, height: 0.1 }, boxes: [] },
  dpi: 144,
  captureKind: 'text_highlight',
  imagePath: null,
  extractedText: `Words of page ${pageNum}`,
  written: null,
  byTutor: false,
  onlyAsked: false,
  marginNote: null,
  createdAt: '2026-12-26T00:00:00.000Z',
  ...more,
});
const removeAll = vi.fn();
const show = (
  anchors: Crop[],
  drawnPages: number[],
  noted: number[] = [],
  byFairuz: number[] = [],
) =>
  act(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <HighlightList
          resourceId="r"
          anchors={anchors}
          drawnPages={drawnPages}
          renderDrawnPage={(pageNum) => <button type="button">Drawing {pageNum}</button>}
          noteOf={(crop) => (noted.includes(crop.pageNum) ? ({ excerpt: 'Mine' } as never) : null)}
          chatTitleOf={() => null}
          openCropId={null}
          onOpen={() => {}}
          onOpenChat={() => {}}
          drawings={byFairuz.map((pageNum) => ({ id: `d${pageNum}`, pageNum }) as TutorDrawing)}
          renderDrawing={({ pageNum }) => <button type="button">Its drawing {pageNum}</button>}
          onRemoveAll={removeAll}
          empty="Nothing here."
          renderNote={() => null}
        />
      </I18nProvider>,
    ),
  );
const rows = () => [...host.querySelectorAll('li')].map((row) => row.textContent);
const press = (name: string) =>
  act(() => {
    const button = [...host.querySelectorAll('button')].find((one) =>
      one.textContent?.startsWith(name),
    );
    button!.click();
  });

it('has a row for each page that was drawn on, in the order of the book', () => {
  show([highlight(2), highlight(3)], [1, 3]);
  expect(rows()).toEqual([
    'Page 1Drawing 1',
    'Page 2Words of page 2',
    'Page 3Drawing 3',
    'Words of page 3',
  ]);
});

it('does not say that there is nothing when there are only drawings', () => {
  show([], []);
  expect(host.textContent).toBe('Nothing here.');
  show([], [4]);
  expect(rows()).toEqual(['Page 4Drawing 4']);
});

it('leaves drawings out where only notes or marks of Fairuz are asked for', () => {
  show([highlight(1), highlight(2), highlight(2, { byTutor: true })], [1, 2], [1]);
  press('With notes');
  expect(rows()).toEqual(['Page 1Words of page 1Mine']);
  press('From Fairuz');
  expect(rows()).toEqual(['Page 2Words of page 2']);
});

it('has what the tutor drew, also under “From Fairuz”, to take off with its marks', () => {
  const mark = highlight(2, { byTutor: true });
  show([highlight(1), mark], [], [], [2, 5]);
  expect(rows()).toEqual([
    'Page 1Words of page 1',
    'Page 2Its drawing 2',
    'Words of page 2',
    'Page 5Its drawing 5',
  ]);
  press('From Fairuz (3)');
  expect(rows()).toEqual(['Page 2Its drawing 2', 'Words of page 2', 'Page 5Its drawing 5']);
  press('Remove all');
  expect(removeAll).toHaveBeenCalledWith([mark]);
  show([], [], [], [5]);
  expect(rows()).toEqual(['Page 5Its drawing 5']);
});
