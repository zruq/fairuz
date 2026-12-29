import { RpcEventEnvelopeSchema } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import WebSocket from 'ws';
import { RepeatedFailures } from './mcp/repeated-failures.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import type { ProviderAdapter } from './providers/types.ts';
import { callStudyTool, standInAdapter } from './testing/stand-in.ts';

/** With a clock that goes on by so much at each failure: a model takes seconds to try again. */
function guard(stepMs = 5_000) {
  let clock = 0;
  return new RepeatedFailures(() => (clock += stepMs));
}

describe('calls that fail again and again', () => {
  /** One after another, each after the answer to the one before. */
  const fail = (failures: RepeatedFailures, error: string, tool = 'save_quiz') =>
    failures.failed(tool, error, failures.begins());

  it('are told to the model the third time, and are over the sixth', () => {
    const failures = guard();
    const said = Array.from({ length: 7 }, () => fail(failures, 'no items'));
    expect(said.map(({ advice }) => advice?.includes('failed'))).toEqual([
      undefined,
      undefined,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(said.map(({ isLast }) => isLast)).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
      false,
    ]);
  });

  it('are counted by what went wrong: putting one thing right after the other is no loop', () => {
    const failures = guard();
    for (let i = 0; i < 9; i++) expect(fail(failures, `question ${i}`)).toEqual({ isLast: false });
    // Two that take turns are one.
    const both = Array.from({ length: 6 }, () => [fail(failures, 'a'), fail(failures, 'b')]);
    expect(both.at(-1)!.map(({ isLast }) => isLast)).toEqual([true, true]);
  });

  it('are forgotten once it worked, for that tool only', () => {
    const failures = guard();
    for (let i = 0; i < 5; i++) {
      fail(failures, 'gone', 'read_note');
      fail(failures, 'no items');
    }
    failures.begins();
    failures.worked('save_quiz');
    expect(fail(failures, 'no items')).toEqual({ isLast: false });
    expect(fail(failures, 'gone', 'read_note').isLast).toBe(true);
  });

  it('are no loop when an app makes them one after another, before the model gets to read', () => {
    // Pages past the reading limit: many in one message, each answered in a moment.
    let clock = 0;
    const failures = new RepeatedFailures(() => clock);
    const tries = (count: number, everyMs: number) =>
      Array.from({ length: count }, () => {
        clock += everyMs;
        return fail(failures, 'read enough').isLast;
      });
    expect(tries(12, 400)).not.toContain(true);
    // It may still try once more after that, and be told that it won't help.
    expect(tries(1, 60_000)).toEqual([false]);
    expect(fail(failures, 'read enough').advice).toContain('failed 3 times');
    // One that goes on and on is over all the same, and only once.
    expect(tries(60, 500).filter(Boolean)).toHaveLength(1);

    // Nor when each of them takes long to fail, such as a plugin that nobody answers for.
    const slow = new RepeatedFailures(() => clock);
    for (let i = 0; i < 9; i++) {
      const begun = slow.begins();
      clock += 5_000;
      expect(slow.failed('flashcards_add', 'no window', begun)).toEqual({ isLast: false });
      clock += 20;
    }
    // Nor for what another tool does between them.
    const between = new RepeatedFailures(() => clock);
    for (let i = 0; i < 9; i++) {
      expect(fail(between, 'read enough').isLast).toBe(false);
      between.begins();
      clock += 5_000;
      between.worked('run_python_sandbox');
    }
  });

  it('are one when they were sent at once', () => {
    const failures = guard();
    const begun = Array.from({ length: 8 }, () => failures.begins());
    const said = begun.map((at) => failures.failed('read_pdf_page', 'no such file', at));
    expect(said).toEqual(begun.map(() => ({ isLast: false })));
  });
});

describe('calls that an app turns down itself', () => {
  const told = (failures: RepeatedFailures, callId: string, error = '- items: Missing key') => {
    failures.heard({ callId });
    return failures.heard({ callId, failed: { toolName: 'save_quiz', error } });
  };

  it('are over the sixth time as well', () => {
    const failures = guard();
    const said = Array.from({ length: 6 }, (_, i) => told(failures, `c${i}`));
    expect(said).toEqual([false, false, false, false, false, true]);
  });

  it('count with the time it took to write them: they never ran', () => {
    let clock = 0;
    const failures = new RepeatedFailures(() => clock);
    const said = Array.from({ length: 6 }, (_, i) => {
      clock += 500;
      failures.heard({ callId: `c${i}` });
      clock += 10_000;
      const failed = { toolName: 'save_quiz', error: 'Missing key' };
      return failures.heard({ callId: `c${i}`, failed });
    });
    expect(said).toEqual([false, false, false, false, false, true]);
  });

  it('are not counted twice when they were answered here', () => {
    const failures = guard();
    for (let i = 0; i < 5; i++) {
      failures.heard({ callId: `c${i}` });
      failures.failed('save_quiz', 'no items', failures.begins());
      const failed = { toolName: 'save_quiz', error: '{"error":"no items"}' };
      expect(failures.heard({ callId: `c${i}`, failed })).toBe(false);
    }
    expect(failures.failed('save_quiz', 'no items', failures.begins()).isLast).toBe(true);
  });

  it('are one when they were sent at once', () => {
    const failures = guard();
    const ids = Array.from({ length: 8 }, (_, i) => `c${i}`);
    for (const callId of ids) failures.heard({ callId });
    const failed = { toolName: 'save_quiz', error: '- items: Missing key' };
    expect(ids.map((callId) => failures.heard({ callId, failed })).includes(true)).toBe(false);
    for (let i = 0; i < 4; i++) expect(told(failures, `d${i}`)).toBe(false);
    expect(told(failures, 'last')).toBe(true);
  });
});

