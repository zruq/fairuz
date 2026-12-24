import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { type Crop, INK_ON_PAPER, type InkPoint, type ThreadMessage } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { ProfileService } from './resources/profile-service.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { textPdf } from './test-pdf.ts';
import { callRpc, createTestDir, removeTestDir, waitUntil } from './test-support.ts';
import { inkStroke, pixelAt } from './testing/ink.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

let dir: string;
let server: RunningFairuzServer;
let projectId: string;
let resourceId: string;
/** What the AI was given with each message. */
let turns: ProviderTurnRequest[];

beforeEach(async () => {
  dir = createTestDir('ink-passages-');
  turns = [];
  const adapter: ProviderAdapter = {
    id: 'opencode',
    displayName: 'Listener',
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: false,
      mcp: false,
      modelSelection: true,
      permissionModes: ['app_tools_only'],
    },
    probe: () =>
      Promise.resolve({
        providerId: 'opencode',
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    listModels: () =>
      Promise.resolve({
        providerId: 'opencode',
        models: [],
        defaultModelId: null,
        supportsCustomModel: true,
      }),
    startTurn: (request) => {
      if ((request.lane ?? 'thread') === 'thread') turns.push(request);
      const done = Promise.resolve({ finalText: 'Done.', stopReason: 'end_turn' });
      return Promise.resolve({ turnId: request.turnId, done, cancel: () => Promise.resolve() });
    },
  };
  server = await createFairuzServer({
    dataDir: dir,
    dbPath: join(dir, 'fairuz.sqlite'),
    watchSkills: false,
    coalesceMs: 0,
    adapterOverrides: { opencode: adapter },
  });
  projectId = server.db.createProject({ name: 'Biology' }).id;
  const sourcePath = join(dir, 'cells.pdf');
  writeFileSync(sourcePath, textPdf([['A cell is the smallest living thing.'], ['More.']]));
  const file = await server.library.importResource({ projectId, title: 'Cells', sourcePath });
  resourceId = file.id;
  server.db.db.prepare("UPDATE resources SET capture_profile = 'text_first'").run();
});
afterEach(async () => {
  await server.close();
  removeTestDir(dir);
});

const PASSAGE = { x: 0.1, y: 0.45, width: 0.6, height: 0.1 };
const across = (y: number): InkPoint[] => [
  [0.2, y, 0.5],
  [0.6, y, 0.5],
];
const line = (y: number, color: 'red' | 'blue' = 'blue') =>
  inkStroke({ kind: 'line', color, points: across(y) });
const draw = (...add: ReturnType<typeof line>[]) =>
  server.library.changeInk(resourceId, { add, remove: [] });
const erase = ({ id }: ReturnType<typeof line>) =>
  server.library.changeInk(resourceId, { add: [], remove: [id] });
const newChat = () =>
  server.db.createThread({
    projectId,
    scope: 'project',
    title: 'Chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
  }).id;
const highlight = async () =>
  (
    await server.library.createCapture({
      projectId,
      resourceId,
      pageNum: 1,
      spot: { in: 'page', bbox: PASSAGE, boxes: [PASSAGE] },
      captureKind: 'text_highlight',
      extractedText: 'A cell is the smallest living thing.',
      dpi: 72,
      createNewThread: false,
    })
  ).crop;
const attach = async (crop: Crop, threadId: string) => {
  await callRpc(server, 'crops.attachToThread', { cropId: crop.id, threadId });
  return inChat(crop.id, threadId);
};
const inChat = (cropId: string, threadId: string) =>
  server.db.listCrops({ projectId, threadId }).find(({ id }) => id === cropId)!;
const send = async (threadId: string, content = 'Why?', captureIds: string[] = []) => {
  const before = turns.length;
  const { userMessage } = await callRpc<{ userMessage: ThreadMessage }>(
    server,
    'threads.sendMessage',
    // The message box names the passages that are in it.
    { threadId, content, providerId: 'opencode', captureIds },
  );
  await waitUntil(
    () => turns.length > before && server.db.listMessages(threadId).at(-1)?.role === 'assistant',
  );
  return userMessage;
};
/** Whether there is ink of a color in the middle of the passage, `down` its height. */
const hasInk = (path: string, down: number, color: 'red' | 'blue') => {
  const hex = INK_ON_PAPER[color];
  return pixelAt(readFileSync(path), 0.5, down).every(
    (value, i) => Math.abs(value - Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)) < 40,
  );
};

