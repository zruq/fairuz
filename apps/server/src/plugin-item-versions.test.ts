import type { SetTutorChangeInput } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';

const DECK = { pluginId: 'flashcards', kind: 'deck' };
/** Its text says what is in it, and its data more than that, as a drawing's does. */
const cards = (...fronts: string[]) => ({
  data: JSON.stringify({ cards: fronts, version: Math.random() }),
  dataVersion: 1,
  markdown: fronts.join(', ') || null,
});

const open: FairuzDatabase[] = [];
afterEach(() => {
  for (const db of open.splice(0)) db.close();
});

function setup() {
  const db = new FairuzDatabase(':memory:');
  open.push(db);
  const { items } = db;
  const project = db.createProject({ name: 'Spanish' });
  const threadId = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'Chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
  }).id;
  const newDeck = (...fronts: string[]) => {
    const deck = items.create({ ...DECK, projectId: project.id, title: 'Verbs' });
    return fronts.length > 0 ? items.update(deck.id, cards(...fronts))!.item : deck;
  };
  const deck = newDeck('ser');
  const read = (id = deck.id) => items.saved(id).markdown;
  /** The replies of the chat so far; the last one is being written. */
  const replies = ['turn_1'];
  const reply = () => ({
    threadId,
    turnId: replies.at(-1),
    earlierTurnIds: replies.slice(0, -1),
  });
  /** `before` answers for what the learner did in the middle of the reply. */
  const tutor = (...fronts: string[]) => tutorWith(undefined, ...fronts)!;
  const tutorWith = (
    before: ReturnType<typeof cards> | 'as_it_was' | undefined,
    ...fronts: string[]
  ) => {
    const change = { content: cards(...fronts), reply: reply(), before };
    const done = items.changeByTutor(deck.id, change);
    return 'item' in done ? done.item : null;
  };
  const learner = (...fronts: string[]) => items.update(deck.id, cards(...fronts))!.item;
  /** Undo or Redo; with `later` for what the learner did since. Null while that is to be said. */
  const press = (
    tutorChange: 'in' | 'out',
    later?: SetTutorChangeInput['later'],
    itemId = deck.id,
  ) => {
    const done = items.setTutorChange({ itemId, tutorChange, later });
    return 'item' in done ? done.item : null;
  };
  return {
    db,
    items,
    project,
    threadId,
    deck,
    newDeck,
    read,
    replies,
    reply,
    tutor,
    tutorWith,
    learner,
    press,
  };
}

it('has its notes in each version, so that Undo brings back those from before', () => {
  const { items, deck, press, reply } = setup();
  const about = (pageNum: number) => ({ id: 'about', resourceId: 'book', pageNum, at: null });
  const notes = (pageNum: number) => [{ ...about(pageNum), text: null }];
  const signs = () => items.get(deck.id)!.signs;
  expect(signs()).toEqual([]);
  items.update(deck.id, { ...cards('ser'), notes: notes(3) });
  expect(signs()).toEqual([about(3)]);
  const change = { content: { ...cards('ser', 'estar'), notes: notes(4) }, reply: reply() };
  items.changeByTutor(deck.id, change);
  expect(signs()).toEqual([about(4)]);
  press('out');
  expect(signs()).toEqual([about(3)]);
  press('in');
  expect(signs()).toEqual([about(4)]);
  expect(items.copy({ itemId: deck.id, title: 'Copy' }).signs).toEqual([about(4)]);
  // Saved without one, it is about nothing.
  items.update(deck.id, cards('ir'));
  expect(signs()).toEqual([]);
});

