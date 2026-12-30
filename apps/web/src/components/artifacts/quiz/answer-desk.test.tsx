// @vitest-environment jsdom
import {
  type AnswerSketch,
  AssessmentItemSchema,
  type AssessmentPayload,
  AssessmentPayloadSchema,
  type AssessmentRun,
  type AssessmentRunResult,
  picturesInAnswer,
  type RunAnswer,
  RunAnswerSchema,
  type RunSketches,
  withPicturesAs,
} from '@fairuz/contracts';
import type { Editor } from '@tiptap/react';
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

/** Nor does it load a photo. */
vi.mock('../../composer/image-utils.ts', async (original) => ({
  ...(await original<object>()),
  readImageFile: async (file: File) => ({ mimeType: file.type, fileBase64: await file.text() }),
}));

const linesOf = (data: ItemData | null) => (data?.lines as string[] | undefined) ?? [];

/** Whether the canvas throws. */
let isBroken = false;
/** What a picture is made with, in place of the usual. */
let makeImage: ((lines: string) => Promise<Blob | null>) | null = null;

/** A canvas on which each press draws a line. */
function Canvas({ data, onChange, next, readOnly, controls }: ItemViewProps) {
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
      toImage: async (data) => {
        const lines = linesOf(data).join(' ');
        return makeImage ? makeImage(lines) : new Blob([lines]);
      },
    },
  },
};

setUpWindow([canvas]);
beforeEach(() => {
  makeImage = null;
  layNothingOut();
  // Else the window waits for a picture that nobody sees.
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined }));
});