describe('a passage with ink over it', () => {
  it('goes with its picture, though its text alone was enough before', async () => {
    const crop = await highlight();
    expect((await attach(crop, newChat())).imagePath).toBeNull();
    await draw(line(0.8));
    expect((await attach(crop, newChat())).imagePath).toBeNull();
    await draw(line(0.5));
    const { imagePath } = await attach(crop, newChat());
    expect(hasInk(imagePath!, 0.5, 'blue')).toBe(true);
  });

  it('goes with it for ink between its lines, and around its words', async () => {
    const lines = [
      { ...PASSAGE, height: 0.03 },
      { ...PASSAGE, y: 0.52, height: 0.03 },
    ];
    const { crop } = await server.library.createCapture({
      projectId,
      resourceId,
      pageNum: 1,
      spot: { in: 'page', bbox: PASSAGE, boxes: lines },
      captureKind: 'text_highlight',
      extractedText: 'Two lines.',
      dpi: 72,
      createNewThread: false,
    });
    const chat = newChat();
    expect((await attach(crop, chat)).imagePath).toBeNull();
    await draw(line(0.5));
    expect(hasInk((await attach(crop, chat)).imagePath!, 0.5, 'blue')).toBe(true);
  });

  it('leaves the picture of a chat as it is when nobody asks for another', async () => {
    const [crop, one, other] = [await highlight(), newChat(), newChat()];
    await attach(crop, one);
    await attach(crop, other);
    await callRpc(server, 'crops.setPicture', { cropId: crop.id, threadId: one, picture: true });
    await send(other, 'Why?', [crop.id]);
    expect(turns.at(-1)!.attachments[0]!.imagePath).toBeNull();
  });

  it('has its picture from the start when it is marked over ink', async () => {
    await draw(line(0.5));
    expect(hasInk((await highlight()).imagePath!, 0.5, 'blue')).toBe(true);
  });

  it('gets it also in a chat that it was in before, unless the learner took it off', async () => {
    const [crop, chat, other] = [await highlight(), newChat(), newChat()];
    await attach(crop, chat);
    await attach(crop, other);
    const params = { cropId: crop.id, threadId: other };
    await callRpc(server, 'crops.setPicture', { ...params, picture: true });
    await callRpc(server, 'crops.setPicture', { ...params, picture: false });
    await draw(line(0.5));
    expect((await attach(crop, chat)).imagePath).not.toBeNull();
    expect((await attach(crop, other)).imagePath).toBeNull();
  });

  it('is without it again once the ink is gone', async () => {
    const [crop, stroke] = [await highlight(), line(0.5)];
    await draw(stroke);
    await attach(crop, newChat());
    await server.library.changeInk(resourceId, { add: [], remove: [stroke.id] });
    const { imagePath } = await attach(crop, newChat());
    if (imagePath) expect(hasInk(imagePath, 0.5, 'blue')).toBe(false);
  });
});

describe('ink that is gone', () => {
  const inked = async () => {
    const [crop, stroke] = [await highlight(), line(0.5)];
    await draw(stroke);
    const chat = newChat();
    await attach(crop, chat);
    await send(chat, 'Why?', [crop.id]);
    return { crop, stroke, chat };
  };
  const sentLast = () => turns.at(-1)!.attachments[0]!.imagePath;

  it('is not sent from another chat', async () => {
    const { crop, stroke } = await inked();
    await erase(stroke);
    const chat = newChat();
    expect((await attach(crop, chat)).imagePath).toBeNull();
    const message = await send(chat, 'Why?', [crop.id]);
    expect(sentLast()).toBeNull();
    expect(message.pictures).toEqual({ [crop.id]: null });
  });

  it('is not sent again in the same chat', async () => {
    const { crop, stroke, chat } = await inked();
    expect(hasInk(sentLast()!, 0.5, 'blue')).toBe(true);
    await erase(stroke);
    expect((await attach(crop, chat)).imagePath).toBeNull();
    await send(chat, 'And now?', [crop.id]);
    expect(sentLast()).toBeNull();
  });

  it('is not shown when the tutor looks at the highlights', async () => {
    const { stroke } = await inked();
    const { db, library, paths } = server;
    const profile = new ProfileService(paths.profilePath);
    const executor = new FairuzToolExecutor({ db, library, paths, profile });
    const look = async () => {
      const { images = [] } = await executor.execute({ projectId }, 'read_highlights', {
        pictures: true,
      });
      return images.map(({ imagePath }) => hasInk(imagePath, 0.5, 'blue'));
    };
    expect(await look()).toEqual([true]);
    await erase(stroke);
    expect(await look()).not.toContain(true);
  });
});

