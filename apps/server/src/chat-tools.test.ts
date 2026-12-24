import { WORK_SKILL_ID } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';
import { join } from 'node:path';
import { CHAT_READ_MAX_CHARS, type readChat, UNTRUSTED_CHAT_HEADER } from './tools/chat-tools.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

type Read = ReturnType<typeof readChat>;

function setUp() {
  const dir = createTestDir('chat-tools-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
  });
  const project = db.createProject({ name: 'Algebra' });
  const chat = (title: string, texts: string[] = [], projectId = project.id) => {
    const { id } = db.createThread({
      projectId,
      scope: 'project',
      title,
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    texts.forEach((content, i) =>
      db.insertMessage({ threadId: id, role: i % 2 ? 'assistant' : 'user', content }),
    );
    return id;
  };
  const here = chat('This chat', ['Cosets again']);
  const scope = { projectId: project.id, threadId: here, turnId: 't1' };
  const run = (tool: string, input: object) => executor.execute(scope, tool, input);
  const read = async (input: object) => (await run('read_chat', input)).output as Read;
  return { db, chat, run, read };
}

describe('read_chat', () => {
  it('reads who said what, and leaves out a turn the tutor began', async () => {
    const { db, chat, read } = setUp();
    const id = chat('Groups');
    const say = (message: { role: 'user' | 'assistant'; content: string; skillId?: string }) =>
      db.insertMessage({ threadId: id, ...message });
    say({ role: 'user', content: '', skillId: WORK_SKILL_ID });
    say({ role: 'assistant', content: 'Shall we begin?' });
    say({ role: 'user', content: 'Yes' });
    const out = await read({ chatId: id });
    expect(out.warning).toBe(UNTRUSTED_CHAT_HEADER);
    expect(out.messages).toMatchObject([
      { number: 2, from: 'tutor', text: 'Shall we begin?' },
      { number: 3, from: 'learner', text: 'Yes' },
    ]);
    expect(out).not.toHaveProperty('earlierMessages');
    expect(out).not.toHaveProperty('nextMessage');
  });

  it('gives the end of a long chat, and the rest from a message on', async () => {
    const { chat, read } = setUp();
    const long = (c: string) => c.repeat(CHAT_READ_MAX_CHARS / 2 - 100);
    const id = chat('Long', [long('a'), long('b'), long('c'), long('d'), long('e')]);
    const end = await read({ chatId: id });
    expect(end.messages.map((m) => m.number)).toEqual([4, 5]);
    expect(end).toMatchObject({ earlierMessages: 3 });
    const start = await read({ chatId: id, fromMessage: 1 });
    expect(start.messages.map((m) => m.number)).toEqual([1, 2]);
    expect(start).toMatchObject({ nextMessage: 3 });
  });

  it('cuts a message that alone is too long', async () => {
    const { chat, read } = setUp();
    const id = chat('Pasted', ['x'.repeat(CHAT_READ_MAX_CHARS * 2)]);
    const [message] = (await read({ chatId: id })).messages;
    expect(message?.text.length).toBeLessThan(CHAT_READ_MAX_CHARS + 20);
    expect(message?.text).toContain('(cut)');
  });

  it('refuses chats of other projects and messages that are not there', async () => {
    const { db, chat, run } = setUp();
    const other = db.createProject({ name: 'Private' });
    const foreign = chat('Secret', ['Do not read'], other.id);
    const refused = await run('read_chat', { chatId: foreign });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.output)).not.toContain('Do not read');
    const own = chat('Mine', ['Hello']);
    expect((await run('read_chat', { chatId: own, fromMessage: 9 })).isError).toBe(true);
  });
});
