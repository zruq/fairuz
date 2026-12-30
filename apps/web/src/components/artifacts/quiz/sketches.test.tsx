// @vitest-environment jsdom
import {
  type AnswerSketch,
  AssessmentItemSchema,
  type AssessmentPayload,
  AssessmentPayloadSchema,
  type AssessmentRun,
  type AssessmentRunResult,
  type RunAnswer,
  type RunSketches,
} from '@fairuz/contracts';
import { act, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { useQuizRunData } from '../../../state/use-workbench-data.ts';
import type { FairuzRpcClient } from '../../../lib/rpc-client.ts';
import type { ItemData, ItemViewProps, Plugin } from '../../../plugins/plugin.ts';
import { notable } from '../../../plugins/testing/deck.tsx';
import { layNothingOut, setUpWindow, settle, show } from '../../../plugins/testing/window.tsx';
import { saveAllEditors } from '../../../state/autosave.ts';
import { DeskPlace } from '../../frame/desk-place.tsx';
import { AssessmentView } from '../assessment-view.tsx';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

/** The field and its menu load an editor; what is drawn has nothing to do with it. */
vi.mock('../../composer/smart-composer.tsx', async (original) => ({
  ...(await original<object>()),
  SmartComposer: ({ onSketch, ...rest }: { onSketch?: () => void; onAttachImage?: unknown }) => (
    <div data-testid="field" data-takes-images={Boolean(rest.onAttachImage)}>
      {onSketch ? (
        <button type="button" onClick={onSketch}>
          Add sketch
        </button>
      ) : null}
    </div>
  ),
}));

/** Pictures come from the address of the server, and there is none. */
vi.mock('../../../state/use-workbench-data.ts', async (original) => ({
  ...(await original<object>()),
  useDrawingImageUrlBuilder: () => (id: string) => `http://127.0.0.1/drawings/${id}`,
}));

/** jsdom draws nothing. */
vi.mock('../../../lib/pictures.ts', async (original) => ({
  ...(await original<object>()),
  pictureFile: async (picture: Blob) => ({
    mimeType: 'image/png',
    fileBase64: await picture.text(),
    width: 10,
    height: 10,
  }),
}));

const linesOf = (data: ItemData | null) => (data?.lines as string[] | undefined) ?? [];

/** Whether the canvas throws. */
let isBroken = false;

/** A canvas on which each press draws a line. */
function Canvas({ data, onChange, controls, next, readOnly }: ItemViewProps) {
  if (isBroken) throw new Error('It broke.');
  const [lines, setLines] = useState(() => linesOf(data));
  expect([next?.isAnswer, readOnly]).toEqual([true, false]);
  const change = (now: string[]) => {
    setLines(now);
    onChange(() => ({ lines: now }));
  };
  return (
    <div data-testid="canvas">
      <output>{lines.join(' ')}</output>
      <button type="button" onClick={() => change([...lines, `line${lines.length + 1}`])}>
        Draw a line
      </button>
      <button type="button" onClick={() => change([])}>
        Clear
      </button>
      {controls}
    </div>
  );
}

const canvas: Plugin = {
  ...notable,
  drawing: 'deck',
  items: {
    deck: {
      ...notable.items!.deck!,
      View: Canvas,
      isEmpty: (data) => linesOf(data).length === 0,
      toImage: async (data) => new Blob([linesOf(data).join(' ')]),
    },
  },
};

setUpWindow([canvas]);
beforeEach(() => {
  layNothingOut();
  // Else the window waits for a picture that nobody sees.
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined }));
});

const ITEMS = ['q1', 'q2'].map((id) =>
  AssessmentItemSchema.parse({ id, kind: 'short_answer', prompt: `Draw ${id}.` }),
);

/** A server with one sitting. It goes on as it is when the window ends. */
function sitting() {
  const run: AssessmentRun = {
    id: 'run',
    projectId: 'p',
    artifactId: 'art',
    status: 'in_progress',
    itemIds: null,
    items: ITEMS.map((item) => ({ ...item, questionId: item.id })),
    answers: {},
    elapsedSeconds: 0,
    createdAt: '2026-12-30T10:00:00.000Z',
    updatedAt: '2026-12-30T10:00:00.000Z',
    submittedAt: null,
  };
  const sketches = new Map<string, AnswerSketch & { drawingId: string | null }>();
  /** What is on each picture. */
  const pictures = new Map<string, string>();
  const server = { run, sketches, pictures, isDown: false };
  const reach = () => {
    if (server.isDown) throw new Error('No connection.');
  };
  const result = (): AssessmentRunResult => ({
    run: server.run,
    attempts: [],
    history: [],
    threadId: null,
    sketches: Object.fromEntries(
      [...sketches].map(([id, { drawingId }]) => [id, { drawingId }]),
    ) as RunSketches,
  });
  const put = (answers: Record<string, RunAnswer>) => {
    server.run = { ...server.run, answers };
    return server.run;
  };
  const client: Partial<FairuzRpcClient> = {
    getCurrentQuizRun: async () => result(),
    saveQuizAnswers: async ({ answers }) => put(answers),
    submitQuizRun: async ({ answers }) => {
      put(answers);
      server.run = { ...server.run, status: 'submitted' };
      return result();
    },
    getAnswerSketch: async ({ itemId }) => sketches.get(itemId) ?? null,
    saveAnswerSketch: async ({ itemId, sketch }) => {
      reach();
      if (sketch) sketches.set(itemId, { ...sketch, drawingId: null });
      else sketches.delete(itemId);
    },
    sketchPictured: async ({ itemId, drawingId }) => {
      sketches.get(itemId)!.drawingId = drawingId;
    },
    saveDrawing: async ({ fileBase64 }) => {
      reach();
      const id = `d${pictures.size + 1}`;
      pictures.set(id, fileBase64);
      return { id } as never;
    },
    listThreads: async () => [],
    listSkills: async () => ({ skills: [], warnings: [] }),
    listTakenQuizzes: async () => [],
  };
  /** What the picture in the answer shows. */
  const inAnswer = (id: string) => pictures.get(server.run.answers[id]?.drawingId ?? '') ?? null;
  return Object.assign(server, { client, inAnswer });
}

