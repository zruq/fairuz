import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AssessmentPayloadSchema, attachmentLink, type ThreadMessage } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { exportProjectMarkdown } from './resources/export-service.ts';
import { encodeRgbaToPng } from './pdf/png-encoder.ts';
import { ProviderManager } from './providers/manager.ts';
import type {
  ProviderAdapter,
  ProviderTurnRequest,
  ProviderTurnResult,
} from './providers/types.ts';
import { closedAfterTest, removeTestDir } from './test-support.ts';

const TINY_PNG = await encodeRgbaToPng(new Uint8Array(4 * 4 * 4).fill(180), 4, 4);

function createSafeTestDir(prefix: string): string {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, prefix));
}

type Mode = 'reply' | 'hold' | 'fail_start';

/** A CLI-like adapter that records each request and replies, holds, or refuses to start. */
function createScriptedAdapter() {
  const requests: ProviderTurnRequest[] = [];
  const held: Array<(result: ProviderTurnResult) => void> = [];
  const state: { mode: Mode } = { mode: 'reply' };
  const adapter: ProviderAdapter = {
    id: 'antigravity_cli',
    displayName: 'Scripted CLI (test)',
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: true,
      mcp: false,
      modelSelection: true,
      permissionModes: ['default'],
    },
    probe: () =>
      Promise.resolve({
        providerId: 'antigravity_cli',
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    startTurn: (req, callbacks) => {
      requests.push(req);
      if (state.mode === 'fail_start') return Promise.reject(new Error('CLI would not start'));
      callbacks.onSessionId?.(`sess_${requests.length}`);
      if (state.mode === 'hold') {
        const done = new Promise<ProviderTurnResult>((resolveDone) => held.push(resolveDone));
        return Promise.resolve({
          turnId: req.turnId,
          done,
          cancel: () => {
            for (const release of held.splice(0)) {
              release({ finalText: '', stopReason: 'cancelled' });
            }
            return Promise.resolve();
          },
        });
      }
      return Promise.resolve({
        turnId: req.turnId,
        done: Promise.resolve({ finalText: `Reply ${requests.length}`, stopReason: 'end_turn' }),
        cancel: () => Promise.resolve(),
      });
    },
  };
  return { adapter, requests, state };
}

function setup(prefix: string, dirs: string[]) {
  const dir = createSafeTestDir(prefix);
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const project = db.createProject({ name: 'Restart' });
  const resource = db.insertResource({
    projectId: project.id,
    title: 'Linear Algebra.pdf',
    sha256: 'sha_restart',
    filePath: join(dir, 'la.pdf'),
    captureProfile: 'vision_first',
    pageCount: 4,
    toc: [],
  });
  const thread = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'Eigenvalues',
    resourceId: null,
    pageNum: null,
    pinned: false,
    ai: { providerId: 'antigravity_cli', model: null, effort: null },
  });
  const png = join(dir, 'tiny.png');
  writeFileSync(png, TINY_PNG);
  const addCrop = (id: string) =>
    db.insertCrop({
      id,
      projectId: project.id,
      resourceId: resource.id,
      threadId: thread.id,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.4, height: 0.2 }, boxes: [] },
      dpi: 216,
      captureKind: 'crop',
      imagePath: png,
      extractedText: `text of ${id}`,
    });
  const addDrawing = () =>
    db.insertDrawing({
      projectId: project.id,
      kind: 'ink',
      mimeType: 'image/png',
      imagePath: png,
      width: 4,
      height: 4,
    });

  const scripted = createScriptedAdapter();
  const saved: ThreadMessage[] = [];
  const updated: string[] = [];
  const waiters: Array<() => void> = [];
  const manager = new ProviderManager({
    db,
    paths,
    coalesceMs: 0,
    adapterOverrides: { antigravity_cli: scripted.adapter },
    emitProviderEvent: () => undefined,
    emitMessageSaved: (_threadId, message) => {
      saved.push(message);
      if (message.role === 'assistant') for (const wake of waiters.splice(0)) wake();
    },
    emitThreadUpdated: (threadId) => updated.push(threadId),
  });
  const nextReply = () => new Promise<void>((resolveReply) => waiters.push(resolveReply));
  const send = async (content: string, extra: { captureIds?: string[]; drawingIds?: string[] }) => {
    const reply = nextReply();
    const sent = await manager.sendMessage({
      threadId: thread.id,
      content,
      providerId: 'antigravity_cli',
      captureIds: extra.captureIds ?? [],
      drawingIds: extra.drawingIds,
    });
    await reply;
    return sent;
  };
  return {
    db,
    project,
    thread,
    manager,
    scripted,
    saved,
    updated,
    nextReply,
    send,
    addCrop,
    addDrawing,
  };
}

