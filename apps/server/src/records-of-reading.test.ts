import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';

const databases: FairuzDatabase[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  vi.useRealTimers();
});

function setUp() {
  const db = new FairuzDatabase(':memory:');
  databases.push(db);
  const project = db.createProject({ name: 'Rome' });
  const file = db.insertResource({
    projectId: project.id,
    title: 'Livy',
    sha256: 'sha',
    filePath: '/nowhere/livy.pdf',
    captureProfile: 'text_first',
    pageCount: 300,
    toc: [],
  });
  const all = (sql: string) =>
    db.db
      .prepare(sql)
      .all()
      .map((row) => Object.values(row));
  const chat = () =>
    db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
  return { db, project, file, all, chat };
}

describe('what was read and what was open', () => {
  it('adds up the time with a page by day, and forgets it with the file', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 23, 50) });
    const { db, file, all } = setUp();
    db.recordReading(file.id, 12, 30);
    db.recordReading(file.id, 12, 15);
    db.recordReading(file.id, 13, 30);
    vi.setSystemTime(new Date(2026, 11, 25, 0, 10));
    db.recordReading(file.id, 12, 20);
    expect(all('SELECT page_num, day, seconds FROM reading_time ORDER BY day, page_num')).toEqual([
      [12, '2026-12-24', 45],
      [13, '2026-12-24', 30],
      [12, '2026-12-25', 20],
    ]);
    // It does not say where they left off.
    expect(db.getResource(file.id)?.lastPage).toBeNull();
    db.deleteResource(file.id);
    expect(all('SELECT * FROM reading_time')).toEqual([]);
    expect(db.recordReading(file.id, 12, 30)).toBe(false);
  });

  it('keeps what was open with a message and a new note, without the text selected in it', () => {
    const { db, project, file, all, chat } = setUp();
    const thread = chat();
    const view = { kind: 'pdf', resourceId: file.id, pageNum: 12 } as const;
    const selection = {
      captureKind: 'text_highlight',
      extractedText: 'Arma virumque cano',
    } as const;
    db.insertMessage({
      threadId: thread.id,
      role: 'user',
      content: 'Why?',
      view: { ...view, selection },
    });
    db.insertMessage({ threadId: thread.id, role: 'assistant', content: 'Because.' });
    db.createNotePage({ projectId: project.id, view });
    db.createNotePage({ projectId: project.id });
    const kept = JSON.stringify(view);
    expect(all('SELECT view_json FROM messages ORDER BY rowid')).toEqual([[kept], [null]]);
    expect(all('SELECT view_json FROM note_pages ORDER BY rowid')).toEqual([[kept], [null]]);
  });

  it('keeps an item of a plugin that was open, also once that is gone', () => {
    const { db, project, file, all, chat } = setUp();
    const thread = chat();
    const type = { pluginId: 'whiteboards', kind: 'board' };
    const { id: itemId } = db.items.create({ ...type, projectId: project.id, title: 'Rome' });
    const beside = { resourceId: file.id, pageNum: 12 };
    const view = { kind: 'plugin_item', itemId, beside } as const;
    db.insertMessage({ threadId: thread.id, role: 'user', content: 'Why?', view });
    const note = db.createNotePage({ projectId: project.id, view });
    db.items.delete(itemId);
    const kept = JSON.stringify(view);
    expect(all('SELECT view_json FROM messages')).toEqual([[kept]]);
    expect(all('SELECT view_json FROM note_pages')).toEqual([[kept]]);
    // Neither needs it to open.
    expect(db.listMessages(thread.id)).toMatchObject([{ content: 'Why?' }]);
    expect(db.getNotePageDetail(note.id)).toMatchObject({ notePage: { id: note.id } });
  });
});