describe('what the tutor changed in an item', () => {
  it('can be taken out and put back, as often as you like', () => {
    const { items, deck, read, tutor, press } = setup();
    expect(deck.tutorChange).toBeNull();
    const worked = items.get(deck.id)!.learnerUpdatedAt;
    expect(tutor('ser', 'ir').tutorChange).toBe('in');

    expect([press('out')!.tutorChange, read()]).toEqual(['out', 'ser']);
    // Asked for twice, it is done once.
    press('out');
    expect(read()).toBe('ser');
    expect(press('in')!.tutorChange).toBe('in');
    expect(read()).toBe('ser, ir');
    // None of this is work of the learner's, and the picture has to be made again.
    expect(items.get(deck.id)).toMatchObject({ learnerUpdatedAt: worked, imageStale: true });
  });

  it('goes back to how it was before the reply, whatever number of changes that made', () => {
    const { read, replies, tutor, learner, press } = setup();
    tutor('ser', 'ir');
    tutor('ser', 'ir', 'ver');
    press('out');
    expect(read()).toBe('ser');
    press('in');
    expect(read()).toBe('ser, ir, ver');

    // What an earlier reply did stays.
    replies.push('turn_2');
    tutor('ser', 'ir', 'ver', 'oír');
    tutor('ser', 'ir', 'ver', 'oír', 'dar');
    press('out');
    expect(read()).toBe('ser, ir, ver');

    // The learner took it out in the middle of that reply. What it does then is a change of its own.
    tutor('ser', 'ir', 'ver', 'estar');
    press('out');
    expect(read()).toBe('ser, ir, ver');
    // The next reply starts from what they went on to.
    learner('ser', 'ir', 'ver', 'mine');
    replies.push('turn_3');
    tutor('mine');
    press('out');
    expect(read()).toBe('ser, ir, ver, mine');
  });

  it('is one change for one reply, also when the learner did something in the middle of it', () => {
    const { items, deck, read, reply, tutor, tutorWith, learner, press } = setup();
    // The reply takes out a card of theirs as well.
    tutor('ir');
    const { data: since } = items.saved(deck.id);
    learner('ir', 'mine');
    const { data } = items.saved(deck.id);
    // Nothing of the tutor's is saved before it is known what becomes of that.
    const content = cards('ir', 'mine', 'ver');
    const other = expect.stringContaining('"cards":["ser"]') as string;
    expect(items.changeByTutor(deck.id, { content, reply: reply() })).toEqual({
      later: { data, since, other, versions: { data: 1, since: 1, other: 1 } },
    });
    expect(read()).toBe('ir, mine');

    // Its plugin put it into the version from before the reply.
    tutorWith(cards('ser', 'mine'), 'ir', 'mine', 'ver');
    expect(press('out')).not.toBeNull();
    expect(read()).toBe('ser, mine');
    expect(press('in')).not.toBeNull();
    expect(read()).toBe('ir, mine, ver');
  });

  it('asks before it goes back over what the learner did in the middle of a reply', () => {
    const { read, tutor, tutorWith, learner, press } = setup();
    tutor('ir');
    learner('ir', 'mine');
    expect(tutor('ir', 'mine', 'ver')).toBeNull();
    // Its plugin can't put it into the version from before the reply.
    tutorWith('as_it_was', 'ir', 'mine', 'ver');
    // And once more: that version stays the one from before all of it.
    tutor('ir', 'mine', 'ver', 'dar');
    expect(press('out')).toBeNull();
    press('out', 'goes');
    expect(read()).toBe('ser');
    press('in', 'goes');
    expect(read()).toBe('ir, mine, ver, dar');
  });

  it('is not offered for what the reply that made the item did to it', () => {
    const { items, project, replies, reply, press } = setup();
    const type = { ...DECK, projectId: project.id, title: 'Its own' };
    const change = (id: string, ...fronts: string[]) =>
      items.changeByTutor(id, { content: cards(...fronts), reply: reply() });
    const { id } = items.create({ ...type, content: cards('draft') }, reply());
    change(id, 'draft', 'mended');
    expect(items.get(id)!.tutorChange).toBeNull();
    // Nor when that reply is made again.
    replies.splice(0, 1, 'turn_1b');
    change(id, 'mended again');
    expect(items.get(id)!.tutorChange).toBeNull();

    replies.push('turn_2');
    change(id, 'more');
    press('out', undefined, id);
    expect(items.saved(id).markdown).toBe('mended again');

    // Unless the learner did something in it, which the reply could take out.
    const { id: used } = items.create({ ...type, content: cards('draft') }, reply());
    items.update(used, cards('draft', 'mine'));
    change(used, 'mended');
    press('out', undefined, used);
    expect(items.saved(used).markdown).toBe('draft, mine');
  });

  it('takes a reply that is made again for the same one', async () => {
    const { db, items, threadId, deck, read, replies, tutor, press } = setup();
    tutor('ser', 'ir');
    replies.push('turn_2');
    tutor('ser', 'ir', 'first try');
    // It takes the place of the one before, which is not in the chat any more.
    replies.splice(1, 1, 'turn_3');
    tutor('ser', 'ir', 'first try', 'second try');
    press('out');
    expect(read()).toBe('ser, ir');

    // Once another reply is there after it, the place of the one that is gone is taken.
    press('in');
    await new Promise((resolve) => setTimeout(resolve, 5));
    db.insertMessage({ threadId, role: 'assistant', content: 'Done.', turnId: 'turn_4' });
    replies.splice(1, 1, 'turn_4', 'turn_5');
    tutor('ser', 'ir', 'first try', 'second try', 'next');
    press('out');
    expect(read()).toBe('ser, ir, first try, second try');

    // A reply in another chat is never the same.
    const reply = { threadId: null, turnId: 'turn_3', earlierTurnIds: [] };
    items.changeByTutor(deck.id, { content: cards('elsewhere'), reply });
    press('out');
    expect(read()).toBe('ser, ir, first try, second try');
  });

  it('takes the ideas that the item is about along, and a copy has them too', () => {
    const { items, project, deck, reply, press } = setup();
    const about = (front: string, ...topics: string[]) => ({ ...cards(front), topics });
    items.update(deck.id, about('ser', 'Being'));
    items.changeByTutor(deck.id, {
      content: about('ir', 'Going', 'Being'),
      reply: reply(),
      before: undefined,
    });
    const named = () => items.topicsNamed(project.id);
    expect(named()).toEqual(['Going', 'Being']);
    press('out');
    expect(named()).toEqual(['Being']);
    press('in');
    expect(named()).toEqual(['Going', 'Being']);
    const copy = items.copy({ itemId: deck.id, title: 'Copy' });
    items.delete(deck.id);
    expect(named()).toEqual(['Going', 'Being']);
    // One that is about nothing any more says so.
    items.update(copy.id, cards('ser'));
    expect(named()).toEqual([]);
  });

  it('stays while what the learner did since would go with it, until that is settled', () => {
    const { items, deck, read, tutor, learner, press } = setup();
    const since = tutor('ser', 'ir') && items.saved(deck.id).data;
    const later = cards('ser', 'ir', 'mine');
    items.update(deck.id, later);
    const other = expect.stringContaining('"cards":["ser"]') as string;
    expect(items.setTutorChange({ itemId: deck.id, tutorChange: 'out' })).toEqual({
      later: { data: later.data, since, other, versions: { data: 1, since: 1, other: 1 } },
    });
    expect(read()).toBe('ser, ir, mine');
    expect(items.get(deck.id)!.tutorChange).toBe('in');

    // Its plugin takes out only what the tutor changed.
    press('out', cards('ser', 'mine'));
    expect(read()).toBe('ser, mine');
    // Nothing is only in one of them now, so the two just trade places.
    expect([press('in')!.tutorChange, read()]).toEqual(['in', 'ser, ir, mine']);
    expect([press('out')!.tutorChange, read()]).toEqual(['out', 'ser, mine']);

    // The same the other way round.
    learner('ser', 'mine', 'more');
    expect(press('in')).toBeNull();
    press('in', cards('ser', 'ir', 'mine', 'more'));
    expect(read()).toBe('ser, ir, mine, more');
  });

  it('takes along what the learner did since once they were told, which can come back', () => {
    const { read, replies, tutor, learner, press } = setup();
    tutor('ser', 'ir');
    learner('ser', 'ir', 'mine');
    press('out', 'goes');
    expect(read()).toBe('ser');
    // They may have deleted something before that, which is back now. Nobody knows, so it asks.
    expect(press('in')).toBeNull();
    press('in', 'goes');
    expect(read()).toBe('ser, ir, mine');
    // It is theirs again, so it does not go without a word now either.
    expect(press('out')).toBeNull();
    // Nor with the next reply.
    replies.push('turn_2');
    tutor('new');
    press('out');
    expect(read()).toBe('ser, ir, mine');
  });

  it('asks nothing when the learner took back what they did, or did nothing', () => {
    const { items, deck, read, tutor, learner, press } = setup();
    tutor('ser', 'ir');
    const { data } = items.saved(deck.id);
    // A view can say once more what it has.
    items.update(deck.id, { data: data!, dataVersion: 1, markdown: 'ser, ir' });
    learner('ser', 'ir', 'mine');
    items.update(deck.id, { data: data!, dataVersion: 1, markdown: 'ser, ir' });
    expect(press('out')).not.toBeNull();
    expect(read()).toBe('ser');
  });

  it('is kept with what the learner did last before it', () => {
    const { items, deck, read, press } = setup();
    items.changeByTutor(deck.id, { learner: cards('typed just now'), content: cards('ir') });
    press('out');
    expect(read()).toBe('typed just now');
  });

  it('is out as well when the view’s own undo took it out', () => {
    const { items, deck, read, tutor, learner, press } = setup();
    const before = items.saved(deck.id);
    tutor('ser', 'ir');
    items.update(deck.id, { ...before, data: before.data!, dataVersion: 1 });
    expect(items.get(deck.id)!.tutorChange).toBe('out');
    press('in');
    expect(read()).toBe('ser, ir');
    // The same words are enough. More than that can have changed, so it may be work of theirs.
    expect(learner('ser').tutorChange).toBe('out');
    expect(press('in')).toBeNull();
    // A redo there puts it back in.
    expect(learner('ser', 'ir').tutorChange).toBe('in');
  });

  it('can leave an item as empty as it was', () => {
    const { items, project, press } = setup();
    const { id } = items.create({ ...DECK, projectId: project.id, title: 'New' });
    items.changeByTutor(id, { content: cards('ir') });
    expect(press('out', undefined, id)).toMatchObject({ dataVersion: null });
    expect(items.saved(id)).toEqual({ data: null, markdown: null });
  });

  it('is out as well when the view’s own undo leaves nothing in one that was new', () => {
    const { items, project, press } = setup();
    const { id } = items.create({ ...DECK, projectId: project.id, title: 'New' });
    items.changeByTutor(id, { content: cards('ir') });
    // Its plugin has words and data for that too.
    const empty = { data: '{"cards":[],"colour":"red"}', dataVersion: 1, markdown: 'No cards.' };
    const notYet = { ...empty, data: '{"cards":[""]}' };
    expect(items.update(id, notYet)!.item.tutorChange).toBe('in');
    expect(items.update(id, { ...empty, isEmpty: true })!.item.tutorChange).toBe('out');
    expect(items.saved(id)).toEqual({ data: empty.data, markdown: 'No cards.' });
    press('in', undefined, id);
    press('out', undefined, id);
    expect(items.saved(id).data).toBe(empty.data);
  });

  it('can’t be undone where the tutor made the item, nor after a week', () => {
    const { db, items, project, deck, tutor, press } = setup();
    const made = items.create(
      { ...DECK, projectId: project.id, title: 'Its own', content: cards('ir') },
      {},
    );
    expect(made.tutorChange).toBeNull();
    expect(() => press('out', undefined, made.id)).toThrow();

    tutor('ser', 'ir');
    const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    items.versions.prune(inDays(6));
    expect(items.get(deck.id)!.tutorChange).toBe('in');
    items.versions.prune(inDays(8));
    expect(items.get(deck.id)!.tutorChange).toBeNull();

    tutor('ser', 'ir');
    items.delete(deck.id);
    expect(db.db.prepare('SELECT count(*) AS n FROM plugin_item_versions').get()).toEqual({ n: 0 });
  });

  it('keeps only the newest of large ones', () => {
    const { items, newDeck } = setup();
    const large = 'x'.repeat(19_000_000);
    const content = { data: JSON.stringify({ large }), dataVersion: 1, markdown: null };
    const decks = Array.from({ length: 7 }, () => newDeck().id);
    for (const id of decks) {
      items.update(id, content);
      items.changeByTutor(id, { content: cards('ir') });
    }
    const kept = decks.filter((id) => items.get(id)!.tutorChange === 'in');
    expect(kept).toEqual(decks.slice(2));
    // 266 million characters take a while on a busy computer.
  }, 30_000);
});

