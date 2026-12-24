import { join } from 'node:path';
import {
  PROFILE_PROMPT_MAX_CHARS,
  PROJECT_TUTOR_NOTE_MAX_CHARS,
  type RememberedIn,
  rememberSuggestion,
  SUGGEST_TO_REMEMBER_TOOL,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { answerSuggestion } from './workflows/remembering.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

const LINE = 'Start with an example, then give the definition.';

function setUp() {
  const dir = createTestDir('remember-tools-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const profile = new ProfileService(paths.profilePath);
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile,
  });
  const project = db.createProject({ name: 'Algebra' });
  const threadId = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'Chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
  }).id;
  const scope = { projectId: project.id, threadId, turnId: 't1' };
  const suggest = (input: object, more: object = {}) =>
    executor.execute({ ...scope, ...more }, SUGGEST_TO_REMEMBER_TOOL, input);
  const notes = () => ({
    project: db.getProject(project.id)?.tutorNote,
    everywhere: profile.getProfile().content.trim(),
  });
  return { db, profile, executor, project, threadId, scope, suggest, notes };
}

describe('suggest_to_remember', () => {
  it('only offers: neither note changes', async () => {
    const { suggest, notes } = setUp();
    const { output, isError } = await suggest({ line: LINE, where: 'project' });
    expect(isError).toBeFalsy();
    expect(output).toMatchObject({ offered: true });
    expect(notes()).toEqual({ project: '', everywhere: '' });
  });

  it('is once per reply, in a chat, and not for what is remembered already', async () => {
    const { db, profile, project, suggest } = setUp();
    const line = { line: LINE, where: 'project' };
    expect((await suggest(line, { threadId: undefined })).isError).toBe(true);
    expect((await suggest(line)).isError).toBeFalsy();
    expect((await suggest({ ...line, line: 'Another.' })).isError).toBe(true);
    db.updateProject(project.id, { tutorNote: `In French.\n${LINE}` });
    expect((await suggest(line, { turnId: 't2' })).isError).toBe(true);
    db.updateProject(project.id, { tutorNote: '' });
    profile.updateProfile(LINE, profile.getProfile().version);
    expect((await suggest(line, { turnId: 't3' })).isError).toBe(true);
  });

  it('corrects words that the note named has, and only those', async () => {
    const { db, profile, project, suggest, notes } = setUp();
    const old = 'Give me an example.';
    db.updateProject(project.id, { tutorNote: `In French. ${old}` });
    const line = { line: 'Give me an example for what is new.', replaces: old };
    const elsewhere = await suggest({ ...line, where: 'everywhere' });
    expect(elsewhere).toMatchObject({ isError: true });
    expect(JSON.stringify(elsewhere.output)).toContain('in the note for every project');
    const inPart = { ...line, replaces: 'an example', where: 'project' };
    expect((await suggest(inPart)).isError).toBe(true);
    expect((await suggest({ line: old, replaces: old, where: 'project' })).isError).toBe(true);
    expect((await suggest({ ...line, where: 'project' })).isError).toBeFalsy();
    expect(notes().project).toBe(`In French. ${old}`);
    // Shorter than before, it is in the words that go.
    db.updateProject(project.id, { tutorNote: 'Hints. In French.' });
    const less = { line: 'In French.', replaces: 'Hints. In French.', where: 'project' };
    expect((await suggest(less, { turnId: 't2' })).isError).toBeFalsy();
    db.updateProject(project.id, { tutorNote: `In French. ${old}` });
    // Said there already, beside them.
    const said = { line: 'In French.', replaces: old, where: 'project' };
    expect((await suggest(said, { turnId: 't3' })).isError).toBe(true);
    expect(profile.getProfile().content.trim()).toBe('');
  });

  it('waits until the project is set up, where it is part of the proposal', async () => {
    const { db, executor, project, scope } = setUp();
    const offered = async () => {
      const tools = await executor.toolsFor({ ...scope, setsUpProject: true });
      return tools.some(({ name }) => name === SUGGEST_TO_REMEMBER_TOOL);
    };
    expect(await offered()).toBe(false);
    db.db.prepare("UPDATE projects SET setup_reply_id = 'm1' WHERE id = ?").run(project.id);
    expect(await offered()).toBe(true);
  });
});

