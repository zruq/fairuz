import { join, resolve } from 'node:path';
import {
  type PluginManifest,
  RpcEventEnvelopeSchema,
  type SkillDefinition,
  SkillFrontmatterSchema,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import WebSocket from 'ws';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { HELPER_TOOLS } from './providers/reading-helpers.ts';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { SkillLoader } from './skills/skill-loader.ts';
import { skillRecipe } from './skills/skill-recipe.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';
import { exportProjectMarkdown } from './resources/export-service.ts';
import { readChat } from './tools/chat-tools.ts';
import { withWaiting } from './tools/note-tools.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { callStudyTool } from './testing/stand-in.ts';

const dirs: string[] = [];
const servers: RunningFairuzServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

/** The Skills that come with the app. */
const bundled = new SkillLoader({
  skillsDir: resolve(import.meta.dirname, '../../../skills'),
  watch: false,
});

const FLASHCARDS: PluginManifest = {
  id: 'flashcards',
  name: 'Flashcards',
  tools: [{ name: 'flashcards_add', description: 'Adds cards.', jsonSchema: { type: 'object' } }],
};
/** What a plugin brings, as it is read from its folder. */
const aidOf = (name: string, kind: string | null): SkillDefinition => ({
  frontmatter: SkillFrontmatterSchema.parse({
    id: `flashcards/${name}`,
    name: 'Flashcards',
    description: 'Flashcards to know something by heart.',
    ...(kind ? { primitive: 'thread' } : { primitive: 'assessment', mode: 'practice' }),
    message: 'Make me flashcards.',
    schemaVersion: 1,
  }),
  pack: 'plugins',
  body: 'One fact a card.',
  filePath: `aids/${name}.md`,
  updatedAt: '2026-12-24T00:00:00.000Z',
  plugin: {
    id: 'flashcards',
    kind,
    tools: ['flashcards_add'],
    onPassage: false,
    onFirstPages: false,
    recipeOnly: false,
  },
});
const DECK = aidOf('make', 'deck');

function setUp(skills?: Pick<SkillLoader, 'list'>) {
  const dir = createTestDir('recipe-tools-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  // Of ours they are the ones with a recipe, which would be in every list below.
  const ours = ['interactive', 'glossary', 'concept-map', 'know-first', 'study-plan'];
  db.updateAppSettings({ plugins: Object.fromEntries(ours.map((id) => [id, false])) });
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
    skills,
  });
  const scope = { projectId: db.createProject({ name: 'Poetry' }).id };
  const offered = async (more: object = {}) =>
    (await executor.toolsFor({ ...scope, ...more })).find(({ name }) => name === 'get_recipe');
  const get = (skillId: string) => executor.execute(scope, 'get_recipe', { skillId });
  return { offered, get, db, executor };
}

describe('get_recipe', () => {
  it('has every Skill the learner can pick, and none that the app starts', async () => {
    const tool = await setUp(bundled).offered();
    const { skillId } = tool!.jsonSchema.properties as { skillId: { enum: string[] } };
    const picked = bundled.list().skills.filter(({ frontmatter }) => frontmatter.message);
    expect(skillId.enum.toSorted()).toEqual(picked.map(({ frontmatter }) => frontmatter.id).sort());
    expect(skillId.enum).not.toContain('set-up-project');
    for (const { frontmatter } of picked) {
      expect(tool!.description).toContain(`${frontmatter.id} (${frontmatter.name})`);
    }
  });

  it('gives the same recipe as picking the Skill', async () => {
    const { get } = setUp(bundled);
    const { output, isError } = await get('practice-drill');
    expect(isError).toBe(false);
    expect(output).toEqual({ recipe: skillRecipe(bundled.getById('practice-drill')!) });
  });

  it('refuses what has none, and says what has', async () => {
    const { get } = setUp(bundled);
    for (const id of ['haiku', 'set-up-project']) {
      const { output, isError } = await get(id);
      expect(isError).toBe(true);
      expect((output as { error: string }).error).toContain('practice-drill');
    }
  });

  it('goes by the Skills there are now, and is not offered without any or to helpers', async () => {
    const skills = bundled.list().skills.filter((s) => s.frontmatter.id === 'practice-drill');
    const { offered } = setUp({ list: () => ({ skills, warnings: [] }) });
    expect((await offered())!.jsonSchema).toMatchObject({
      properties: { skillId: { enum: ['practice-drill'] } },
    });
    expect(await offered({ tools: HELPER_TOOLS })).toBeUndefined();
    skills.length = 0;
    expect(await offered()).toBeUndefined();
    expect(await setUp().offered()).toBeUndefined();
  });
});

