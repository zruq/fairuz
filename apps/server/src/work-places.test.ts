import type { WorkPlace } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { WHITEBOARD_ITEM } from './testing/our-plugins.ts';

function setUp() {
  const db = new FairuzDatabase(':memory:');
  const { id: projectId } = db.createProject({ name: 'French' });
  const chat = () =>
    db.createThread({
      projectId,
      scope: 'project',
      title: 'Numbers',
      resourceId: null,
      pageNum: null,
      pinned: false,
    }).id;
  const place = (source: WorkPlace['source'], partId: string, more: Partial<WorkPlace> = {}) =>
    db.work.save({
      source,
      partId,
      projectId,
      threadId: null,
      at: 0,
      noteId: null,
      boardId: null,
      again: false,
      round: 0,
      begun: [],
      finished: [],
      stepId: null,
      quizId: null,
      countedRunId: null,
      review: null,
      marks: [],
      startedAt: null,
      doneAt: null,
      seconds: 0,
      handIns: 0,
      reviews: 0,
      notRight: 0,
      ...more,
    });
  return { db, projectId, chat, place };
}

describe('where the learner is with their work', () => {
  const sheet = ({ db, projectId }: ReturnType<typeof setUp>, title: string) => {
    const { id } = db.items.create({ ...WHITEBOARD_ITEM, projectId, title });
    return { kind: 'plugin_item', id } as const;
  };

  it('is kept for each part of an item, and found by its chat', () => {
    const t = setUp();
    const { db, projectId, chat, place } = t;
    const [one, other] = [sheet(t, 'Sheet'), sheet(t, 'Another')];
    const threadId = chat();
    // Two of them can call a part the same.
    place(one, 'one', { threadId });
    place(other, 'one', { at: 1 });
    place(one, 'two', { review: 'open', marks: [{ line: '70:', ok: false }] });

    expect(db.work.ofChat(threadId)).toMatchObject({ source: one, partId: 'one' });
    expect(db.work.get(other, 'one')).toMatchObject({ at: 1, threadId: null });
    expect(db.work.of(one).map(({ partId }) => partId)).toEqual(['one', 'two']);
    expect(db.work.list(projectId)).toHaveLength(3);
    expect(db.work.list('another')).toEqual([]);
    expect(place(one, 'one', { threadId, at: 2 })).toMatchObject({ at: 2, threadId });
    expect(db.work.list()).toHaveLength(3);
  });

  it('goes with what it is a part of, and outlives its chat', () => {
    const t = setUp();
    const { db, chat, place } = t;
    const [one, other] = [sheet(t, 'Sheet'), sheet(t, 'Another')];
    const threadId = chat();
    place(one, 'one', { threadId, at: 3, noteId: 'note' });
    place(other, 'one');

    db.deleteThread(threadId);
    expect(db.work.of(one)).toMatchObject([{ threadId: null, at: 3, noteId: 'note' }]);
    db.items.delete(other.id);
    expect(db.work.list()).toHaveLength(1);
    db.items.delete(one.id);
    expect(db.work.list()).toEqual([]);
  });
});