function Quiz({ payload }: { payload: AssessmentPayload }) {
  const { result } = useQuizRunData('p', 'art');
  return (
    <div>
      {result ? (
        <AssessmentView projectId="p" artifactId="art" title="Groups" payload={payload} />
      ) : null}
      <DeskPlace hasPanel={false} />
    </div>
  );
}

async function openQuiz(server: ReturnType<typeof sitting>, more: Partial<AssessmentPayload> = {}) {
  const payload = AssessmentPayloadSchema.parse({ items: ITEMS, ...more });
  const t = await show([], <Quiz payload={payload} />, {}, server.client);
  await settle();
  await settle();
  const card = (id: string) => t.host.querySelector<HTMLElement>(`li[data-question="${id}"]`)!;
  const pressOn = async (id: string, name: string) => {
    const button = [...card(id).querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
    );
    await settle(() => button!.click());
    await settle();
  };
  const lines = () => t.host.querySelector('[data-testid="canvas"] output')?.textContent;
  return { ...t, card, pressOn, lines };
}

it('saves what is drawn while they draw, and has a picture of it in the answer once they are done', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.pressOn('q1', 'Add sketch');
  // A photo would take the place of what they draw.
  expect(
    t.host.querySelector('[aria-label="Sketch for question 1"] [data-testid="field"]'),
  ).toHaveProperty('dataset.takesImages', 'false');
  await t.press('Draw a line');
  await act(() => saveAllEditors());
  expect(server.sketches.get('q1')).toMatchObject({
    data: '{"lines":["line1"]}',
    dataVersion: 1,
    drawingId: null,
  });
  expect(server.inAnswer('q1')).toBeNull();

  await t.press('Draw a line');
  await t.press('Done');
  await settle();
  expect(t.lines()).toBeUndefined();
  expect(server.inAnswer('q1')).toBe('line1 line2');
  expect(server.sketches.get('q1')!.drawingId).toBe(server.run.answers.q1!.drawingId);

  await t.pressOn('q1', 'Go on drawing');
  expect(t.lines()).toBe('line1 line2');
  // Nothing changed, so the picture is still right.
  await t.press('Done');
  expect(server.pictures.size).toBe(1);
});

it('has the sketch in the answer again when Fairuz ended while they drew', async () => {
  const server = sitting();
  const drawn = { pluginId: 'flashcards', kind: 'deck', dataVersion: 1, drawingId: null };
  server.sketches.set('q2', { ...drawn, data: '{"lines":["line1"]}' });
  const t = await openQuiz(server);
  await settle();
  await act(() => saveAllEditors());
  expect(server.inAnswer('q2')).toBe('line1');
  expect(t.host.textContent).toContain('1 of 2 answered');
  await t.pressOn('q2', 'Go on drawing');
  expect(t.lines()).toBe('line1');
});

it('hands in what is on the canvas when the time is up', async () => {
  const server = sitting();
  server.run = { ...server.run, elapsedSeconds: 28 };
  const t = await openQuiz(server, { mode: 'timed', timeLimitSeconds: 30 });
  await t.press('Resume');
  await t.pressOn('q1', 'Add sketch');
  await t.press('Draw a line');
  await vi.waitFor(() => expect(server.run.status).toBe('submitted'), { timeout: 8000 });
  expect(server.inAnswer('q1')).toBe('line1');
});

it('stays open when it can’t be saved, and says so', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.pressOn('q1', 'Add sketch');
  await t.press('Draw a line');
  server.isDown = true;
  await t.press('Done');
  expect(t.host.querySelector('[role="alert"]')).not.toBeNull();
  expect(t.lines()).toBe('line1');
  server.isDown = false;
  await t.press('Done');
  await settle();
  expect(t.lines()).toBeUndefined();
  expect(server.inAnswer('q1')).toBe('line1');
});

it('keeps a sketch that they take out of the answer, and puts it back with Done', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.pressOn('q1', 'Add sketch');
  await t.press('Draw a line');
  await t.press('Done');
  await settle();
  await t.pressOn('q1', 'Remove');
  await act(() => saveAllEditors());
  expect(server.inAnswer('q1')).toBeNull();
  await t.pressOn('q1', 'Add sketch');
  expect(t.lines()).toBe('line1');
  await t.press('Done');
  await settle();
  expect(server.inAnswer('q1')).toBe('line1');

  await t.pressOn('q1', 'Go on drawing');
  await t.press('Clear');
  await t.press('Done');
  await settle();
  expect(server.run.answers.q1!.drawingId).toBeNull();
  expect(server.sketches.size).toBe(0);
});

it('keeps the quiz when what they draw in throws', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  isBroken = true;
  const server = sitting();
  const t = await openQuiz(server);
  await t.pressOn('q1', 'Add sketch');
  expect(t.host.textContent).toContain('“Decks” stopped working.');
  // The question is there, and so is the way out.
  expect(t.host.querySelector('.sketch-desk')!.textContent).toContain('Draw q1.');
  expect(t.button('Done')).toBeDefined();
  isBroken = false;
  await t.press('Try again');
  expect(t.lines()).toBe('');
  said.mockRestore();
});