describe('what the learner decides', () => {
  function withOffer(more: object = {}) {
    const all = setUp();
    const { db, profile, threadId } = all;
    const reply = db.insertMessage({
      threadId,
      role: 'assistant',
      content: 'Here is an example.',
      steps: [
        { toolName: 'read_pdf_page', isError: false },
        {
          toolName: SUGGEST_TO_REMEMBER_TOOL,
          input: { line: LINE, where: 'project', ...more },
          isError: false,
        },
      ],
    });
    const answer = (to: RememberedIn | null) =>
      answerSuggestion({ db, profile }, { threadId, messageId: reply.id, answer: to });
    const saved = () =>
      rememberSuggestion(db.listMessages(threadId).find(({ id }) => id === reply.id)!.steps)
        ?.answer;
    return { ...all, reply, answer, saved };
  }

  it('writes the line in the project’s note, after what is there, and takes it out again', () => {
    const { db, project, answer, saved, notes } = withOffer();
    db.updateProject(project.id, { tutorNote: 'In French.' });
    expect(answer('project').project?.tutorNote).toBe(`In French.\n\n${LINE}`);
    expect(saved()).toBe('project');
    expect(notes().everywhere).toBe('');
    expect(answer(null).project?.tutorNote).toBe('In French.');
    expect(saved()).toBeNull();
  });

  it('writes it in the learner’s note about themselves', () => {
    const { profile, answer, notes } = withOffer();
    profile.updateProfile('- I study law', profile.getProfile().version);
    expect(answer('everywhere').project).toBeNull();
    expect(notes()).toEqual({ project: '', everywhere: `- I study law\n\n${LINE}` });
    answer(null);
    expect(notes().everywhere).toBe('- I study law');
  });

  it('writes nothing when they pass', () => {
    const { answer, saved, notes } = withOffer();
    answer('dismissed');
    expect(saved()).toBe('dismissed');
    expect(notes()).toEqual({ project: '', everywhere: '' });
  });

  it('leaves a line they have reworded since, and does not offer it again', () => {
    const { db, project, answer, saved, notes } = withOffer();
    answer('project');
    db.updateProject(project.id, { tutorNote: 'Start with two examples.' });
    answer(null);
    expect(notes().project).toBe('Start with two examples.');
    expect(saved()).toBe('dismissed');
  });

  it('never takes out a line they had themselves', () => {
    const { db, project, answer, saved, notes } = withOffer();
    // Written by hand while the offer was open.
    db.updateProject(project.id, { tutorNote: `${LINE}\nIn French.` });
    answer('project');
    expect(notes().project).toBe(`${LINE}\nIn French.`);
    answer(null);
    expect(notes().project).toBe(`${LINE}\nIn French.`);
    expect(saved()).toBeNull();
    // Nor when they said yes a second time.
    answer('project');
    answer(null);
    expect(notes().project).toBe(`${LINE}\nIn French.`);
  });

  it('puts the line in the place of the words it corrects, and these back', () => {
    const old = 'Give me examples.';
    const { db, project, answer, saved, notes } = withOffer({ replaces: old });
    const before = `In French.\n${old}\nKeep it short.`;
    db.updateProject(project.id, { tutorNote: before });
    answer('project');
    expect(notes().project).toBe(`In French.\n${LINE}\nKeep it short.`);
    answer(null);
    expect(notes().project).toBe(before);
    expect(saved()).toBeNull();
    // Reworded meanwhile by the learner: there is nothing to put the old words in the place of.
    answer('project');
    const reworded = LINE.replace(/\.$/, ', and then hints.');
    db.updateProject(project.id, { tutorNote: reworded });
    answer(null);
    expect(notes().project).toBe(reworded);
    expect(saved()).toBe('dismissed');
  });

  it('adds the line when the words it corrects are gone by then, and takes out only that', () => {
    const { db, project, answer, notes } = withOffer({ replaces: 'Give me examples.' });
    db.updateProject(project.id, { tutorNote: 'In French.' });
    answer('project');
    expect(notes().project).toBe(`In French.\n\n${LINE}`);
    answer(null);
    expect(notes().project).toBe('In French.');
  });

  it('refuses when the note has no room, and keeps the offer', () => {
    const { db, profile, project, answer, saved } = withOffer();
    db.updateProject(project.id, { tutorNote: 'x'.repeat(PROJECT_TUTOR_NOTE_MAX_CHARS - 10) });
    expect(() => answer('project')).toThrow(/room/);
    profile.updateProfile('x'.repeat(PROFILE_PROMPT_MAX_CHARS), profile.getProfile().version);
    expect(() => answer('everywhere')).toThrow(/room/);
    expect(saved()).toBeNull();
  });

  it('makes a note shorter that has no room', () => {
    const old = `Give me ${'many '.repeat(20)}examples.`;
    const { profile, answer, notes } = withOffer({ replaces: old, where: 'everywhere' });
    const rest = `\n${'x'.repeat(PROFILE_PROMPT_MAX_CHARS)}`;
    profile.updateProfile(`${old}${rest}`, profile.getProfile().version);
    answer('everywhere');
    expect(notes().everywhere).toBe(`${LINE}${rest}`);
  });

  it('refuses a reply that offers nothing', () => {
    const { db, profile, threadId } = withOffer();
    const plain = db.insertMessage({ threadId, role: 'assistant', content: 'Hello.' });
    expect(() =>
      answerSuggestion({ db, profile }, { threadId, messageId: plain.id, answer: 'project' }),
    ).toThrow();
  });
});
