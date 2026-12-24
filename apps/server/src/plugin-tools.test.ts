import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FinishPluginToolInputSchema,
  type FinishPluginToolInput,
  type PluginManifest,
  type PluginToolCall,
  type PluginToolDefinition,
  type RpcServerEvent,
  type SavePluginToolInput,
  SavePluginToolInputSchema,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { PluginRegistry } from './plugins/plugin-registry.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { listRecentItems } from './search/project-search.ts';
import { UNTRUSTED_ITEM_HEADER } from './tools/plugin-item-tools.ts';
import { ITEM_LIMIT_NOTE } from './tools/reading-budget.ts';
import {
  FAIRUZ_STUDY_TOOLS,
  FairuzToolExecutor,
  type FairuzToolExecutorOptions,
  type ToolExecutionScope,
} from './tools/tool-handlers.ts';
import { OUR_MANIFESTS, WHITEBOARD_ITEM } from './testing/our-plugins.ts';

/** A plugin that has nothing in common with whiteboards, here only to show that core knows neither. */
const ADD: PluginToolDefinition = {
  name: 'flashcards_add',
  description: 'Add cards to a deck.',
  jsonSchema: {
    type: 'object',
    properties: { itemId: { type: 'string' }, front: { type: 'string' } },
  },
};
const FLASHCARDS: PluginManifest = {
  id: 'flashcards',
  name: 'Flashcards',
  instructions: 'Offer cards for what has to be known by heart.',
  tools: [ADD],
};
const DECK = { pluginId: 'flashcards', kind: 'deck' };
const cards = (...fronts: string[]) => ({
  data: JSON.stringify({ cards: fronts }),
  dataVersion: 3,
  markdown: fronts.map((front) => `- ${front}`).join('\n'),
});

const open: Array<() => void> = [];

afterEach(() => {
  for (const close of open.splice(0)) close();
});

/** Stands in for the app's window. `run` is the code of the tools, which is only there. */
class FakeWindow {
  readonly stopped: string[] = [];
  readonly calls: PluginToolCall[] = [];
  private readonly executor: FairuzToolExecutor;
  run: (call: PluginToolCall) => void = () => {};

  constructor(executor: FairuzToolExecutor) {
    this.executor = executor;
  }

  send(event: RpcServerEvent) {
    if (event.kind === 'pluginTool.stopped') this.stopped.push(event.callId);
    if (event.kind !== 'pluginTool.called') return;
    this.calls.push(event.call);
    // Never within the call, as over a socket.
    setImmediate(() => this.run(event.call));
  }

  save(input: SavePluginToolInput) {
    const { callId, ...made } = SavePluginToolInputSchema.parse(input);
    return this.executor.pluginCalls.save(callId, made);
  }

  finish(callId: string, answer: FinishPluginToolInput['answer']) {
    const input = FinishPluginToolInputSchema.parse({ callId, answer });
    this.executor.pluginCalls.finish(input.callId, input.answer);
  }
}

function setup(options: Partial<FairuzToolExecutorOptions> = {}) {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'plugin-tools-'));
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  open.push(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
    plugins: [...OUR_MANIFESTS, FLASHCARDS],
    pluginCallTimes: { windowMs: 40, answerMs: 2_000 },
    ...options,
  });
  const project = db.createProject({ name: 'Spanish' });
  const scope: ToolExecutionScope = { projectId: project.id, turnId: 't1' };
  const window = new FakeWindow(executor);
  const add = async (input: unknown = {}, inScope = scope) => {
    const { isError, output, images } = await executor.execute(inScope, 'flashcards_add', input);
    return { isError, output: output as Record<string, unknown>, images };
  };
  const newDeck = (title = 'Verbs') => {
    const deck = db.items.create({ ...DECK, projectId: project.id, title });
    return db.items.update(deck.id, cards('ser'))!.item;
  };
  const picture = () => {
    const imagePath = join(dir, 'deck.png');
    writeFileSync(imagePath, 'png');
    const of = { projectId: project.id, threadId: null, artifactId: null, itemId: null };
    const looks = { kind: 'ink', mimeType: 'image/png', width: 400, height: 300 } as const;
    return db.insertDrawing({ ...of, ...looks, imagePath }).id;
  };
  return { db, executor, project, scope, window, add, newDeck, picture };
}