const ITEMS = [
  { id: 'q1', kind: 'free_response', prompt: 'Draw q1.' },
  { id: 'q2', kind: 'short_answer', prompt: 'Draw q2.' },
].map((item) => AssessmentItemSchema.parse(item));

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
  /** By question, and then by sketch. */
  const sketchesNow = () => {
    const all: RunSketches = {};
    for (const [key, { drawingId }] of sketches) {
      const [itemId, sketchId] = key.split(' ') as [string, string];
      (all[itemId] ??= {})[sketchId] = { drawingId };
    }
    return all;
  };
  const result = (): AssessmentRunResult => ({
    run: server.run,
    attempts: [],
    history: [],
    threadId: null,
    sketches: sketchesNow(),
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
    getAnswerSketch: async ({ itemId, sketchId }) => sketches.get(`${itemId} ${sketchId}`) ?? null,
    saveAnswerSketch: async ({ itemId, sketchId, sketch }) => {
      reach();
      const key = `${itemId} ${sketchId}`;
      if (sketch) sketches.set(key, { ...sketch, drawingId: null });
      else sketches.delete(key);
    },
    sketchPictured: async ({ itemId, sketchId, drawingId }) => {
      sketches.get(`${itemId} ${sketchId}`)!.drawingId = drawingId;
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
  /** The answer, with what is on each picture in its place. */
  const answerTo = (id: string) =>
    withPicturesAs(
      server.run.answers[id]?.response ?? '',
      ({ drawingId }) => `[${pictures.get(drawingId ?? '') ?? drawingId}]`,
    );
  return Object.assign(server, { client, answerTo });
}

function Quiz({ payload, hasPanel }: { payload: AssessmentPayload; hasPanel: boolean }) {
  const { result } = useQuizRunData('p', 'art');
  return (
    <div>
      {result ? (
        <AssessmentView projectId="p" artifactId="art" title="Groups" payload={payload} />
      ) : null}
      {hasPanel ? <div data-testid="chat" /> : null}
      <DeskPlace hasPanel={hasPanel} />
    </div>
  );
}

async function openQuiz(
  server: ReturnType<typeof sitting>,
  more: Partial<AssessmentPayload> = {},
  hasPanel = false,
) {
  const payload = AssessmentPayloadSchema.parse({ items: ITEMS, ...more });
  const t = await show([], <Quiz payload={payload} hasPanel={hasPanel} />, {}, server.client);
  await settle();
  await settle();
  const card = (id: string) => t.host.querySelector<HTMLElement>(`li[data-question="${id}"]`)!;
  const desk = () => t.host.querySelector<HTMLElement>('.answer-desk');
  /** What an answer is written in, on its card or on the desk. */
  const text = (id: string) => {
    const label = `Answer to question ${ITEMS.findIndex((item) => item.id === id) + 1}`;
    return t.host.querySelector<HTMLElement>(`.ProseMirror[aria-label="${label}"]`)!;
  };
  /** The editors are loaded once they are needed. */
  const ready = () =>
    vi.waitFor(async () => {
      await settle();
      expect(t.host.querySelectorAll('.ProseMirror').length).toBe(ITEMS.length);
    });
  if (payload.mode !== 'timed') await ready();
  const pressIn = async (around: Element, name: string) => {
    const button = [...around.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === name || b.title === name,
    );
    if (!button) throw new Error(`There is no “${name}”.`);
    await settle(() => button.click());
    await settle();
  };
  /** From the menu of the +, wherever that is. */
  const add = async (id: string, what: string) => {
    // In jsdom only this makes it something that can have the focus.
    for (const field of t.host.querySelectorAll<HTMLElement>('.ProseMirror')) field.tabIndex = 0;
    await pressIn(desk() ?? card(id), 'Add something (or type /)');
    const row = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) =>
      option.textContent.startsWith(what),
    )!;
    await settle(() => {
      row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      row.click();
    });
    await settle();
  };
  const editorOf = (id: string) => (text(id) as unknown as { editor: Editor }).editor;
  /** At the cursor, as with the keyboard. */
  const write = (id: string, words: string) =>
    settle(() => {
      const { view } = editorOf(id);
      const { from, to } = view.state.selection;
      const isDone = view.someProp('handleTextInput', (type) =>
        type(view, from, to, words, () => view.state.tr.insertText(words)),
      );
      if (!isDone) view.dispatch(view.state.tr.insertText(words));
    });
  /** The first picture of one answer goes to the end of another, or of the same. */
  const copyPicture = (from: string, to: string) =>
    settle(() => {
      let picture: Node | null = null;
      editorOf(from).state.doc.descendants((node) => {
        if (node.type.name === 'noteImage') picture ??= node.toJSON();
      });
      const { view, state, schema } = editorOf(to);
      view.dispatch(state.tr.insert(state.doc.content.size, schema.nodeFromJSON(picture)));
    });
  const attach = async (id: string, words: string) => {
    const input = text(id)
      .closest('.answer-field')!
      .querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([words], 'photo.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await settle(() => input.dispatchEvent(new Event('change', { bubbles: true })));
    await settle();
  };
  const canvasText = () => t.host.querySelector('[data-testid="canvas"] output')?.textContent;
  return {
    ...t,
    card,
    desk,
    text,
    editorOf,
    ready,
    pressIn,
    add,
    write,
    copyPicture,
    attach,
    lines: canvasText,
  };
}

it('saves what is drawn while they draw, and has its picture in the text once it is closed', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.write('q1', 'As here:');
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  await act(() => saveAllEditors());
  const [key, sketch] = [...server.sketches][0]!;
  expect(key).toMatch(/^q1 sk_/);
  expect(sketch).toMatchObject({ data: '{"lines":["line1"]}', dataVersion: 1, drawingId: null });
  // It has its place already, and no picture.
  expect(server.run.answers.q1!.response).toBe(
    `As here:\n\n![sketch](fairuz-drawing:#${key.slice(3)})`,
  );

  await t.press('Draw a line');
  await t.press('Close sketch');
  await settle();
  expect(t.lines()).toBeUndefined();
  // They are still on the page, and go on under it.
  expect(t.desk()).not.toBeNull();
  await t.write('q1', 'So it is one.');
  await t.press('Done');
  await act(() => saveAllEditors());
  expect(t.desk()).toBeNull();
  expect(server.answerTo('q1')).toBe('As here:\n\n[line1 line2]\n\nSo it is one.');
  expect(server.sketches.get(key)!.drawingId).toBe(
    picturesInAnswer(server.run.answers.q1!.response)[0]!.drawingId,
  );

  await t.pressIn(t.card('q1'), 'Go on drawing');
  expect(t.lines()).toBe('line1 line2');
  // Nothing changed, so the picture is still right.
  await t.press('Done');
  expect(server.pictures.size).toBe(1);
});