describe('the recipe of a plugin', () => {
  it('that comes with Fairuz is there until it is turned off', async () => {
    const { get, db } = setUp(bundled);
    expect((await get('interactive/make')).isError).toBe(true);
    db.updateAppSettings({ plugins: { interactive: true } });
    const { output, isError } = await get('interactive/make');
    expect(isError).toBe(false);
    expect((output as { recipe: string }).recipe).toContain('`interactive_make`');
  });

  it('is there while the plugin is on, listed beside ours', async () => {
    const { offered, get, db, executor } = setUp(bundled);
    const before = (await offered())!;
    db.updateAppSettings({ plugins: { flashcards: false } });
    executor.plugins.setAdded([FLASHCARDS], [DECK]);
    expect(await offered()).toEqual(before);
    expect((await get('flashcards/make')).isError).toBe(true);

    db.updateAppSettings({ plugins: { flashcards: true } });
    const { description, jsonSchema } = (await offered())!;
    const { skillId } = jsonSchema.properties as {
      skillId: { enum: string[]; description: string };
    };
    expect(skillId.enum).toEqual([
      ...bundled
        .list()
        .skills.filter((s) => s.frontmatter.message)
        .map((s) => s.frontmatter.id),
      'flashcards/make',
    ]);
    expect(skillId.description).toContain(
      '- flashcards/make (Flashcards): Flashcards to know something by heart.',
    );
    // The tool itself says that it is not for those, and a plugin can have a conversation.
    expect(skillId.description).toMatch(/also when all that comes of it is a chat/);
    // There is only so much that Claude Code reads of a tool.
    expect(description).not.toContain('flashcards');
    expect(description.length).toBeLessThan(2_048);
    expect(await get('flashcards/make')).toMatchObject({
      isError: false,
      output: { recipe: skillRecipe(DECK) },
    });
  });

  it('does not take for granted that what it makes is about the files', () => {
    const recipe = skillRecipe(DECK);
    expect(recipe).toContain('One fact a card.');
    expect(recipe).toContain('Lead back to the page');
    expect(recipe).toContain('This plugin has these tools for it: `flashcards_add`.');
    const steps = recipe.split('\n').filter((line) => /^\d\. /.test(line));
    const [settled, look, ask, read] = steps;
    expect(steps).toHaveLength(4);
    expect(look).toContain('**When it is about their files, look before you ask.**');
    expect(look).toContain('The page they have open is a good guess and not an answer');
    expect(read).toContain('**When it is about their files, read every page it covers,**');
    // A timer has no pages.
    expect(ask).toContain('`ask_learner`');
    for (const always of [settled, ask]) expect(always).not.toMatch(/\bread|page they have open/i);
  });

  it('is all there is when it asks for that', () => {
    const { plugin, ...skill } = DECK;
    expect(skillRecipe({ ...skill, plugin: { ...plugin!, recipeOnly: true } })).toBe(DECK.body);
  });

  it('is as with ours for what Fairuz saves', () => {
    const recipe = skillRecipe(aidOf('quiz', null));
    const ours = skillRecipe(bundled.getById('practice-drill')!);
    const added = (text: string) =>
      /Before you make it, in this order:.*Save it once/s.exec(text)![0];
    expect(added(recipe)).toBe(added(ours));
    expect(recipe).toContain(
      'mode practice unless this recipe names another, skillId flashcards/quiz',
    );
  });
});