describe('a message', () => {
  /** Asks about a passage, draws more on it and asks again. */
  const askTwice = async () => {
    const [crop, chat] = [await highlight(), newChat()];
    await draw(line(0.48));
    await attach(crop, chat);
    const first = await send(chat);
    await draw(line(0.52, 'red'));
    await attach(crop, chat);
    const second = await send(chat, 'And now?');
    return { crop, chat, first, second };
  };

  it('keeps the picture it was sent with', async () => {
    const { crop, chat, first, second } = await askTwice();
    const [before, after] = turns.map(({ attachments }) => attachments[0]!.imagePath!);
    expect([hasInk(before!, 0.3, 'blue'), hasInk(before!, 0.7, 'red')]).toEqual([true, false]);
    expect([hasInk(after!, 0.3, 'blue'), hasInk(after!, 0.7, 'red')]).toEqual([true, true]);
    expect(first.pictures[crop.id]).toBe(basename(before!));
    expect(second.pictures[crop.id]).toBe(basename(after!));
    const saved = server.db.listMessages(chat).filter(({ role }) => role === 'user');
    expect(saved.map(({ pictures }) => pictures)).toEqual([first.pictures, second.pictures]);

    const get = async (query: string) => {
      const url = `${server.httpUrl}/crops/${crop.id}.png?token=${server.sessionToken}${query}`;
      return Buffer.from(await (await fetch(url)).arrayBuffer());
    };
    expect(await get(`&message=${first.id}`)).toEqual(readFileSync(before!));
    expect(await get(`&message=${second.id}`)).toEqual(readFileSync(after!));
    expect(await get('')).toEqual(readFileSync(after!));
  });

  it('says that a passage went as text, also when it has a picture since', async () => {
    const [crop, chat] = [await highlight(), newChat()];
    await attach(crop, chat);
    const first = await send(chat);
    expect(first.pictures).toEqual({ [crop.id]: null });
    await draw(line(0.5));
    await attach(crop, chat);
    await send(chat);
    expect(server.db.listMessages(chat)[0]!.pictures).toEqual({ [crop.id]: null });
  });

  it('goes to the tutor again with the picture of the time, beside the newer one', async () => {
    const { chat } = await askTwice();
    await send(chat, 'Thanks.');
    const [before, after] = turns.map(({ attachments }) => attachments[0]?.imagePath);
    const { history, fallbackAttachments } = turns[2]!;
    const inHistory = history.flatMap(({ attachments = [] }) => attachments);
    expect(inHistory.map(({ imagePath }) => imagePath)).toEqual([before, after]);
    // Whoever sends each only once must not take the two for one.
    expect(new Set(inHistory.map(({ id }) => id)).size).toBe(2);
    expect(fallbackAttachments!.map(({ imagePath }) => imagePath)).toEqual([before, after]);
  });

  it('goes out the same when it is sent again', async () => {
    const { crop, chat, first } = await askTwice();
    await callRpc(server, 'threads.editMessage', {
      threadId: chat,
      messageId: first.id,
      content: 'Why is that?',
      providerId: 'opencode',
    });
    await waitUntil(() => turns.length === 3);
    const [before, , again] = turns.map(({ attachments }) => attachments[0]!.imagePath);
    expect(again).toBe(before);
    const [message] = server.db.listMessages(chat);
    expect(message).toMatchObject({ captureIds: [crop.id], pictures: first.pictures });
  });

  it('takes its pictures along when its file is deleted', async () => {
    const { chat } = await askTwice();
    const paths = turns.map(({ attachments }) => attachments[0]!.imagePath!);
    expect(paths.map((path) => existsSync(path))).toEqual([true, true]);
    server.library.deleteResource(resourceId);
    expect(paths.map((path) => existsSync(path))).toEqual([false, false]);
    expect(server.db.listMessages(chat)).toHaveLength(4);
  });
});

it('tells the tutor that the page on screen was drawn on', async () => {
  const chat = newChat();
  const ask = async (pageNum: number) => {
    await callRpc(server, 'threads.sendMessage', {
      threadId: chat,
      content: 'Is this right?',
      providerId: 'opencode',
      activeView: { kind: 'pdf', resourceId, pageNum },
    });
    await waitUntil(() => server.db.listMessages(chat).at(-1)?.role === 'assistant');
    return turns.at(-1)!.prompt;
  };
  await draw(line(0.5));
  expect(await ask(1)).toContain('The learner drew on this page');
  // In a chat about a passage the page needs no line of its own, but the ink on it does.
  const { thread } = await server.library.createCapture({
    projectId,
    resourceId,
    pageNum: 1,
    spot: { in: 'page', bbox: { ...PASSAGE, y: 0.1 }, boxes: [{ ...PASSAGE, y: 0.1 }] },
    captureKind: 'text_highlight',
    extractedText: 'What is a cell?',
    dpi: 72,
    createNewThread: true,
  });
  await callRpc(server, 'threads.sendMessage', {
    threadId: thread!.id,
    content: 'Is my answer right?',
    providerId: 'opencode',
    activeView: { kind: 'pdf', resourceId, pageNum: 1 },
  });
  await waitUntil(() => turns.at(-1)!.threadId === thread!.id);
  expect(turns.at(-1)!.prompt).toContain('The learner drew on this page');
  expect(await ask(2)).not.toContain('drew on this page');
});