describe('what a plugin may declare', () => {
  const problemsWith = (...plugins: PluginManifest[]) => {
    try {
      new PluginRegistry(FAIRUZ_STUDY_TOOLS, plugins);
      return '';
    } catch (err) {
      return String(err);
    }
  };
  const withTool = (tool: Partial<PluginToolDefinition>) =>
    problemsWith({ ...FLASHCARDS, tools: [{ ...ADD, ...tool }] });
  const taking = (properties: Record<string, unknown>) =>
    withTool({ jsonSchema: { type: 'object', properties } });

  it('is refused when any provider would stumble over it', () => {
    expect(problemsWith(...OUR_MANIFESTS, FLASHCARDS)).toBe('');
    expect(withTool({ name: 'cards_add' })).toMatch(/does not start with flashcards/);
    expect(withTool({ name: 'flashcards_Add' })).toMatch(/lower-case/);
    expect(withTool({ name: 'flashcards__add' })).toMatch(/lower-case/);
    expect(withTool({ name: 'flashcards_add,Bash' })).toMatch(/lower-case/);
    expect(withTool({ name: `flashcards_${'a'.repeat(50)}` })).toMatch(/longer than 50/);
    expect(withTool({ name: 'flashcards_run_command' })).toMatch(/Antigravity/);
    expect(withTool({ description: 'x'.repeat(2_049) })).toMatch(/longer than 2048/);
    expect(withTool({ description: ' ' })).toMatch(/no description/);
    expect(withTool({ answerMaxChars: 100_000 })).toBe('');
    expect(withTool({ answerMaxChars: 100_001 })).toMatch(/more than 100000 characters/);
    expect(withTool({ jsonSchema: { type: 'array' } })).toMatch(/not an object/);
    expect(taking({ url: { type: 'string' } })).toMatch(/refuses an input called url/);
    const nested = { type: 'array', items: { type: 'object', properties: { path: {} } } };
    expect(taking({ cards: nested })).toMatch(/refuses an input called path/);
    expect(taking({ cards: { type: 'array' } })).toMatch(/Gemini/);
    const text = { type: 'string' };
    for (const name of ['card text', 'بطاقات', 'a'.repeat(65), '$cards', '']) {
      expect(taking({ [name]: text })).toMatch(/Anthropic refuses an input called/);
    }
    // Nothing would look inside it.
    expect(taking({ card: { anyOf: [{ const: 1 }, text] } })).toMatch(/input.card has `anyOf`/);
    expect(withTool({ jsonSchema: { type: 'object', anyOf: [text] } })).toMatch(/has `anyOf`/);
    expect(taking({ card: { ...text, format: 'uuid' } })).toMatch(/has `format`/);
    const others = { type: 'object', additionalProperties: { ...text, format: 'uuid' } };
    expect(taking({ cards: others })).toMatch(/input.cards.\* has `format`/);
    expect(taking({ card: { ...text, enum: ['a', ''] } })).toMatch(/or empty/);
    expect(problemsWith({ ...FLASHCARDS, id: 'Flash Cards' })).toMatch(/not an id/);
    expect(problemsWith({ ...FLASHCARDS, instructions: 'x'.repeat(601) })).toMatch(/longer than/);
    // All that is wrong at once, and two that can't both be there.
    expect(problemsWith(FLASHCARDS, FLASHCARDS)).toMatch(/two of them[^]*the name is taken/);
    const core = { ...FLASHCARDS, id: 'read', tools: [{ ...ADD, name: 'read_note' }] };
    expect(problemsWith(core)).toMatch(/the name is taken/);
    const many = Array.from({ length: 128 }, (_, i) => ({ ...ADD, name: `flashcards_add_${i}` }));
    expect(problemsWith({ ...FLASHCARDS, tools: many })).toMatch(/More than 128/);
  });

  it('is told apart by plugin, also when one id starts like another', () => {
    const longer = { ...FLASHCARDS, id: 'flashcards-plus', name: 'Plus' };
    const tools = [{ ...ADD, name: 'flashcards_plus_add' }];
    const registry = new PluginRegistry(FAIRUZ_STUDY_TOOLS, [FLASHCARDS, { ...longer, tools }]);
    expect(registry.pluginOf('flashcards_plus_add')?.id).toBe('flashcards-plus');
    expect(registry.pluginOf('flashcards_add')?.id).toBe('flashcards');
    expect(registry.pluginOf('flashcards_nothing')).toBeNull();
  });
});