/** Each of these lost something without a word once. `~` is in the data and not in the Markdown. */
describe('work of the learner’s that was lost before', () => {
  const by = (...fronts: string[]) => ({
    ...cards(...fronts),
    markdown: fronts.filter((front) => !front.endsWith('~')).join(', ') || null,
  });
  const start = (...fronts: string[]) => {
    const { items, deck } = setup();
    const save = (content: ReturnType<typeof cards>) => items.update(deck.id, content);
    save(by(...fronts));
    return {
      items,
      id: deck.id,
      save,
      now: () => (JSON.parse(items.saved(deck.id).data!) as { cards: string[] }).cards,
      content: () => ({ ...items.saved(deck.id), dataVersion: 1 }) as ReturnType<typeof cards>,
      tutor: (...now: string[]) => items.changeByTutor(deck.id, { content: by(...now) }),
      press: (tutorChange: 'in' | 'out', later?: SetTutorChangeInput['later']) =>
        'item' in items.setTutorChange({ itemId: deck.id, tutorChange, later }),
    };
  };

  it.each(['the same data', 'the same Markdown'])(
    'is what the view’s own undo brought back together with the tutor’s change, with %s',
    (how) => {
      const t = start('A', 'B~');
      t.tutor('A', 'B~', 'T');
      const whole = t.content();
      t.press('out');
      t.save(by('A'));
      // Ctrl+Z, twice.
      t.save(how === 'the same data' ? whole : by('A', 'B~', 'T'));
      expect(t.items.get(t.id)!.tutorChange).toBe('in');
      if (!t.press('out')) t.press('out', by('A', 'B~'));
      expect(t.now()).toEqual(['A', 'B~']);
      t.tutor('A', 'B~', 'T2');
      t.press('out');
      expect(t.now()).toEqual(['A', 'B~']);
    },
  );

  it('is what was there before Discard, all of it', () => {
    const t = start('A');
    const opened = t.content();
    t.save(by('A', 'B'));
    t.tutor('A', 'B', 'T');
    t.save(by('A', 'B', 'T', 'C'));
    t.items.discard(t.id, opened);
    // What B is to the two is not known, so no plugin is asked to work it out.
    expect(t.items.setTutorChange({ itemId: t.id, tutorChange: 'in' })).toMatchObject({
      later: { since: null },
    });
    t.press('in', 'goes');
    expect(t.now()).toEqual(['A', 'B', 'T', 'C']);
  });

  it('is what came back after a Discard to something with the same Markdown', () => {
    const t = start('mine');
    t.tutor('mine', 'T');
    const opened = t.content();
    t.save(by('mine', 'T', 'line~'));
    expect(t.press('out')).toBe(false);
    t.press('out', by('mine', 'line~'));
    t.items.discard(t.id, opened);
    expect(t.now()).toEqual(['mine', 'T']);
    t.press('out', 'goes');
    expect(t.now()).toEqual(['mine', 'line~']);
    expect(t.press('in')).toBe(false);
    expect(t.now()).toEqual(['mine', 'line~']);
  });
});

