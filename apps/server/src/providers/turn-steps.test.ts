import {
  type ProviderEvent,
  parseSandboxOutput,
  picturesDrawn,
  questionsAsked,
  recipesGot,
} from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { baseToolName, TurnStepRecorder } from './turn-steps.ts';

const base = {
  providerId: 'opencode',
  sessionId: 's1',
  turnId: 't1',
  at: '2026-12-20T00:00:00.000Z',
};

function event(e: Record<string, unknown>): ProviderEvent {
  return { ...base, ...e } as unknown as ProviderEvent;
}

describe('TurnStepRecorder', () => {
  it('strips MCP prefixes', () => {
    expect(baseToolName('mcp__fairuz__read_pdf_page')).toBe('read_pdf_page');
    expect(baseToolName('read_pdf_page')).toBe('read_pdf_page');
  });

  it('records calls with results, keeping output only for sandbox checks', () => {
    const rec = new TurnStepRecorder();
    rec.push(
      event({
        kind: 'tool.call',
        callId: 'a',
        toolName: 'mcp__fairuz__read_pdf_page',
        input: { pageNum: 89 },
      }),
    );
    rec.push(
      event({ kind: 'tool.result', callId: 'a', output: { text: 'page text' }, isError: false }),
    );
    rec.push(
      event({
        kind: 'tool.call',
        callId: 'b',
        toolName: 'run_python_sandbox',
        input: { code: 'print(1)' },
      }),
    );
    rec.push(event({ kind: 'tool.result', callId: 'b', output: { stdout: '1' }, isError: true }));
    expect(rec.list()).toEqual([
      { toolName: 'read_pdf_page', input: { pageNum: 89 }, isError: false },
      {
        toolName: 'run_python_sandbox',
        input: { code: 'print(1)' },
        isError: true,
        output: { stdout: '1' },
      },
    ]);
  });

  it('has a drawing in the last step that drew it, and in none once it is taken back', () => {
    const rec = new TurnStepRecorder();
    const drawn = (callId: string, output: object) => {
      rec.push(event({ kind: 'tool.call', callId, toolName: 'draw_on_page', input: {} }));
      rec.push(event({ kind: 'tool.result', callId, output, isError: false }));
      return rec.list().map(({ drew }) => drew?.drawingId ?? null);
    };
    const drew = (drawingId: string) => ({
      drew: { resourceId: 'book', pageNum: 1, drawingId, numbers: [] },
    });
    expect(drawn('a', drew('one'))).toEqual(['one']);
    expect(drawn('b', drew('one'))).toEqual([null, 'one']);
    expect(drawn('c', drew('two'))).toEqual([null, 'one', 'two']);
    expect(drawn('d', { takenBack: 'one' })).toEqual([null, null, 'two', null]);
  });

  it('leaves out a reaction, but not a later call with the same id', () => {
    const rec = new TurnStepRecorder();
    const call = (toolName: string) =>
      event({ kind: 'tool.call', callId: 'a', toolName, input: {} });
    const result = event({ kind: 'tool.result', callId: 'a', output: {}, isError: true });
    expect(rec.isReaction(call('mcp__fairuz__show_reaction'))).toBe(true);
    expect(rec.isReaction(result)).toBe(true);
    expect(rec.isReaction(call('read_pdf_page'))).toBe(false);
    expect(rec.isReaction(result)).toBe(false);
  });

  it('keeps what a reply marked, unless the tool failed', () => {
    const rec = new TurnStepRecorder();
    const output = { resourceId: 'r1', marked: [{ cropId: 'c1', pageNum: 3 }] };
    for (const [callId, isError] of [
      ['a', false],
      ['b', true],
    ] as const) {
      const toolName = 'mcp__fairuz__mark_passages';
      rec.push(event({ kind: 'tool.call', callId, toolName, input: { resourceId: 'r1' } }));
      rec.push(event({ kind: 'tool.result', callId, output, isError }));
    }
    expect(rec.list().map(({ marked }) => marked)).toEqual([
      { resourceId: 'r1', cropIds: ['c1'] },
      undefined,
    ]);
  });

  it('keeps what a very long reply said at passages, for the row under it', () => {
    const rec = new TurnStepRecorder();
    for (let i = 0; i < 60; i++) {
      rec.push(event({ kind: 'tool.call', callId: `r${i}`, toolName: 'read_pdf_page', input: {} }));
    }
    rec.push(event({ kind: 'tool.call', callId: 'c', toolName: 'comment_on_passages', input: {} }));
    const output = { resourceId: 'r1', commented: [{ cropId: 'c1', pageNum: 3 }] };
    rec.push(event({ kind: 'tool.result', callId: 'c', output, isError: false }));
    expect(rec.list().at(-1)?.marked).toEqual({ resourceId: 'r1', cropIds: ['c1'] });
  });

  it('shortens long strings', () => {
    const rec = new TurnStepRecorder();
    rec.push(
      event({
        kind: 'tool.call',
        callId: 'a',
        toolName: 'search_pages',
        input: { query: 'x'.repeat(5000) },
      }),
    );
    const query = (rec.list()[0]!.input as { query: string }).query;
    expect(query.length).toBe(2001);
  });

  it('keeps a long CLI sandbox result readable, so a failed check still reads as failed', () => {
    const rec = new TurnStepRecorder();
    rec.push(
      event({ kind: 'tool.call', callId: 'c', toolName: 'mcp__fairuz__run_python_sandbox' }),
    );
    const result = {
      claim: 'The sum is 10',
      code: `${'x = 1\n'.repeat(400)}assert x == 10`,
      stdout: 'y'.repeat(3000),
      stderr: 'AssertionError',
      passed: false,
      timedOut: false,
      durationMs: 12,
    };
    rec.push(
      event({
        kind: 'tool.result',
        callId: 'c',
        output: { content: [{ type: 'text', text: JSON.stringify(result) }] },
        isError: false,
      }),
    );
    const check = parseSandboxOutput(rec.list()[0]!.output);
    expect(check).toMatchObject({ claim: 'The sum is 10', passed: false });
    expect(check!.stdout.length).toBe(2001);
  });

  it('records what each step worked on, from its input or its result', () => {
    const rec = new TurnStepRecorder();
    rec.push(
      event({
        kind: 'tool.call',
        callId: 'a',
        toolName: 'mcp__fairuz__read_pdf_page',
        input: { resourceId: 'res1', pageNum: 7 },
      }),
    );
    rec.push(event({ kind: 'tool.call', callId: 'b', toolName: 'whiteboards_draw', input: {} }));
    // CLI providers send the result as MCP text content.
    rec.push(
      event({
        kind: 'tool.result',
        callId: 'b',
        output: {
          content: [
            { type: 'text', text: JSON.stringify({ item: { id: 'wb1', plugin: 'whiteboards' } }) },
          ],
        },
        isError: false,
      }),
    );
    rec.push(
      event({ kind: 'tool.call', callId: 'c', toolName: 'read_note', input: { notePageId: 'n1' } }),
    );
    rec.push(event({ kind: 'tool.result', callId: 'c', output: 'nope', isError: true }));
    expect(rec.list().map((s) => s.target)).toEqual([
      { kind: 'pdf', id: 'res1', page: 7 },
      { kind: 'plugin_item', id: 'wb1' },
      undefined,
    ]);
  });

  it('keeps what a plugin saved in a very long turn, and not what it only looked up', () => {
    const rec = new TurnStepRecorder();
    const use = (callId: string, toolName: string, output: object, isError = false) => {
      rec.push(event({ kind: 'tool.call', callId, toolName, input: {} }));
      rec.push(event({ kind: 'tool.result', callId, output, isError }));
    };
    for (let i = 0; i < 60; i++) use(`${i}`, 'read_pdf_page', {});
    const item = { id: 'pi_1', plugin: 'glossary' };
    use('a', 'mcp__fairuz__glossary_read', { text: 'Terms' });
    use('b', 'mcp__fairuz__read_plugin_item', { item });
    use('c', 'mcp__fairuz__glossary_add', { item }, true);
    use('d', 'mcp__fairuz__glossary_add', { item });
    const steps = rec.list();
    expect(steps).toHaveLength(41);
    expect(steps.at(-1)).toMatchObject({
      toolName: 'glossary_add',
      target: { kind: 'plugin_item', id: 'pi_1' },
    });
  });

  it('keeps the plots for the learner of a very long turn, and no other calculation', () => {
    const rec = new TurnStepRecorder();
    const run = (callId: string, more: object) => {
      const output = {
        claim: callId,
        code: '',
        stdout: '',
        stderr: '',
        passed: true,
        durationMs: 1,
      };
      const toolName = 'mcp__fairuz__run_python_sandbox';
      rec.push(event({ kind: 'tool.call', callId, toolName, input: {} }));
      rec.push(event({ kind: 'tool.result', callId, output: { ...output, ...more } }));
    };
    for (let i = 0; i < 40; i++) run(`${i}`, {});
    const pictures = [{ drawingId: 'drw_1', width: 640, height: 480 }];
    run('a', {});
    run('b', { pictures, showsPictures: false });
    run('c', { pictures, showsPictures: true });
    const late = rec.list().slice(40);
    expect(late.map(({ output }) => parseSandboxOutput(output)?.claim)).toEqual(['c']);
    expect(picturesDrawn(late)).toEqual(['drw_1']);
  });

  it('keeps the recipe a very long turn got, but not one it was refused', () => {
    const rec = new TurnStepRecorder();
    const call = (callId: string, toolName: string, input = {}, isError = false) => {
      rec.push(event({ kind: 'tool.call', callId, toolName, input }));
      rec.push(event({ kind: 'tool.result', callId, output: {}, isError }));
    };
    for (let i = 0; i < 60; i++) call(`${i}`, 'read_pdf_page');
    call('a', 'mcp__fairuz__get_recipe', { skillId: 'practice-drill' });
    call('b', 'mcp__fairuz__get_recipe', { skillId: 'set-up-project' }, true);
    expect(recipesGot(rec.list())).toEqual(['practice-drill']);
  });

  it('keeps what a project is for whole, however much room there was in it', () => {
    const rec = new TurnStepRecorder();
    const room = ' '.repeat(1200);
    const input = { purpose: `One.${room}Two.\nThree.${room}Four.` };
    const toolName = 'mcp__fairuz__update_purpose';
    rec.push(event({ kind: 'tool.call', callId: 'a', toolName, input }));
    expect(rec.list()[0]?.input).toEqual({ purpose: 'One. Two.\n\nThree. Four.' });
  });

  it('keeps long questions whole, also when a model sends them as text', () => {
    const questions = [1, 2, 3].map((n) => ({
      question: `Question ${n} ${'q'.repeat(150)}`,
      options: Array.from({ length: 5 }, (_, i) => `${i} ${'o'.repeat(70)}`),
    }));
    const rec = new TurnStepRecorder();
    const long = { questions: JSON.stringify(questions, null, 8) };
    expect(long.questions.length).toBeGreaterThan(2000);
    rec.push(event({ kind: 'tool.call', callId: 'a', toolName: 'ask_learner', input: long }));
    expect(questionsAsked(rec.list()).map((q) => q.options.length)).toEqual([5, 5, 5]);
  });
});