describe('Chat retry, edit & resend, and regenerate', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) {
      const dir = dirs.pop();
      if (dir) removeTestDir(dir);
    }
  });

  it('tells the model which attachment stands where in the sentence', async () => {
    const t = setup('restart-places-', dirs);
    t.addCrop('crop_a');
    const drawing = t.addDrawing();
    const content = `Is [p. 1](fairuz-attachment:capture/crop_a) what I drew in [Sketch](fairuz-attachment:drawing/${drawing.id})?`;
    const sent = await t.send(content, { drawingIds: [drawing.id] });
    // The chat keeps the places; the model gets the names its attachments come under.
    expect(sent.userMessage.content).toBe(content);
    const request = t.scripted.requests.at(-1)!;
    const names = request.attachments.map((a) => a.name);
    expect(names).toEqual([
      expect.stringContaining('(cropId=crop_a)'),
      `the attached sketch (drawingId=${drawing.id})`,
    ]);
    expect(request.prompt).toContain(`Is [${names[0]}] what I drew in [${names[1]}]?`);

    await t.send(`[Sketch](fairuz-attachment:drawing/${drawing.id})`, { drawingIds: [drawing.id] });
    const next = t.scripted.requests.at(-1)!;
    expect(next.prompt).toContain('attached this without writing a question');
    expect(next.history[0]?.content).toContain(`Is [${names[0]}] what`);
    await t.manager.shutdown();
  });

  it('leaves a capture that belongs to another message waiting', async () => {
    const t = setup('restart-held-', dirs);
    t.addCrop('crop_now');
    t.addCrop('crop_later');
    const reply = t.nextReply();
    const sent = await t.manager.sendMessage({
      threadId: t.thread.id,
      content: 'About [p. 1](fairuz-attachment:capture/crop_now)',
      providerId: 'antigravity_cli',
      captureIds: ['crop_now'],
      heldCaptureIds: ['crop_later'],
    });
    await reply;
    expect(sent.userMessage.captureIds).toEqual(['crop_now']);
    expect(t.db.listQueuedCaptureIds(t.thread.id)).toEqual(['crop_later']);
    await t.manager.shutdown();
  });

  it('sends an edited message without the attachments taken out of it', async () => {
    const t = setup('restart-drop-', dirs);
    t.addCrop('crop_a');
    const drawing = t.addDrawing();
    const sent = await t.send('Compare these', { drawingIds: [drawing.id] });
    expect(sent.userMessage.captureIds).toEqual(['crop_a']);

    const reply = t.nextReply();
    const edited = await t.manager.editMessage({
      threadId: t.thread.id,
      messageId: sent.userMessage.id,
      content: 'Explain [p. 1](fairuz-attachment:capture/crop_a)',
      attachments: [{ kind: 'capture', id: 'crop_a' }],
      providerId: 'antigravity_cli',
    });
    await reply;
    expect(edited.userMessage).toMatchObject({ captureIds: ['crop_a'], drawingIds: [] });
    const request = t.scripted.requests.at(-1)!;
    expect(request.attachments.map((a) => a.id)).toEqual(['crop_a']);
    // The session starts over, and must not learn of what was taken out either.
    expect(request.fallbackAttachments?.map((a) => a.id)).toEqual(['crop_a']);
    await t.manager.shutdown();
  });

  it('lets go of the passages taken out of an edited message', async () => {
    const t = setup('restart-let-go-', dirs);
    t.addCrop('crop_before');
    await t.send('What is this?', {});
    // The same again, one that was put on the page for the chat, and a highlight of their own.
    t.db.attachCropToThread('crop_before', t.thread.id);
    const added = t.addCrop('crop_added');
    t.db.insertCrop({ ...added, id: 'crop_own', threadId: null });
    t.db.attachCropToThread('crop_own', t.thread.id);
    const second = await t.send('Compare these', {});
    expect(second.userMessage.captureIds).toEqual(['crop_before', 'crop_added', 'crop_own']);

    const reply = t.nextReply();
    await t.manager.editMessage({
      threadId: t.thread.id,
      messageId: second.userMessage.id,
      content: 'Never mind',
      attachments: [],
      providerId: 'antigravity_cli',
    });
    await reply;
    const { projectId } = t.thread;
    expect(t.db.listCrops({ projectId, threadId: t.thread.id }).map((c) => c.id)).toEqual([
      'crop_before',
    ]);
    expect(t.db.listCrops({ projectId, kind: 'all' }).map((c) => [c.id, c.threadId])).toEqual([
      ['crop_before', t.thread.id],
      ['crop_own', null],
    ]);
    await t.manager.shutdown();
  });

  it('starts a session over with what the messages were sent with, and nothing else', async () => {
    const t = setup('restart-reseed-', dirs);
    t.addCrop('crop_first');
    t.addCrop('crop_text');
    t.db.setThreadCapturePicture(t.thread.id, 'crop_text', false);
    await t.send('First question', {});

    const drawing = t.addDrawing();
    // Saved for this chat, but never sent: an image taken out of the box, and a passage that
    // waits for another message.
    t.addDrawing();
    t.addCrop('crop_waiting');
    const reply = t.nextReply();
    const second = await t.manager.sendMessage({
      threadId: t.thread.id,
      content: 'Second question',
      providerId: 'antigravity_cli',
      captureIds: [],
      heldCaptureIds: ['crop_waiting'],
      drawingIds: [drawing.id],
    });
    await reply;

    const again = t.nextReply();
    await t.manager.regenerateReply({
      threadId: t.thread.id,
      messageId: t.db.listMessages(t.thread.id).at(-1)!.id,
      providerId: 'antigravity_cli',
    });
    await again;
    const request = t.scripted.requests.at(-1)!;
    const sent = (list: typeof request.attachments | undefined) =>
      list?.map((a) => [a.id, a.imagePath !== null]);
    expect(sent(request.attachments)).toEqual([[drawing.id, true]]);
    expect(sent(request.history[0]?.attachments)).toEqual([
      ['crop_first', true],
      ['crop_text', false],
    ]);
    expect(request.history[1]).not.toHaveProperty('attachments');
    expect(sent(request.fallbackAttachments)).toEqual([
      ['crop_first', true],
      ['crop_text', false],
      [drawing.id, true],
    ]);
    expect(second.userMessage.drawingIds).toEqual([drawing.id]);
    await t.manager.shutdown();
  });

  it('does not send what the tutor drew as something the learner attached', async () => {
    const t = setup('restart-plots-', dirs);
    const own = t.addDrawing();
    await t.send('What is this?', { drawingIds: [own.id] });
    const plot = t.addDrawing();
    const drawingIds = [plot.id];
    const message = { threadId: t.thread.id, content: 'A parabola.', drawingIds };
    t.db.insertMessage({ ...message, role: 'assistant' });
    await t.send('And now?', {});
    const request = t.scripted.requests.at(-1)!;
    expect(request.history.map(({ attachments }) => attachments?.map(({ id }) => id))).toEqual([
      [own.id],
      undefined,
      undefined,
    ]);
    expect(request.fallbackAttachments?.map(({ id }) => id)).toEqual([own.id]);
    await t.manager.shutdown();
  });

  it('names a passage by the page printed in the book, as the learner sees it', async () => {
    const t = setup('restart-printed-', dirs);
    t.addCrop('crop_a');
    t.db.savePageLabels(t.db.getCrop('crop_a')!.resourceId, ['63', '64', '65', '66']);
    await t.send('Why does [p. 63](fairuz-attachment:capture/crop_a) hold?', {});
    const request = t.scripted.requests.at(-1)!;
    expect(request.attachments[0]?.name).toContain('p. 1 (printed page number "63")');
    expect(request.prompt).toContain('p. 1 (printed page number "63")');
    await t.manager.shutdown();
  });

  it('gives the tutor the words a message quotes, in their place', async () => {
    const t = setup('restart-quote-', dirs);
    const text = 'every $u_i$ (also here)';
    const link = attachmentLink({ kind: 'quote', id: 'msg_1', text }, '“every”');
    await t.send(`Why is ${link} true?`, {});
    expect(t.scripted.requests.at(-1)!.prompt).toContain(
      `Why is [quoted from a reply of yours: “${text}”] true?`,
    );
    const { projectId } = t.thread;
    const note = t.db.createNotePage({ projectId, title: 'Lagrange' });
    const ofNote = attachmentLink({ kind: 'quote', id: note.id, text }, '“every”');
    await t.send(`Is ${ofNote} right?`, {});
    expect(t.scripted.requests.at(-1)!.prompt).toContain(
      `Is [quoted from the note “Lagrange” (notePageId=${note.id}): “${text}”] right?`,
    );
    expect(exportProjectMarkdown(t.db, '', projectId, false).markdown).toContain(
      `Why is “${text}” true?`,
    );
    await t.manager.shutdown();
  });

  it('retries an unanswered message without saving it twice, re-seeding a fresh CLI session', async () => {
    const t = setup('restart-retry-', dirs);
    const drawing = t.addDrawing();
    t.addCrop('crop_a');
    await t.send('First question', {});
    expect(t.db.getThread(t.thread.id)?.providerSessionId).toBe('sess_1');

    // The second turn fails to produce a reply: the user message stays unanswered.
    t.scripted.state.mode = 'hold';
    const pending = await t.manager.sendMessage({
      threadId: t.thread.id,
      content: 'Second question',
      providerId: 'antigravity_cli',
      captureIds: [],
      drawingIds: [drawing.id],
    });
    expect(await t.manager.cancelTurn(t.thread.id, pending.turnId)).toBe(true);

    t.scripted.state.mode = 'reply';
    const reply = t.nextReply();
    const retried = await t.manager.retryTurn({
      threadId: t.thread.id,
      providerId: 'antigravity_cli',
      model: 'gemini-pro',
    });
    await reply;

    expect(retried.userMessage.id).toBe(pending.userMessage.id);
    expect(retried.turnId).not.toBe(pending.turnId);
    expect(retried.userMessage.turnId).toBe(retried.turnId);
    expect(retried.userMessage.drawingIds).toEqual([drawing.id]);

    const messages = t.db.listMessages(t.thread.id);
    expect(messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'First question'],
      ['assistant', 'Reply 1'],
      ['user', 'Second question'],
      ['assistant', 'Reply 3'],
    ]);

    const request = t.scripted.requests.at(-1)!;
    expect(request.sessionId).toBeNull();
    expect(request.model).toBe('gemini-pro');
    expect(request.prompt).toMatch(/^\[App language: [^\n]*\]\n\nSecond question$/);
    expect(request.history.map((h) => h.content)).toEqual(['First question', 'Reply 1']);
    expect(request.attachments.map((a) => a.id)).toEqual([drawing.id]);
    expect(t.db.getThread(t.thread.id)?.providerSessionId).toBe('sess_3');
    expect(t.updated).toEqual([t.thread.id]);
    // The re-run message is not announced as a new message.
    expect(t.saved.filter((m) => m.role === 'user')).toHaveLength(2);

    await t.manager.shutdown();
  });

  it('refuses to retry when the last message already has a reply', async () => {
    const t = setup('restart-retry-none-', dirs);
    await t.send('Question', {});
    await expect(
      t.manager.retryTurn({ threadId: t.thread.id, providerId: 'antigravity_cli' }),
    ).rejects.toThrow(/no unanswered message/i);
    await t.manager.shutdown();
  });

  it('sends a passage without the picture the learner took off, and again when edited', async () => {
    const t = setup('restart-picture-', dirs);
    t.addCrop('crop_kept');
    t.addCrop('crop_text');
    t.db.setThreadCapturePicture(t.thread.id, 'crop_text', false);
    const sent = () =>
      t.scripted.requests.at(-1)!.attachments.map((a) => [a.id, a.imagePath !== null]);
    const expected = [
      ['crop_kept', true],
      ['crop_text', false],
    ];

    await t.send('Why?', {});
    expect(sent()).toEqual(expected);

    const reply = t.nextReply();
    await t.manager.editMessage({
      threadId: t.thread.id,
      messageId: t.db.listMessages(t.thread.id)[0]!.id,
      content: 'Why does it hold?',
      providerId: 'antigravity_cli',
    });
    await reply;
    expect(t.scripted.requests).toHaveLength(2);
    expect(sent()).toEqual(expected);
  });

  it('edits a message, drops the later ones, keeps its attachments, and re-queues later captures', async () => {
    const t = setup('restart-edit-', dirs);
    t.addCrop('crop_first');
    await t.send('What is an eigenvalue?', {});
    const firstUser = t.db.listMessages(t.thread.id)[0]!;
    expect(firstUser.captureIds).toEqual(['crop_first']);

    t.addCrop('crop_later');
    await t.send('And eigenvectors?', { captureIds: ['crop_later'] });
    expect(t.db.listQueuedCaptureIds(t.thread.id)).toEqual([]);
    const artifact = t.db.saveArtifact({
      projectId: t.project.id,
      primitive: 'assessment',
      title: 'Saved quiz',
      payload: AssessmentPayloadSchema.parse({ items: [] }),
    });

    const reply = t.nextReply();
    const edited = await t.manager.editMessage({
      threadId: t.thread.id,
      messageId: firstUser.id,
      content: '  What is an eigenvalue, intuitively?  ',
      providerId: 'antigravity_cli',
    });
    await reply;

    expect(edited.userMessage.id).toBe(firstUser.id);
    expect(edited.userMessage.content).toBe('What is an eigenvalue, intuitively?');
    expect(edited.userMessage.captureIds).toEqual(['crop_first']);
    const messages = t.db.listMessages(t.thread.id);
    expect(messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'What is an eigenvalue, intuitively?'],
      ['assistant', 'Reply 3'],
    ]);

    const request = t.scripted.requests.at(-1)!;
    expect(request.history).toEqual([]);
    expect(request.sessionId).toBeNull();
    expect(request.attachments.map((a) => a.id)).toEqual(['crop_first']);

    // Nothing the discarded turn used is deleted; its capture waits in the composer again.
    expect(t.db.getCrop('crop_later')).not.toBeNull();
    expect(t.db.listQueuedCaptureIds(t.thread.id)).toEqual(['crop_later']);
    expect(t.db.getArtifact(artifact.id)).not.toBeNull();

    await t.manager.shutdown();
  });

  it('regenerates only the latest reply, against the question before it', async () => {
    const t = setup('restart-regen-', dirs);
    await t.send('Q1', {});
    await t.send('Q2', {});
    const messages = t.db.listMessages(t.thread.id);
    const [, firstReply, secondQuestion, lastReply] = messages;

    await expect(
      t.manager.regenerateReply({
        threadId: t.thread.id,
        messageId: firstReply!.id,
        providerId: 'antigravity_cli',
      }),
    ).rejects.toThrow(/latest reply/i);
    await expect(
      t.manager.regenerateReply({
        threadId: t.thread.id,
        messageId: secondQuestion!.id,
        providerId: 'antigravity_cli',
      }),
    ).rejects.toThrow(/tutor reply/i);

    const reply = t.nextReply();
    const regenerated = await t.manager.regenerateReply({
      threadId: t.thread.id,
      messageId: lastReply!.id,
      providerId: 'antigravity_cli',
    });
    await reply;

    expect(regenerated.userMessage.id).toBe(secondQuestion!.id);
    const after = t.db.listMessages(t.thread.id);
    expect(after.map((m) => m.content)).toEqual(['Q1', 'Reply 1', 'Q2', 'Reply 3']);
    expect(after.some((m) => m.id === lastReply!.id)).toBe(false);
    expect(t.scripted.requests.at(-1)?.history.map((h) => h.content)).toEqual(['Q1', 'Reply 1']);

    await t.manager.shutdown();
  });

  it('refuses to rewrite a chat while a reply is still being written', async () => {
    const t = setup('restart-busy-', dirs);
    t.scripted.state.mode = 'hold';
    const pending = await t.manager.sendMessage({
      threadId: t.thread.id,
      content: 'Long question',
      providerId: 'antigravity_cli',
      captureIds: [],
    });

    await expect(
      t.manager.retryTurn({ threadId: t.thread.id, providerId: 'antigravity_cli' }),
    ).rejects.toThrow(/still replying/i);
    await expect(
      t.manager.editMessage({
        threadId: t.thread.id,
        messageId: pending.userMessage.id,
        content: 'Shorter question',
        providerId: 'antigravity_cli',
      }),
    ).rejects.toThrow(/still replying/i);
    expect(t.db.listMessages(t.thread.id).map((m) => m.content)).toEqual(['Long question']);

    // Once stopped, the retry waits for the turn to wind down instead of failing.
    await t.manager.cancelTurn(t.thread.id, pending.turnId);
    t.scripted.state.mode = 'reply';
    const reply = t.nextReply();
    await t.manager.retryTurn({ threadId: t.thread.id, providerId: 'antigravity_cli' });
    await reply;
    expect(t.db.listMessages(t.thread.id).map((m) => m.role)).toEqual(['user', 'assistant']);

    await t.manager.shutdown();
  });

  it('leaves the chat untouched when the provider cannot start the re-run', async () => {
    const t = setup('restart-fail-', dirs);
    await t.send('Q1', {});
    await t.send('Q2', {});
    const before = t.db.listMessages(t.thread.id);
    const sessionBefore = t.db.getThread(t.thread.id)?.providerSessionId;

    t.scripted.state.mode = 'fail_start';
    await expect(
      t.manager.editMessage({
        threadId: t.thread.id,
        messageId: before[0]!.id,
        content: 'Rewritten',
        providerId: 'antigravity_cli',
      }),
    ).rejects.toThrow(/would not start/);

    expect(t.db.listMessages(t.thread.id)).toEqual(before);
    expect(t.db.getThread(t.thread.id)?.providerSessionId).toBe(sessionBefore);
    expect(t.updated).toEqual([]);

    // A later attempt is not blocked by the failed one.
    t.scripted.state.mode = 'reply';
    const reply = t.nextReply();
    await t.manager.editMessage({
      threadId: t.thread.id,
      messageId: before[0]!.id,
      content: 'Rewritten',
      providerId: 'antigravity_cli',
    });
    await reply;
    expect(t.db.listMessages(t.thread.id).map((m) => m.content)).toEqual(['Rewritten', 'Reply 4']);

    await t.manager.shutdown();
  });

  it('only edits learner messages', async () => {
    const t = setup('restart-edit-role-', dirs);
    await t.send('Q1', {});
    const reply = t.db.listMessages(t.thread.id)[1]!;
    await expect(
      t.manager.editMessage({
        threadId: t.thread.id,
        messageId: reply.id,
        content: 'Hijacked reply',
        providerId: 'antigravity_cli',
      }),
    ).rejects.toThrow(/your own messages/i);
    await t.manager.shutdown();
  });
});