describe('Discard', () => {
  it('goes back all the way, and what the tutor changed can be brought back', () => {
    const { items, deck, read, replies, tutor, learner, press } = setup();
    const { data } = items.saved(deck.id);
    tutor('ser', 'ir');
    learner('ser', 'ir', 'mine');
    const discarded = items.discard(deck.id, { data: data!, dataVersion: 1, markdown: 'ser' });
    expect([discarded.tutorChange, read()]).toEqual(['out', 'ser']);
    press('in', 'goes');
    expect(read()).toBe('ser, ir, mine');
    // It is the learner's work too, so the next reply does not cost it.
    replies.push('turn_2');
    tutor('new');
    press('out');
    expect(read()).toBe('ser, ir, mine');
  });

  it('does not lose what it brought back', () => {
    const { items, deck, read, tutor, learner, press } = setup();
    // They opened it with both, took one out, and then the tutor changed it.
    learner('ser', 'mine');
    learner('ser');
    tutor('ser', 'ir');
    items.discard(deck.id, cards('ser', 'mine'));
    expect(press('in')).toBeNull();
    press('in', cards('ser', 'mine', 'ir'));
    expect(read()).toBe('ser, mine, ir');
  });

  it('works where the version from before is not kept anymore, and back to nothing', () => {
    const { items, deck, read, tutor, press } = setup();
    tutor('ser', 'ir');
    items.versions.prune(new Date('2099-01-01'));
    items.discard(deck.id, null);
    expect(read()).toBeNull();
    press('in');
    expect(read()).toBe('ser, ir');
  });
});