describe('a reply that is stuck', () => {
  const servers: RunningFairuzServer[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const server of servers.splice(0)) await server.close();
  });

  /** A chat with this tutor, the errors and replies its window was told of, and a question in it. */
  async function chatWith(adapter: ProviderAdapter) {
    const server = await createFairuzServer({
      dbPath: ':memory:',
      watchSkills: false,
      coalesceMs: 0,
      adapterOverrides: { opencode: adapter },
    });
    servers.push(server);
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 5_000));
    const notices: Array<string | undefined> = [];
    const replies: string[] = [];
    const ws = new WebSocket(`${server.wsUrl}?token=${server.sessionToken}`);
    ws.on('message', (data) => {
      const { event } = RpcEventEnvelopeSchema.parse(JSON.parse((data as Buffer).toString()));
      if (event.kind === 'thread.message_saved') replies.push(event.message.content);
      if (event.kind !== 'provider.event' || event.event.kind !== 'turn.error') return;
      notices.push(event.event.notice?.code);
    });
    await new Promise((done) => ws.once('open', done));
    const { id: projectId } = server.db.createProject({ name: 'Algebra' });
    const { id: threadId } = server.db.createThread({
      projectId,
      scope: 'project',
      title: 'Quiz',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const ask = () =>
      server.providers.sendMessage({
        threadId,
        content: 'Quiz me',
        providerId: 'opencode',
        captureIds: [],
      });
    return { server, notices, replies, projectId, threadId, ask };
  }

  it('ends, keeps what it saved, and says why', async () => {
    const outputs: Array<{ advice?: string }> = [];
    const adapter = standInAdapter(async (request, signal) => {
      const item = { id: 'q1', kind: 'short_answer', prompt: 'What is a trace?' };
      await callStudyTool(request, 'save_quiz', { title: 'Matrices', items: [item] });
      // As a model did it, 34 times and more.
      while (!signal.aborted) {
        const { output } = await callStudyTool(request, 'save_quiz', { title: 'Traces' });
        outputs.push(output as { advice?: string });
      }
      return '';
    });
    const { server, notices, projectId, threadId, ask } = await chatWith(adapter);
    await ask();
    await expect.poll(() => notices.at(-1)).toBe('turn_kept_failing');
    await expect.poll(() => server.providers.isBusy()).toBe(false);

    expect(outputs[1]!.advice).toBeUndefined();
    expect(outputs[2]!.advice).toContain('save_quiz has failed 3 times');
    // The stop reaches the model a moment after the sixth answer.
    expect(outputs.length).toBeGreaterThanOrEqual(6);
    expect(outputs.length).toBeLessThan(10);
    const [quiz] = server.db.listArtifacts({ projectId });
    expect(server.db.listMessages(threadId).at(-1)).toMatchObject({
      role: 'assistant',
      stopReason: 'cancelled',
      artifactIds: [quiz!.id],
    });
  });

  it('says nothing of it to a learner who had stopped it already', async () => {
    let tell = (): void => {};
    const quiet = standInAdapter(() => '');
    const adapter: ProviderAdapter = {
      ...quiet,
      startTurn: ({ turnId }, { onToldCall }) => {
        let end!: (result: { finalText: string; stopReason: string }) => void;
        let calls = 0;
        tell = () => {
          const callId = `c${calls++}`;
          onToldCall!({ callId });
          onToldCall!({ callId, failed: { toolName: 'save_quiz', error: 'Missing key' } });
        };
        return Promise.resolve({
          turnId,
          done: new Promise((resolve) => (end = resolve)),
          cancel: () => {
            // The one it was at when they stopped it.
            tell();
            end({ finalText: 'I will', stopReason: 'cancelled' });
            return Promise.resolve();
          },
        });
      },
    };
    const { server, notices, replies, threadId, ask } = await chatWith(adapter);
    const { turnId } = await ask();
    for (let i = 0; i < 5; i++) tell();
    await server.providers.cancelTurn(threadId, turnId);
    // It would have been told why before it is told of the reply.
    await expect.poll(() => replies.at(-1)).toBe('I will');
    expect(notices).toEqual([]);
  });
});