it('takes several sketches and photos, with words between them', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  // Another one while this is open: it is closed, and nothing of it is lost.
  await t.write('q1', 'Then:');
  await t.add('q1', 'Sketch');
  expect(t.lines()).toBe('');
  await t.press('Draw a line');
  await t.press('Draw a line');
  await t.press('Close sketch');
  await t.attach('q1', 'photo');
  await t.write('q1', 'The end.');
  await t.press('Done');
  await act(() => saveAllEditors());
  expect(server.answerTo('q1')).toBe('[line1]\n\nThen:\n\n[line1 line2]\n\n[photo]\n\nThe end.');

  const [first, second, photo] = t.card('q1').querySelectorAll('.answer-picture');
  expect([first, second, photo].map((one) => one!.querySelector('img')!.alt)).toEqual([
    'Your sketch',
    'Your sketch',
    'Image',
  ]);
  // A photo is nothing to go on with, but it can be taken out.
  expect(photo!.querySelector('[title="Go on drawing"]')).toBeNull();
  await t.pressIn(second!, 'Go on drawing');
  expect(t.lines()).toBe('line1 line2');
  await t.pressIn(t.desk()!.querySelector('.answer-picture')!, 'Go on drawing');
  expect(t.lines()).toBe('line1');
  await t.press('Done');
  await t.pressIn(t.card('q1').querySelectorAll('.answer-picture')[2]!, 'Remove');
  await act(() => saveAllEditors());
  expect(server.answerTo('q1')).toBe('[line1]\n\nThen:\n\n[line1 line2]\n\nThe end.');
});

it('has the picture of a sketch after all when Fairuz ended while they drew', async () => {
  const server = sitting();
  const drawn = { pluginId: 'flashcards', kind: 'deck', dataVersion: 1, drawingId: null };
  server.sketches.set('q2 sk_1', { ...drawn, data: '{"lines":["line1"]}' });
  const response =
    'So:\n\n![sketch](fairuz-drawing:#sk_1)\n\n![sketch](fairuz-drawing:#sk_2)\n\nYes.';
  server.run = { ...server.run, answers: { q2: RunAnswerSchema.parse({ response }) } };
  const t = await openQuiz(server);
  await settle();
  await act(() => saveAllEditors());
  // Nothing had been drawn in the other one.
  expect(server.answerTo('q2')).toBe('So:\n\n[line1]\n\nYes.');
  await t.pressIn(t.card('q2'), 'Go on drawing');
  expect(t.lines()).toBe('line1');
});

it('hands in what is on the canvas when the time is up', async () => {
  const server = sitting();
  server.run = { ...server.run, elapsedSeconds: 27 };
  const t = await openQuiz(server, { mode: 'timed', timeLimitSeconds: 30 });
  await t.press('Resume');
  await t.ready();
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  await vi.waitFor(() => expect(server.run.status).toBe('submitted'), { timeout: 8000 });
  expect(server.answerTo('q1')).toBe('[line1]');
});

it('stays open when it can’t be saved, and says so', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  server.isDown = true;
  for (const way of ['Close sketch', 'Done']) {
    await t.press(way);
    expect(t.host.querySelector('.answer-side [role="alert"]')).not.toBeNull();
    expect(t.lines()).toBe('line1');
  }
  server.isDown = false;
  await t.press('Done');
  await settle();
  expect(t.desk()).toBeNull();
  expect(server.answerTo('q1')).toBe('[line1]');
});