describe('what the tutor hears of it', () => {
  it('is where its change is, once, and again when the messages that said so are gone', () => {
    const { items, deck, threadId, tutor, press } = setup();
    const { versions } = items;
    tutor('ser', 'ir');
    expect(versions.news(threadId, [])).toEqual([]);

    press('out');
    const news = versions.news(threadId, ['m1']);
    expect(news).toEqual([{ itemId: deck.id, tutorChange: 'out' }]);
    versions.told(news, 'm2');
    expect(versions.news(threadId, ['m1', 'm2'])).toEqual([]);
    // Sent again, the message says it again.
    expect(versions.news(threadId, ['m1'])).toEqual(news);

    press('in');
    expect(versions.news(threadId, ['m1', 'm2'])).toEqual([{ itemId: deck.id, tutorChange: 'in' }]);
    expect(versions.news(threadId, ['m1'])).toEqual([]);
    expect(versions.news('another chat', [])).toEqual([]);
  });
});

describe('an item in a note', () => {
  it('tells the window when it is taken out, brought back or handed on', () => {
    const { db, items, project } = setup();
    const moved: string[] = [];
    items.onMoved = (projectId) => moved.push(projectId);
    const note = db.createNotePage({ projectId: project.id, title: 'Notes' });
    const made = { ...DECK, id: 'pi_0123456789ab', projectId: project.id, title: 'Deck' };
    items.createInNote({ ...made, notePageId: note.id });
    const block = { type: 'pluginItem', attrs: { ...DECK, itemId: made.id } };
    const save = (...content: object[]) =>
      db.updateNotePage(note.id, { content: JSON.stringify({ type: 'doc', content }) });

    save(block);
    expect(moved).toEqual([]);
    save({ type: 'paragraph' });
    expect(moved).toEqual([project.id]);
    expect(items.list(project.id).some(({ id }) => id === made.id)).toBe(false);
    // Its last change still gets there.
    items.update(made.id, cards('last'));
    save(block);
    expect(moved).toHaveLength(2);
    expect(items.saved(made.id).markdown).toBe('last');
    db.deleteNotePage(note.id);
    expect(moved).toHaveLength(3);
  });
});