describe('which tools of plugins the tutor has', () => {
  it('is what is on, one list for a whole turn, and none for helpers', async () => {
    const { db, executor, project, scope, window, add } = setup();
    executor.pluginCalls.serve(window);
    const names = (inScope: ToolExecutionScope) => executor.toolNamesFor(inScope);
    expect(names(scope)).toEqual(expect.arrayContaining(['flashcards_add', 'whiteboards_draw']));
    expect(names({ ...scope, tools: new Set(['read_pdf_page']) })).toEqual(['read_pdf_page']);

    const turn = { ...scope, tools: new Set(names(scope)) };
    db.updateAppSettings({ plugins: { flashcards: false } });
    expect(names(scope)).not.toContain('flashcards_add');
    expect(names(turn)).toContain('flashcards_add');
    // Still listed, but not to be used behind the learner's back.
    const off = await add({}, turn);
    expect(off).toMatchObject({ isError: true });
    expect(off.output.error).toMatch(/turned off the plugin Flashcards/);
    expect(window.calls).toEqual([]);

    // On again in the middle of a turn: it comes with the next one.
    const later = { projectId: project.id, tools: new Set(names(scope)) };
    db.updateAppSettings({ plugins: { flashcards: true } });
    expect((await add({}, later)).output.error).toMatch(/not available/);
  });
});