it('leaves nothing of a sketch in which nothing is drawn', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.write('q1', 'Words');
  await t.add('q1', 'Sketch');
  await t.press('Close sketch');
  await t.press('Done');
  await act(() => saveAllEditors());
  expect(server.run.answers.q1!.response).toBe('Words');

  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  await t.press('Close sketch');
  await t.pressIn(t.desk()!, 'Go on drawing');
  await t.press('Clear');
  await t.press('Done');
  await act(() => saveAllEditors());
  expect(server.run.answers.q1!.response).toBe('Words');
  expect(server.sketches.size).toBe(0);
});

it('has a sketch that was taken out again after undo, with its latest picture', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  await t.press('Done');
  // What follows at once is one step of undo with what was before.
  await new Promise((done) => setTimeout(done, 600));
  await t.pressIn(t.card('q1'), 'Remove');
  await act(() => saveAllEditors());
  expect(server.answerTo('q1')).toBe('');
  await settle(() => t.editorOf('q1').commands.undo());
  await settle();
  await act(() => saveAllEditors());
  expect(server.answerTo('q1')).toBe('[line1]');
  await t.pressIn(t.card('q1'), 'Go on drawing');
  expect(t.lines()).toBe('line1');
});

it('keeps the quiz when what they draw in throws', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  isBroken = true;
  const server = sitting();
  const t = await openQuiz(server);
  await t.add('q1', 'Sketch');
  expect(t.host.textContent).toContain('“Decks” stopped working.');
  // The question is there, and so is the way out.
  expect(t.desk()!.textContent).toContain('Draw q1.');
  expect(t.button('Done')).toBeDefined();
  isBroken = false;
  await t.press('Try again');
  expect(t.lines()).toBe('');
  said.mockRestore();
});

it('gives a long answer the whole window, with the question beside it and the same field', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  const LARGE = 'Write in the whole window';
  const buttons = (id: string) => [...t.card(id).querySelectorAll('button')].map((b) => b.title);
  expect(buttons('q1')).toContain(LARGE);
  // There is little to write.
  expect(buttons('q2')).not.toContain(LARGE);

  const field = t.text('q1');
  await t.pressIn(t.card('q1'), LARGE);
  expect(t.desk()!.textContent).toContain('Draw q1.');
  // Another field would have forgotten the cursor, and what can be undone.
  expect(t.desk()!.contains(field)).toBe(true);
  expect(t.card('q1').contains(field)).toBe(false);
  await t.add('q1', 'Sketch');
  expect(field.contains(t.host.querySelector('[aria-label="Sketch for question 1"]'))).toBe(true);
  await t.press('Draw a line');
  await t.press('Done');
  await settle();
  expect(t.desk()).toBeNull();
  expect(t.card('q1').contains(field)).toBe(true);
});

it('has what can be done beside the question, in words, and the chat as they left it', async () => {
  const server = sitting();
  const t = await openQuiz(server, {}, true);
  await t.pressIn(t.card('q1'), 'Write in the whole window');
  const side = () => t.host.querySelector('.answer-side')!;
  const words = () => [...side().querySelectorAll('button')].map((b) => b.textContent);
  expect(words()).toEqual(
    expect.arrayContaining(['Insert', 'Add to chat', 'Show the chat', 'Done']),
  );
  // Only a chat that is hidden is out of reach of the keyboard.
  const chat = t.host.querySelector('[data-testid="chat"]')!;
  expect(chat.hasAttribute('inert')).toBe(true);
  await t.press('Show the chat');
  expect(chat.hasAttribute('inert')).toBe(false);
  await t.press('Done');
  await settle();
  await t.add('q1', 'Sketch');
  expect(words()).toContain('Hide the chat');
});