describe('FairuzDatabase.rewindThreadToMessage', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) {
      const dir = dirs.pop();
      if (dir) removeTestDir(dir);
    }
  });

  it('keeps a capture sent with a kept message out of the composer', () => {
    const t = setup('rewind-db-', dirs);
    t.addCrop('crop_shared');
    t.db.unqueueCaptures(t.thread.id, ['crop_shared']);
    const kept = t.db.insertMessage({
      threadId: t.thread.id,
      role: 'user',
      content: 'Kept',
      captureIds: ['crop_shared'],
    });
    t.db.insertMessage({ threadId: t.thread.id, role: 'assistant', content: 'Answer' });
    t.db.insertMessage({
      threadId: t.thread.id,
      role: 'user',
      content: 'Dropped',
      captureIds: ['crop_shared'],
    });
    t.db.updateThread(t.thread.id, {
      providerSessionId: 'sess_old',
      providerId: 'antigravity_cli',
    });

    const { message, removedMessageIds } = t.db.rewindThreadToMessage({
      threadId: t.thread.id,
      messageId: kept.id,
      turnId: 'turn_new',
    });

    expect(message.content).toBe('Kept');
    expect(message.turnId).toBe('turn_new');
    expect(removedMessageIds).toHaveLength(2);
    expect(t.db.listMessages(t.thread.id).map((m) => m.id)).toEqual([kept.id]);
    expect(t.db.listQueuedCaptureIds(t.thread.id)).toEqual([]);
    expect(t.db.getThread(t.thread.id)?.providerSessionId).toBeNull();
  });

  it('rolls back when the message is not a learner message', () => {
    const t = setup('rewind-db-role-', dirs);
    t.db.insertMessage({ threadId: t.thread.id, role: 'user', content: 'Q' });
    const answer = t.db.insertMessage({ threadId: t.thread.id, role: 'assistant', content: 'A' });
    expect(() =>
      t.db.rewindThreadToMessage({
        threadId: t.thread.id,
        messageId: answer.id,
        turnId: 'turn_x',
      }),
    ).toThrow(/learner message/);
    expect(t.db.listMessages(t.thread.id)).toHaveLength(2);
  });
});