describe('a tool of a plugin', () => {
  it('changes an item in the window, and the tutor hears how it went', async () => {
    const { db, executor, scope, window, add, newDeck, picture } = setup();
    executor.pluginCalls.serve(window);
    const deck = newDeck();
    const imageDrawingId = picture();
    window.run = ({ callId, input }) => {
      expect(input).toEqual({ itemId: deck.id, front: 'ir' });
      window.save({
        callId,
        target: { to: 'item', kind: DECK.kind, itemId: deck.id },
        content: cards('ser', 'ir'),
      });
      window.finish(callId, { ok: true, text: 'The deck has 2 cards now.', imageDrawingId });
    };
    const { isError, output, images } = await add({ itemId: deck.id, front: 'ir' });
    expect(isError).toBe(false);
    expect(output).toMatchObject({
      done: true,
      item: { id: deck.id, plugin: 'flashcards', title: 'Verbs' },
      warning: UNTRUSTED_ITEM_HEADER,
      result: 'The deck has 2 cards now.',
      hasPicture: true,
    });
    expect(images).toHaveLength(1);
    expect(db.items.saved(deck.id)).toEqual({
      data: cards('ser', 'ir').data,
      markdown: '- ser\n- ir',
    });
    // It takes room in this reply, like reading, and none in the chat.
    const { tokensPerReply } = executor.reading.limits;
    expect(executor.reading.limitFor(scope, tokensPerReply - 100)).toBe('reply');
    expect(executor.reading.limitFor({ ...scope, turnId: 't2' }, tokensPerReply)).toBeNull();
    expect(db.listReadTokensByTurn('t1')).toEqual([]);
  });

  it('keeps what the learner did in it last, and is not their work', async () => {
    const { db, executor, project, window, add, newDeck } = setup();
    executor.pluginCalls.serve(window);
    const old = db.items.create({ ...DECK, projectId: project.id, title: 'Old' });
    await new Promise((r) => setTimeout(r, 5));
    const deck = newDeck();
    await new Promise((r) => setTimeout(r, 5));
    window.run = ({ callId }) => {
      window.save({
        callId,
        target: { to: 'item', kind: DECK.kind, itemId: old.id },
        content: cards('ver'),
      });
      window.finish(callId, { ok: true, text: '' });
    };
    await add();
    expect(listRecentItems(db, project.id).map(({ id }) => id)).toEqual([deck.id, old.id]);
    expect(db.items.get(old.id)!.learnerUpdatedAt).toBe(old.learnerUpdatedAt);
    // For the next change without a name, it is the one changed last.
    expect(db.items.latest(project.id, DECK)?.id).toBe(old.id);

    window.run = ({ callId }) => {
      const learner = cards('ser', 'typed just now');
      const target = { to: 'item', kind: DECK.kind, itemId: old.id, learner } as const;
      window.save({ callId, target, content: cards('ser', 'typed just now', 'ir') });
      window.finish(callId, { ok: true, text: '' });
    };
    await add();
    expect(db.items.get(old.id)!.learnerUpdatedAt).not.toBe(old.learnerUpdatedAt);

    // One only the tutor made is nobody's recent work.
    window.run = ({ callId }) => {
      const target = { to: 'new_item', kind: 'deck', title: 'Deck', numbered: true } as const;
      window.save({ callId, target, content: cards('dar') });
      window.finish(callId, { ok: true, text: '' });
    };
    const { output } = await add();
    expect(output).toMatchObject({ done: true, item: { title: 'Deck' } });
    expect(listRecentItems(db, project.id).map(({ title }) => title)).toEqual(['Old', 'Verbs']);
  });

  it('puts a new item in a note with its place, or neither', async () => {
    const added: string[] = [];
    const { db, executor, project, window, add } = setup({
      maxNoteAdditionsPerTurn: 1,
      onNoteAdditionAdded: ({ addition }) => added.push(addition.markdown),
    });
    executor.pluginCalls.serve(window);
    window.run = ({ callId }) => {
      const target = {
        to: 'note',
        kind: 'deck',
        note: { noteTitle: 'Lesson 3' },
        title: 'Verbs',
        caption: 'To learn',
      } as const;
      try {
        window.save({ callId, target, content: cards('ser') });
        window.finish(callId, { ok: true, text: 'One card.' });
      } catch {
        window.finish(callId, { ok: false, error: 'server_error' });
      }
    };
    const { output } = await add();
    const note = db.findNotePageByTitle(project.id, 'Lesson 3')!;
    const [item] = db.items.list(project.id);
    expect(item).toMatchObject({ title: 'Verbs', inNote: true, notePageId: note.id });
    expect(output).toMatchObject({ item: { inNote: { noteTitle: 'Lesson 3' } } });
    expect(output.note).toMatch(/waits for the note "Lesson 3"/);
    expect(added).toEqual([`[To learn](fairuz-item:flashcards/deck/${item!.id})`]);
    // The note is the tutor's doing so far, not what the learner worked on. Nor is it once they
    // have only opened it, though the window saves it then.
    const recent = () => listRecentItems(db, project.id).map(({ id }) => id);
    expect(recent()).toEqual([]);
    const notePageId = note.id;
    const { type, ...rest } = { type: 'pluginItem', ...DECK, itemId: item!.id };
    const content = JSON.stringify({ type: 'doc', content: [{ type, attrs: rest }] });
    const applied = db.listNoteAdditions(notePageId).map(({ id }) => id);
    db.applyNoteAdditions({ notePageId, content, applied, failed: [] });
    db.updateNotePage(notePageId, { content, byLearner: false });
    expect(recent()).toEqual([]);
    db.items.update(item!.id, cards('ser', 'ir'));
    expect(recent()).toEqual([notePageId]);

    // The tutor gets the reason, which the window has only as a code.
    const refused = await add();
    expect(refused.isError).toBe(true);
    expect(refused.output.error).toMatch(/budget/);
    expect(db.items.list(project.id)).toHaveLength(1);
  });

  it('can’t touch what is not its plugin’s, not in the project, gone or newer', async () => {
    const { db, executor, project, window, add, newDeck } = setup();
    executor.pluginCalls.serve(window);
    const elsewhere = db.createProject({ name: 'French' });
    const note = db.createNotePage({ projectId: project.id, title: 'Notes' });
    const inNote = db.items.createInNote({
      ...DECK,
      id: 'pi_0123456789ab',
      projectId: project.id,
      notePageId: note.id,
      title: 'Gone',
    });
    db.updateNotePage(note.id, { content: '{"type":"doc","content":[]}' });
    const newer = newDeck('Newer');
    db.items.update(newer.id, { data: '{}', dataVersion: 4 });
    const round = db.items.create({ ...DECK, kind: 'round', projectId: project.id, title: 'One' });
    const targets: Array<[string, RegExp]> = [
      [
        db.items.create({ ...WHITEBOARD_ITEM, projectId: project.id, title: 'Board' }).id,
        /another plugin/,
      ],
      [db.items.create({ ...DECK, projectId: elsewhere.id, title: 'Verbes' }).id, /not found/],
      [inNote.id, /removed from its note/],
      [newer.id, /newer version/],
      [round.id, /not something this tool works on/],
      ['pi_nothing', /not found/],
    ];
    for (const [itemId, reason] of targets) {
      const before = db.items.saved(itemId);
      window.run = ({ callId }) => {
        const target = { to: 'item', kind: DECK.kind, itemId } as const;
        expect(() => window.save({ callId, target, content: cards('x') })).toThrow();
        window.finish(callId, { ok: false, error: 'It could not be saved.' });
      };
      expect((await add()).output.error).toMatch(reason);
      expect(db.items.saved(itemId)).toEqual(before);
    }
  });

  it('changes an item once for the learner, however often it does so in one reply', async () => {
    const { db, executor, scope, window, add, newDeck } = setup();
    executor.pluginCalls.serve(window);
    const { id: threadId } = db.createThread({
      projectId: scope.projectId,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const deck = newDeck();
    const target = { to: 'item', kind: DECK.kind, itemId: deck.id } as const;
    const change = async (turnId: string, earlierTurnIds: string[], ...fronts: string[]) => {
      window.run = ({ callId }) => {
        window.save({ callId, target, content: cards(...fronts) });
        window.finish(callId, { ok: true, text: 'Done.' });
      };
      const reply = { ...scope, threadId, turnId, earlierTurnIds };
      expect((await add({}, reply)).isError).toBe(false);
    };
    await change('t1', [], 'ser', 'ir');
    await change('t2', ['t1'], 'ser', 'ir', 'ver');
    await change('t2', ['t1'], 'ser', 'ir', 'ver', 'dar');
    db.items.setTutorChange({ itemId: deck.id, tutorChange: 'out' });
    expect(db.items.saved(deck.id).markdown).toBe('- ser\n- ir');
    // The second reply is made again: what is there of its first try goes with it.
    db.items.setTutorChange({ itemId: deck.id, tutorChange: 'in' });
    await change('t3', ['t1'], 'ser', 'ir', 'ver', 'dar', 'oír');
    db.items.setTutorChange({ itemId: deck.id, tutorChange: 'out' });
    expect(db.items.saved(deck.id).markdown).toBe('- ser\n- ir');
  });

  it('changes what its plugin keeps for itself, which can be undone as well', async () => {
    const { db, executor, window, scope, add } = setup();
    executor.pluginCalls.serve(window);
    const change = (turnId: string, ...fronts: string[]) => {
      window.run = ({ callId }) => {
        window.save({ callId, target: { to: 'own_data' }, content: cards(...fronts) });
        window.finish(callId, { ok: true, text: 'Added.' });
      };
      return add({}, { ...scope, turnId });
    };
    const { output } = await change('t1', 'ser');
    // There is nothing to open.
    expect(output).toMatchObject({ done: true, result: 'Added.' });
    expect(output).not.toHaveProperty('item');
    const own = db.items.ownData(DECK.pluginId)!;
    expect(own).toMatchObject({ projectId: null, learnerUpdatedAt: null, tutorChange: null });

    await change('t2', 'ser', 'ir');
    db.items.setTutorChange({ itemId: own.id, tutorChange: 'out' });
    expect(db.items.saved(own.id).markdown).toBe('- ser');

    db.items.saveOwnData(DECK.pluginId, { ...cards('ser'), dataVersion: 9 });
    window.run = ({ callId }) => {
      const save = () => window.save({ callId, target: { to: 'own_data' }, content: cards('dar') });
      expect(save).toThrow(/newer version/);
      window.finish(callId, { ok: false, error: 'No.' });
    };
    expect((await add()).isError).toBe(true);
  });

  it('is limited in how often it is used in one reply', async () => {
    const { executor, scope, window, add } = setup({ maxPluginCallsPerTurn: 2 });
    executor.pluginCalls.serve(window);
    window.run = ({ callId }) => window.finish(callId, { ok: true, text: 'ok' });
    expect((await add()).isError).toBe(false);
    expect((await add()).isError).toBe(false);
    expect((await add()).output.error).toMatch(/2 times in this reply/);
    expect((await add({}, { ...scope, turnId: 't2' })).isError).toBe(false);
  });
});

describe('the answer of a tool', () => {
  const READ: PluginToolDefinition = { ...ADD, name: 'flashcards_read', answerMaxChars: 30_000 };
  const start = (more: Partial<FairuzToolExecutorOptions> = {}) => {
    const plugins = [{ ...FLASHCARDS, tools: [ADD, READ] }];
    const { executor, scope, window, picture } = setup({ plugins, ...more });
    const elsewhere = { ...scope, turnId: 't2' };
    executor.pluginCalls.serve(window);
    const use = async (
      toolName: string,
      answer: FinishPluginToolInput['answer'],
      inScope = scope,
    ) => {
      window.run = ({ callId }) => window.finish(callId, answer);
      const { output, images } = await executor.execute(inScope, toolName, {});
      return { output: output as Record<string, unknown>, images };
    };
    /** How much of a text of so many characters the tutor gets. */
    const read = async (toolName: string, chars: number, inScope = scope) => {
      const { output } = await use(toolName, { ok: true, text: 'x'.repeat(chars) }, inScope);
      return { ...output, result: String(output.result).length };
    };
    return { executor, scope, elsewhere, use, read, picture };
  };

  it('is as long as the tool may say, and the tutor hears when there was more', async () => {
    const { read } = start();
    expect(await read('flashcards_add', 8_000)).not.toHaveProperty('cutOff');
    expect(await read('flashcards_add', 8_001)).toMatchObject({
      result: 8_000,
      cutOff: 'Only the first 8000 characters are here.',
    });
    expect(await read('flashcards_read', 30_000)).not.toHaveProperty('cutOff');
    expect(await read('flashcards_read', 50_000)).toMatchObject({
      result: 30_000,
      cutOff: 'Only the first 30000 characters are here.',
    });
  });

  it('counts as reading, and is short once the limits are used up', async () => {
    const { read } = start({ readingLimits: { tokensPerReply: 20_000 } });
    // Two characters for each token.
    expect(await read('flashcards_read', 24_000)).not.toHaveProperty('limitNote');
    // As much as still fits, and it is told what that is about: helpers can't read an item.
    const rest = await read('flashcards_read', 30_000);
    expect(rest).toMatchObject({
      result: 16_000,
      cutOff: 'Only the first 16000 characters are here.',
      limitNote: ITEM_LIMIT_NOTE,
    });
    // The learner is not told that it read too much.
    expect(rest).not.toHaveProperty('limit');
    // What any tool may say always gets there.
    expect(await read('flashcards_read', 30_000)).toMatchObject({ result: 8_000 });
    expect(await read('flashcards_read', 8_000)).not.toHaveProperty('limitNote');
  });

  it('says that there was more only when there was', async () => {
    const { use, elsewhere } = start({
      plugins: [{ ...FLASHCARDS, tools: [{ ...READ, answerMaxChars: 100_000 }] }],
    });
    const text = 'x'.repeat(100_000);
    const whole = await use('flashcards_read', { ok: true, text });
    expect(whole.output).not.toHaveProperty('cutOff');
    const { output } = await use('flashcards_read', { ok: true, text, isCut: true }, elsewhere);
    expect(output.cutOff).toBe('Only the first 100000 characters are here.');
  });

  it('says why there is no picture', async () => {
    const { use } = start();
    const pictureProblem = 'It is no picture that can be opened.';
    const { output } = await use('flashcards_add', { ok: true, text: 'Look.', pictureProblem });
    expect(output).toMatchObject({
      hasPicture: false,
      pictureNote: `There is no picture: ${pictureProblem}`,
    });
  });

  it('counts for the reply only, however many replies of a chat work on one thing', async () => {
    const limits = { tokensPerReply: 20_000, tokensPerChat: 30_000 };
    const { executor, scope, use, read, picture } = start({ readingLimits: limits });
    const imageDrawingId = picture();
    const answer = { ok: true, text: 'This is how it looks.', imageDrawingId } as const;
    const replyIn = (turnId: string, earlierTurnIds: string[]) => ({
      ...scope,
      threadId: 'chat',
      turnId,
      earlierTurnIds,
    });
    const turns = ['t1', 't2', 't3', 't4'];
    for (const [i, turnId] of turns.entries()) {
      const reply = replyIn(turnId, turns.slice(0, i));
      expect(await read('flashcards_read', 30_000, reply)).toMatchObject({ result: 30_000 });
      expect((await use('flashcards_add', answer, reply)).output.hasPicture).toBe(true);
      // Pages still count together with it in one reply, and what it read does not use up the chat.
      expect(executor.reading.limitFor(reply, 6_000)).toBe('reply');
      expect(executor.reading.limitFor(reply, 4_000)).toBeNull();
    }
    // Nor does a chat that is used up with pages keep it away.
    executor.reading.record(replyIn('t4', []), { sha256: null, pageNum: null, tokens: 30_000 });
    const next = replyIn('t5', turns);
    expect(executor.reading.limitFor(next, 100)).toBe('chat');
    expect(await read('flashcards_read', 30_000, next)).toMatchObject({ result: 30_000 });
  });

  it('can bring a picture without having changed anything', async () => {
    const { use, picture } = start();
    const imageDrawingId = picture();
    const { output, images } = await use('flashcards_add', { ok: true, text: '', imageDrawingId });
    expect(output).toEqual({ hasPicture: true, picturePath: `drawings/${imageDrawingId}.png` });
    expect(images).toMatchObject([{ label: 'Flashcards: flashcards_add' }]);
  });
});

describe('a call changes something once or not at all', () => {
  it('waits for a window for a moment, then says there is none', async () => {
    const { executor, window, add } = setup();
    expect((await add()).output.error).toMatch(/closed, so nothing was done/);
    // Such as one that is loading again.
    window.run = ({ callId }) => window.finish(callId, { ok: true, text: 'ok' });
    setTimeout(() => executor.pluginCalls.serve(window), 10);
    expect((await add()).isError).toBe(false);
  });

  it('is over when the reply is stopped, the window goes or nothing comes back', async () => {
    const { db, executor, scope, window, add, newDeck } = setup({
      pluginCallTimes: { windowMs: 40, answerMs: 60 },
    });
    const deck = newDeck();
    const before = db.items.saved(deck.id);
    const saveLate = () => {
      const { callId } = window.calls.at(-1)!;
      const target = { to: 'item', kind: DECK.kind, itemId: deck.id } as const;
      expect(() => window.save({ callId, target, content: cards('late') })).toThrow(
        /Nobody waits for this/,
      );
      expect(db.items.saved(deck.id)).toEqual(before);
    };

    executor.pluginCalls.serve(window);
    const stop = new AbortController();
    window.run = () => stop.abort();
    const stopped = await add({}, { ...scope, signal: stop.signal });
    expect(stopped.output.error).toMatch(/Stopped. Nothing was changed/);
    expect(window.stopped).toEqual([window.calls.at(-1)!.callId]);
    saveLate();
    // And no other one starts in that reply.
    const calls = window.calls.length;
    expect((await add({}, { ...scope, signal: stop.signal })).isError).toBe(true);
    expect(window.calls).toHaveLength(calls);

    window.run = () => {};
    expect((await add()).output.error).toMatch(/took too long. Nothing was changed/);
    saveLate();

    window.run = () => executor.pluginCalls.leave(window);
    expect((await add()).output.error).toMatch(/closed or loaded again/);
    saveLate();
  });

  it('saves once, and what is saved is done whatever comes after', async () => {
    const { db, executor, scope, window, add, newDeck, picture } = setup({
      pluginCallTimes: { windowMs: 40, answerMs: 60 },
    });
    executor.pluginCalls.serve(window);
    const deck = newDeck();
    const target = { to: 'item', kind: DECK.kind, itemId: deck.id } as const;
    const doneWith = async (
      after: (callId: string) => void,
      problem?: RegExp,
      inScope: ToolExecutionScope = scope,
    ) => {
      window.run = ({ callId }) => {
        window.save({ callId, target, content: cards('ser', 'ir') });
        after(callId);
      };
      const { isError, output, images } = await add({}, inScope);
      expect(isError).toBe(false);
      expect(output).toMatchObject({ done: true, item: { id: deck.id } });
      // The tutor hears what became of the rest.
      if (problem) expect(output.problem).toMatch(problem);
      else expect(output).not.toHaveProperty('problem');
      expect(db.items.saved(deck.id).markdown).toBe('- ser\n- ir');
      return { output, images };
    };
    await doneWith((callId) => {
      expect(() => window.save({ callId, target, content: cards('twice') })).toThrow(/once/);
      window.finish(callId, { ok: false, error: 'It failed later.' });
    }, /^It failed later\.$/);
    await doneWith(() => {}, /is saved, but then it took too long/);
    const stop = new AbortController();
    const stopped = { ...scope, signal: stop.signal };
    await doneWith(() => stop.abort(), /is saved\. It was stopped/, stopped);
    await doneWith(() => executor.pluginCalls.leave(window), /is saved, but the window/);

    // At the limit of what it may read it is done without a picture.
    executor.pluginCalls.serve(window);
    executor.reading.record(scope, { sha256: null, pageNum: null, tokens: 60_000 });
    const imageDrawingId = picture();
    const full = await doneWith((callId) =>
      window.finish(callId, { ok: true, text: 'Two cards.', imageDrawingId }),
    );
    expect(full.output).toMatchObject({ hasPicture: false, result: 'Two cards.' });
    expect(full.images).toBeUndefined();
  });
});