it('puts what they type after Done under the sketch, and never in its place', async () => {
  const server = sitting();
  const response = '![sketch](fairuz-drawing:d1#sk_1)';
  const drawn = { pluginId: 'flashcards', kind: 'deck', dataVersion: 1, drawingId: 'd1' };
  server.pictures.set('d1', 'line1');
  server.sketches.set('q1 sk_1', { ...drawn, data: '{"lines":["line1"]}' });
  server.run = { ...server.run, answers: { q1: RunAnswerSchema.parse({ response }) } };
  const t = await openQuiz(server);
  // An editor that begins with a picture has it selected.
  await t.write('q1', 'a');
  await act(() => saveAllEditors());
  expect(server.answerTo('q1')).toBe('[line1]\n\na');

  await t.pressIn(t.card('q1'), 'Go on drawing');
  await t.press('Draw a line');
  await t.press('Done');
  await t.write('q1', 'b');
  await act(() => saveAllEditors());
  expect(server.answerTo('q1')).toBe('[line1 line2]\n\nba');
});

it('makes the copy of a sketch a picture, in the same answer and in another one', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  await t.press('Done');
  await t.copyPicture('q1', 'q1');
  await t.copyPicture('q1', 'q2');
  expect(t.card('q1').querySelectorAll('.answer-picture')).toHaveLength(2);
  // It looks like the sketch that it is of, and not like a photo.
  const looks = [...t.host.querySelectorAll<HTMLImageElement>('.answer-picture img')].map(
    ({ alt, className, srcset }) => [alt, className !== '', srcset.endsWith(' 2x')],
  );
  expect(looks).toEqual(Array(3).fill(['Your sketch', true, true]));
  expect(
    t.host.querySelectorAll('.answer-picture button[title="Go on drawing"]:has(img)'),
  ).toHaveLength(1);
  await t.pressIn(t.card('q1'), 'Go on drawing');
  expect(t.host.querySelectorAll('[data-testid="canvas"]')).toHaveLength(1);
  await t.press('Draw a line');
  await t.press('Done');
  await act(() => saveAllEditors());
  // Only the sketch has what was drawn since.
  expect(server.answerTo('q1')).toBe('[line1 line2]\n\n[line1]');
  expect(server.answerTo('q2')).toBe('[line1]');
});

it('puts a sketch under a table: in one, it could not be saved', async () => {
  const server = sitting();
  const response = '| a | b |\n| --- | --- |\n| xx | y |';
  server.run = { ...server.run, answers: { q1: RunAnswerSchema.parse({ response }) } };
  const t = await openQuiz(server);
  // In the first cell. The command for the focus takes it a moment later, from the menu.
  t.text('q1').tabIndex = 0;
  await settle(() => {
    t.text('q1').focus();
    t.editorOf('q1').commands.setTextSelection(4);
  });
  const { $from } = t.editorOf('q1').state.selection;
  expect($from.node(-1).type.name).toBe('tableHeader');
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  await t.press('Done');
  await act(() => saveAllEditors());
  expect(server.answerTo('q1')).toBe(`${response}\n\n[line1]`);
});

it('hands in no sketch that nobody would see, and says which one it is', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const server = sitting();
  const t = await openQuiz(server);
  await t.write('q1', 'Words');
  await t.add('q2', 'Sketch');
  await t.press('Draw a line');
  // What it is drawn in has nothing to show. All of it is saved, so they can leave.
  makeImage = async () => null;
  await t.press('Done');
  expect(t.desk()).toBeNull();
  expect(server.sketches.size).toBe(1);
  await t.press('Submit answers');
  await settle();
  expect(server.run.status).toBe('in_progress');
  expect(t.host.textContent).toContain('A sketch in question 2 can’t be handed in.');

  makeImage = null;
  await t.press('Submit answers');
  await settle();
  expect(server.run.status).toBe('submitted');
  expect(server.answerTo('q2')).toBe('[line1]');
  said.mockRestore();
});