type Turn = (
  call: (name: string, input: unknown) => ReturnType<typeof callStudyTool>,
) => Promise<unknown>;

/** A chat of the app with a tutor that does, in each reply, what the test says. */
async function chat(finalText = 'What should it cover?') {
  const requests: ProviderTurnRequest[] = [];
  let turn: Turn = () => Promise.resolve();
  const adapter: ProviderAdapter = {
    id: 'opencode',
    displayName: 'Scripted',
    capabilities: {
      streaming: true,
      imageInput: false,
      resume: false,
      mcp: true,
      modelSelection: false,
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
    startTurn: (request) => {
      requests.push(request);
      const { turnId } = request;
      const call: Parameters<Turn>[0] = (name, input) => callStudyTool(request, name, input);
      return Promise.resolve({
        turnId,
        done: turn(call).then(() => ({
          finalText,
          stopReason: 'end_turn',
        })),
        cancel: () => Promise.resolve(),
      });
    },
  };
  const server = await createFairuzServer({
    dbPath: ':memory:',
    watchSkills: false,
    coalesceMs: 0,
    adapterOverrides: { opencode: adapter },
  });
  servers.push(server);
  const { id: projectId } = server.db.createProject({ name: 'Poetry' });
  const { id: threadId } = server.db.createThread({
    projectId,
    scope: 'project',
    title: 'Chosen title',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  const messages = () => server.db.listMessages(threadId);
  const answered = async (count: number) => {
    await expect.poll(() => messages().length).toBe(count);
    await expect.poll(() => server.providers.isBusy()).toBe(false);
    return requests.at(-1)!;
  };
  const say = async (content: string, does: Turn = () => Promise.resolve(), skillId?: string) => {
    turn = does;
    const count = messages().length + 2;
    await server.providers.sendMessage({
      threadId,
      content,
      providerId: 'opencode',
      captureIds: [],
      skillId,
    });
    return answered(count);
  };
  const tryAgain = async (does: Turn = () => Promise.resolve()) => {
    turn = does;
    const reply = messages().at(-1)!;
    await server.providers.regenerateReply({
      threadId,
      messageId: reply.id,
      providerId: 'opencode',
    });
    await expect.poll(() => messages().at(-1)!.id).not.toBe(reply.id);
    return answered(messages().length);
  };
  /** Another wording of an earlier question, which drops all that came after it. */
  const edit = async (question: string, content: string, does: Turn) => {
    turn = does;
    const { id: messageId } = messages().find((m) => m.content === question)!;
    const was = messages().at(-1)!.id;
    const input = { threadId, messageId, content, providerId: 'opencode' as const };
    await server.providers.editMessage(input);
    await expect.poll(() => messages().at(-1)!.id !== was && !server.providers.isBusy()).toBe(true);
  };
  /** The notice in place of a reply, for a turn that ends without one. */
  const noticeAfter = async (does: Turn) => {
    turn = does;
    const codes: string[] = [];
    const ws = new WebSocket(`${server.wsUrl}?token=${server.sessionToken}`);
    ws.on('message', (data) => {
      const { event } = RpcEventEnvelopeSchema.parse(JSON.parse((data as Buffer).toString()));
      if (event.kind !== 'provider.event' || event.event.kind !== 'turn.error') return;
      codes.push(event.event.notice!.code);
    });
    await new Promise((done) => ws.once('open', done));
    await server.providers.sendMessage({
      threadId,
      content: 'Give me practice questions',
      providerId: 'opencode',
      captureIds: [],
    });
    await expect.poll(() => codes.length).toBe(1);
    ws.close();
    return codes[0];
  };
  return { server, projectId, say, tryAgain, edit, messages, noticeAfter };
}

const gets =
  (skillId: string): Turn =>
  (call) =>
    call('get_recipe', { skillId });
const recipeOf = (skillId: string) => skillRecipe(bundled.getById(skillId)!);
const timesIn = (request: ProviderTurnRequest, text: string) =>
  request.history.filter(({ content }) => content.includes(text)).length;

describe('a study aid asked for in the learner’s own words', () => {
  it('can be made in a later reply by its recipe, which stays in the chat', async () => {
    const { say } = await chat();
    const drill = recipeOf('practice-drill');
    const first = await say('Give me practice questions', gets('practice-drill'));
    expect(first.mcpServer!.tools).toContain('get_recipe');
    expect(first.prompt).not.toContain(drill);

    const second = await say('Chapter 3', gets('practice-drill'));
    expect(second.history[0]).toMatchObject({ role: 'user' });
    expect(second.history[0]!.content).toContain(drill);
    expect(second.history[1]).toMatchObject({ content: 'What should it cover?' });

    expect(timesIn(await say('Thanks'), drill)).toBe(1);
  });

  it('is named to the tutor in every chat, by what they would say for it', async () => {
    const { server, say } = await chat();
    server.tools.plugins.setAdded([FLASHCARDS], [DECK]);
    const deck = 'flashcards/make (“Make me flashcards.”)';
    server.db.updateAppSettings({ plugins: { flashcards: true } });
    const { systemPrompt } = await say('Walk me through section 3A');
    for (const { frontmatter, pack } of bundled.list().skills) {
      const named = `${frontmatter.id} (“${frontmatter.message}”)`;
      if (pack === 'core') expect(systemPrompt).not.toContain(`${frontmatter.id} (`);
      else expect(systemPrompt).toContain(named);
    }
    expect(systemPrompt).toContain(deck);
    server.db.updateAppSettings({ plugins: { flashcards: false } });
    expect((await say('And 3B')).systemPrompt).not.toContain(deck);
  });

  it('has the recipe of a plugin when they pick it, and no more once the plugin is off', async () => {
    const { server, say } = await chat();
    server.tools.plugins.setAdded([FLASHCARDS], [DECK]);
    server.db.updateAppSettings({ plugins: { flashcards: true } });
    const picked = await say('Make me flashcards.', undefined, 'flashcards/make');
    expect(picked.prompt).toContain(skillRecipe(DECK));
    expect(timesIn(await say('Chapter 3'), skillRecipe(DECK))).toBe(1);
    server.db.updateAppSettings({ plugins: { flashcards: false } });
    const after = await say('Chapter 4');
    expect(after.history[0]!.content).toContain('Make me flashcards.');
    expect(timesIn(after, 'One fact a card.')).toBe(0);
  });

  it('does not repeat the recipe of a Skill they picked', async () => {
    const { say } = await chat();
    await say('Give me practice questions.', gets('practice-drill'), 'practice-drill');
    const next = await say('Chapter 3');
    expect(next.history[0]!.content.split(recipeOf('practice-drill'))).toHaveLength(2);
  });

  it('forgets a recipe with the reply it was for, and one it was refused', async () => {
    const { say, tryAgain, messages } = await chat();
    await say('Give me practice questions', gets('practice-drill'));
    await tryAgain(gets('set-up-project'));
    expect(messages()[1]!.steps).toMatchObject([{ toolName: 'get_recipe', isError: true }]);
    const next = await say('Chapter 3');
    expect(timesIn(next, recipeOf('practice-drill'))).toBe(0);
    expect(timesIn(next, recipeOf('set-up-project'))).toBe(0);
  });

  it('is no step they are told about when the tutor stops without a reply', async () => {
    const { noticeAfter } = await chat('');
    expect(await noticeAfter(gets('practice-drill'))).toBe('turn_no_reply');
    const looks: Turn = (call) => call('get_project_context', {});
    expect(await noticeAfter(looks)).toBe('turn_no_reply_after_steps');
  });

  it('makes a study plan as when it is picked', async () => {
    const { server, projectId, say } = await chat();
    const quiz = {
      title: 'Before the plan',
      mode: 'diagnostic',
      items: [
        { id: 'q1', kind: 'free_response', prompt: 'Why does it rhyme?', rubric: 'Says why' },
      ],
    };
    await say('Plan my reading, with a quiz first', async (call) => {
      await call('get_recipe', { skillId: 'study-plan/make' });
      expect((await call('save_quiz', quiz)).isError).toBe(false);
    });
    const [saved] = server.db.listArtifacts({ projectId, primitive: 'assessment' });
    expect(saved).toMatchObject({ skillId: 'study-plan/make', payload: { mode: 'diagnostic' } });

    const other = await chat();
    await other.say('Plan my reading', gets('study-plan/make'));
    const next = await other.say('Half an hour a day');
    expect(next.history[0]!.content).toContain('study_plan_make');
    expect(next.prompt).toContain('You are still making this learner’s study plan');
  });
});

describe('a reply that wrote in a note, asked for again', () => {
  const writes =
    (markdown: string, noteTitle = 'Haiku'): Turn =>
    (call) =>
      call('append_to_note', { noteTitle, markdown });
  const notesOf = ({ server, projectId }: Awaited<ReturnType<typeof chat>>) =>
    server.db
      .listNotePages(projectId)
      .toSorted((a, b) => a.title.localeCompare(b.title))
      .map(({ id, title }) => ({
        id,
        title,
        text: server.db.getNotePageDetail(id)!.markdown,
        waiting: server.db.listNoteAdditions(id, { status: 'pending' }).map((a) => a.markdown),
      }));

  it('writes another note, and not a second time below the first', async () => {
    const t = await chat('It is in your notes.');
    t.server.db.createNotePage({ projectId: t.projectId, title: 'Airs', markdown: 'Mine.' });
    await t.say('Sum it up', writes('First try.'));
    await t.tryAgain(async (call) => {
      await writes('Second try.')(call);
      // What it adds itself goes to its own.
      await writes('And more.')(call);
      await writes('Iambs.', 'Airs')(call);
    });
    // Nothing of the first is gone: the learner may have worked on it.
    expect(notesOf(t)).toMatchObject([
      { title: 'Airs', text: 'Mine.', waiting: ['Iambs.'] },
      { title: 'Haiku', text: 'First try.', waiting: [] },
      { title: 'Haiku 2', text: 'Second try.', waiting: ['And more.'] },
    ]);
    await t.tryAgain(async (call) => {
      await writes('Third try.')(call);
      // By the title it was told.
      await writes('And more.', 'Haiku 3')(call);
    });
    expect(notesOf(t)).toMatchObject([
      { title: 'Airs', text: 'Mine.', waiting: ['Iambs.'] },
      { title: 'Haiku', text: 'First try.', waiting: [] },
      { title: 'Haiku 2', text: 'Second try.', waiting: ['And more.'] },
      { title: 'Haiku 3', text: 'Third try.', waiting: ['And more.'] },
    ]);

    // Another question is no other try: it adds to the note with that name.
    await t.say('And the history?', writes('Bashō.', 'Haiku 3'));
    expect(notesOf(t).at(-1)).toMatchObject({
      title: 'Haiku 3',
      waiting: ['And more.', 'Bashō.'],
    });
  });

  it('is one note when the first try made none', async () => {
    const t = await chat('I could not.');
    await t.say('Sum it up');
    await t.tryAgain(async (call) => {
      for (const part of ['One.', 'Two.', 'Three.']) await writes(part)(call);
    });
    expect(notesOf(t)).toMatchObject([
      { title: 'Haiku', text: 'One.', waiting: ['Two.', 'Three.'] },
    ]);
  });

  it('leaves the first note whole, also when the second try writes nothing', async () => {
    const t = await chat('It is in your notes.');
    const parts: Turn = async (call) => {
      for (const part of ['One.', 'Two.', 'Three.']) await writes(part)(call);
    };
    const first = { title: 'Haiku', text: 'One.', waiting: ['Two.', 'Three.'] };
    await t.say('Sum it up', parts);
    await t.tryAgain();
    expect(notesOf(t)).toMatchObject([first]);
    await t.tryAgain(parts);
    expect(notesOf(t)).toMatchObject([first, { ...first, title: 'Haiku 2' }]);
  });

  it('takes the place of what still waits in a note that was there, once it writes in it', async () => {
    const t = await chat('It is in your notes.');
    t.server.db.createNotePage({ projectId: t.projectId, title: 'Airs', markdown: 'Mine.' });
    await t.say('Add it to my note', writes('First try.', 'Airs'));
    await t.tryAgain();
    expect(notesOf(t)[0]!.waiting).toEqual(['First try.']);
    await t.tryAgain(async (call) => {
      await writes('Second try.', 'Airs')(call);
      await writes('And more.', 'Airs')(call);
    });
    expect(notesOf(t)[0]!.waiting).toEqual(['Second try.', 'And more.']);
  });

  it('takes the place of all of the first try in the note of a highlight, which has only one', async () => {
    const t = await chat('It is in your notes.');
    const { db } = t.server;
    const { id: resourceId } = db.insertResource({
      projectId: t.projectId,
      title: 'Poems',
      sha256: 'sha_poems',
      filePath: '/nowhere.pdf',
      captureProfile: 'text_first',
      pageCount: 1,
      toc: [],
    });
    const { id: cropId } = db.insertCrop({
      id: 'crop_1',
      projectId: t.projectId,
      resourceId,
      threadId: null,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0, y: 0, width: 1, height: 1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'An old pond',
    });
    const on =
      (...parts: string[]): Turn =>
      async (call) => {
        for (const markdown of parts) await call('append_to_note', { cropId, markdown });
      };
    await t.say('Note this', on('One.', 'Two.'));
    let read: unknown;
    let readAgain: unknown;
    await t.tryAgain(async (call) => {
      read = (await call('read_note', { cropId })).output;
      await on('Anew.', 'And more.')(call);
      readAgain = (await call('read_note', { cropId })).output;
    });
    expect(readAgain).toMatchObject({ markdown: expect.stringContaining('Anew.') as string });
    expect(readAgain).not.toHaveProperty('waitingToBeAdded.2');
    // Or it would write the same once more.
    expect(readAgain).not.toHaveProperty('earlierTry');
    // It is told that this goes, so that it doesn't build on it, and that another is wanted: Gemini
    // found the first one good and wrote nothing.
    expect(read).toMatchObject({
      markdown: expect.stringContaining('One.\n\nTwo.') as string,
      earlierTry: expect.stringMatching(
        /wants another try.*do not leave that as it is.*write again what you want to keep/,
      ) as string,
    });
    const [note] = notesOf(t);
    expect(note).toMatchObject({ text: 'One.', waiting: ['Anew.', 'And more.'] });
    expect(withWaiting(db, note!.id, note!.text)).toBe('Anew.\n\nAnd more.');
  });

  it('goes in a note that the learner made since, and leaves what they and the first try wrote', async () => {
    const t = await chat('It is in your notes.');
    await t.say('Add it to my note', writes('First try.', 'Airs'));
    const { db } = t.server;
    const [first] = db.listNotePages(t.projectId);
    db.deleteNotePage(first!.id);
    db.createNotePage({ projectId: t.projectId, title: 'Airs', markdown: 'Mine.' });
    await t.tryAgain(writes('Second try.', 'Airs'));
    expect(notesOf(t)).toMatchObject([{ title: 'Airs', text: 'Mine.', waiting: ['Second try.'] }]);
  });

  it('leaves what answered other questions in the note, also when their messages are gone', async () => {
    const t = await chat('It is in your notes.');
    const { db } = t.server;
    const { id } = db.createNotePage({ projectId: t.projectId, title: 'Poems', markdown: 'Mine.' });
    await t.say('Add what an iamb is', writes('Iambs.', 'Poems'));
    const [first] = db.listNoteAdditions(id);
    db.applyNoteAdditions({ notePageId: id, applied: [first!.id], failed: [] });
    await t.say('And a trochee', writes('Trochees.', 'Poems'));
    const [, second] = db.listNoteAdditions(id);
    db.applyNoteAdditions({ notePageId: id, applied: [second!.id], failed: [] });
    // This one nobody has seen in the note yet.
    await t.say('And a dactyl', writes('Dactyls.', 'Poems'));

    await t.edit(
      'Add what an iamb is',
      'Add an iamb, with an example',
      writes('Iambs: to be.', 'Poems'),
    );
    expect(t.messages()).toHaveLength(2);
    expect(
      db
        .listNoteAdditions(id, { status: 'pending' })
        .map(({ place, markdown }) => [place?.replaces ?? null, markdown]),
    ).toEqual([
      [null, 'Dactyls.'],
      ['Iambs.', 'Iambs: to be.'],
    ]);
  });

  it('goes in a note the learner made, also when they name it only by editing the question', async () => {
    const t = await chat('It is in your notes.');
    await t.say('Sum it up', writes('First try.'));
    t.server.db.createNotePage({ projectId: t.projectId, title: 'Poems', markdown: 'Mine.' });
    await t.edit('Sum it up', 'Sum it up in my note Poems', writes('Second try.', 'Poems'));
    expect(notesOf(t)).toMatchObject([
      { title: 'Haiku', text: 'First try.' },
      { title: 'Poems', text: 'Mine.', waiting: ['Second try.'] },
    ]);
  });

  it('goes where the first try stands in a note that was there, or that can’t have another', async () => {
    const t = await chat('It is in your notes.');
    const { db } = t.server;
    const { id: notePageId } = db.createNotePage({
      projectId: t.projectId,
      title: 'Airs',
      markdown: 'Mine.',
    });
    const now = () =>
      db
        .listNoteAdditions(notePageId)
        .map(({ status, place, markdown }) => [status, place?.replaces ?? null, markdown]);
    /** As the open note does. */
    const isPutIn = () => {
      const applied = db.listNoteAdditions(notePageId, { status: 'pending' }).map(({ id }) => id);
      db.applyNoteAdditions({ notePageId, applied, failed: [] });
    };
    const two = async (call: Parameters<Turn>[0], first: string, second: string) => {
      await writes(first, 'Airs')(call);
      await writes(second, 'Airs')(call);
    };

    // One that nobody has seen in the note goes with its reply.
    await t.say('Add to my note', writes('Never seen.', 'Airs'));
    await t.tryAgain((call) => two(call, 'First try.', 'More of it.'));
    expect(now()).toEqual([
      ['pending', null, 'First try.'],
      ['pending', null, 'More of it.'],
    ]);
    isPutIn();
    await t.tryAgain(writes('Second try.', 'Airs'));
    expect(now().slice(2)).toEqual([
      ['pending', 'First try.', 'Second try.'],
      ['pending', 'More of it.', ''],
    ]);
    isPutIn();
    // The one that stands there now, not all there ever were.
    await t.tryAgain((call) => two(call, 'Third try.', 'And more.'));
    expect(now().slice(4)).toEqual([
      ['pending', 'Second try.', 'Third try.'],
      ['pending', null, 'And more.'],
    ]);
    isPutIn();
    // Another question adds to it.
    await t.say('And now?', writes('Another.', 'Airs'));
    expect(now().at(-1)).toEqual(['pending', null, 'Another.']);
  });

  it('is told of the note afterwards when that was all it did', async () => {
    const t = await chat('');
    await t.say('Sum it up', writes('Five, seven, five.'));
    const { history } = await t.say('Shorter', writes('Three lines.'));
    const [note] = notesOf(t);
    expect(history.at(-1)!.content).toContain('You wrote in the note');
    expect(history.at(-1)!.content).toContain(`"Haiku" (notePageId=${note!.id})`);
    // Also to a chat that reads this one, and in what is exported.
    const { db } = t.server;
    const [thread] = db.listThreads({ projectId: t.projectId });
    const read = readChat(db, t.projectId, { chatId: thread!.id });
    expect(read.messages.map(({ text }) => text)).toContain(
      `[Wrote in "Haiku" (notePageId=${note!.id})]`,
    );
    expect(exportProjectMarkdown(db, '/nowhere', t.projectId, false).markdown).toContain(
      '_Wrote in the notes: Haiku_',
    );
  });
});