it('has what they draw while the picture is made', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  const waiting: (() => void)[] = [];
  makeImage = (lines) => new Promise((done) => waiting.push(() => done(new Blob([lines]))));
  await t.press('Done');
  await t.press('Draw a line');
  makeImage = null;
  await settle(() => waiting.forEach((go) => go()));
  await settle();
  await vi.waitFor(() => expect(t.desk()).toBeNull());
  await act(() => saveAllEditors());
  expect(server.answerTo('q1')).toBe('[line1 line2]');
});

it('opens no sketch whose plugin is not there, or the first line would be all that is left', async () => {
  const server = sitting();
  const response = '![sketch](fairuz-drawing:d1#sk_1)';
  const data = '{"lines":["line1"]}';
  server.pictures.set('d1', 'line1');
  server.sketches.set('q1 sk_1', {
    pluginId: 'other',
    kind: 'board',
    dataVersion: 1,
    data,
    drawingId: 'd1',
  });
  server.run = { ...server.run, answers: { q1: RunAnswerSchema.parse({ response }) } };
  const t = await openQuiz(server);
  await t.pressIn(t.card('q1'), 'Go on drawing');
  expect(t.lines()).toBeUndefined();
  expect(t.desk()!.textContent).toContain('The sketch could not be opened.');
  await t.press('Close sketch');
  await t.press('Done');
  expect(server.sketches.get('q1 sk_1')!.data).toBe(data);
  expect(server.answerTo('q1')).toBe('[line1]');
});

it('hands in what is there when the time is up, also while they go on drawing', async () => {
  const server = sitting();
  server.run = { ...server.run, elapsedSeconds: 28 };
  const t = await openQuiz(server, { mode: 'timed', timeLimitSeconds: 30 });
  await t.press('Resume');
  await t.ready();
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  // One more line each time that a picture is made.
  makeImage = async (lines) => {
    t.button('Draw a line')?.click();
    return new Blob([lines]);
  };
  await vi.waitFor(() => expect(server.run.status).toBe('submitted'), { timeout: 8000 });
  expect(server.answerTo('q1')).toMatch(/^\[line1/);
  expect(server.pictures.size).toBeLessThan(4);
});

it('lets them out with Done although the drawing never stands still', async () => {
  const server = sitting();
  const t = await openQuiz(server);
  await t.add('q1', 'Sketch');
  await t.press('Draw a line');
  makeImage = async (lines) => {
    t.button('Draw a line')?.click();
    return new Blob([lines]);
  };
  await t.press('Done');
  await vi.waitFor(() => expect(t.desk()).toBeNull());
  await act(() => saveAllEditors());
  await settle();
  // The picture of what came last is made once nobody draws.
  const drawn = JSON.parse(server.sketches.values().next().value!.data) as { lines: string[] };
  await vi.waitFor(() => expect(server.answerTo('q1')).toBe(`[${drawn.lines.join(' ')}]`));
});

it('hands in although a sketch without a picture is in an answer that is not on the screen', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const server = sitting();
  const drawn = { pluginId: 'flashcards', kind: 'deck', dataVersion: 1, drawingId: null };
  const response = '![sketch](fairuz-drawing:#sk_1)';
  // To the question as it was before the tutor changed it, and to one that is gone.
  for (const id of ['q1', 'gone']) {
    server.sketches.set(`${id} sk_1`, { ...drawn, data: '{"lines":["line1"]}' });
  }
  const answer = RunAnswerSchema.parse({ response, questionId: 'before' });
  server.run = { ...server.run, answers: { q1: answer, gone: answer } };
  makeImage = async () => null;
  const t = await openQuiz(server);
  await t.press('Submit answers');
  await settle();
  expect(server.run.status).toBe('submitted');
  expect(said).not.toHaveBeenCalled();
  said.mockRestore();
});
