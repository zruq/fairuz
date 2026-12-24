import type { PluginMarginNote } from '@fairuz/contracts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { MarginNotes } from './plugin-items/margin-notes.ts';
import { LibraryService } from './resources/library-service.ts';
import { textPdf } from './test-pdf.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

const PAGES = [
  ['Kinds of States', 'All states are republics or principalities.'],
  ['Fortune', 'Cesare Borgia acquired his state by the fortune of his father.'],
  ['Soldiers', 'Mercenaries are useless and dangerous.'],
];

type Note = Omit<PluginMarginNote, 'resourceId'> & { resourceId?: string };

const BORGIA: Note = {
  id: 'borgia',
  pageNum: 2,
  at: { firstWords: 'Cesare Borgia acquired', lastWords: 'of his father' },
  text: 'His father was the pope.',
};
const SOLDIERS: Note = {
  id: 'soldiers',
  pageNum: 3,
  at: { firstWords: 'Mercenaries are useless' },
  text: 'They worked by contract.',
};

async function setUp() {
  const dir = createTestDir('margin-notes-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const library = new LibraryService(db, paths, new PdfiumService());
  /** What the window is told: that the marks of a file changed, or which notes are there. */
  const heard: string[] = [];
  /** What it has of the margins: it only asks for the marks when it is told to. */
  let asSeen: unknown[] = [];
  const notes = new MarginNotes({
    db,
    library,
    onMarksChanged: (_projectId, resourceId) => {
      heard.push(resourceId);
      asSeen = margin();
    },
    onChanged: () => heard.push('notes'),
  });
  db.items.onNotes = (projectId) => void notes.look(projectId);
  const project = db.createProject({ name: 'Politics' });
  const add = async (name: string, content: string | Uint8Array, projectId = project.id) => {
    const sourcePath = join(dir, name);
    writeFileSync(sourcePath, content);
    return library.importResource({ projectId, sourcePath, title: name });
  };
  const book = await add('prince.pdf', textPdf(PAGES));

  const contentOf = (of: readonly Note[]) => ({
    data: JSON.stringify({ notes: of }),
    dataVersion: 1,
    markdown: null,
    notes: of.map((note) => ({ resourceId: book.id, ...note })),
  });
  const type = { pluginId: 'glossary', kind: 'glossary' };
  const make = async (of: readonly Note[], pluginId = type.pluginId) => {
    const input = { ...type, pluginId, projectId: project.id, title: 'List' };
    const item = db.items.create({ ...input, content: contentOf(of) });
    await notes.look(project.id);
    return item.id;
  };
  const change = async (itemId: string, of: readonly Note[]) => {
    db.items.update(itemId, contentOf(of));
    await notes.look(project.id);
  };
  const marks = () => db.listCrops({ projectId: project.id, kind: 'marks' });
  /** What stands in the margins, by page. */
  const margin = () =>
    marks()
      .map(({ pageNum, marginNote }) => [pageNum, marginNote?.text])
      .toSorted(([a], [b]) => Number(a) - Number(b));
  /** As the learner does, with the button in the card. */
  const press = async (to: 'removed' | 'mark', pageNum: number) => {
    const all = db.db.prepare('SELECT id FROM crops WHERE page_num = ?').all(pageNum);
    const ids = (all as { id: string }[]).map(({ id }) => id);
    notes.marksChanged(await library.changeMarks(ids, to), to);
    await notes.look(project.id);
  };
  const turn = async (isOn: boolean) => {
    db.updateAppSettings({ plugins: { glossary: isOn } });
    await notes.lookEverywhere();
  };
  return {
    seen: () => asSeen,
    db,
    library,
    notes,
    project,
    book,
    add,
    contentOf,
    make,
    change,
    marks,
    margin,
    press,
    turn,
    heard,
  };
}

describe('the notes of an item', () => {
  it('stand at their passages, and at the top where that is not found', async () => {
    const { make, marks, margin, notes, project, book, heard } = await setUp();
    const lost = {
      ...SOLDIERS,
      id: 'lost',
      at: { firstWords: 'Nobody wrote this' },
      text: 'Lost.',
    };
    const itemId = await make([
      BORGIA,
      lost,
      { id: 'page', pageNum: 1, at: null, text: 'About it all.' },
      { id: 'none', pageNum: 9, at: null, text: 'There is no such page.' },
    ]);
    expect(margin()).toEqual([
      [1, 'About it all.'],
      [2, 'His father was the pope.'],
      [3, 'Lost.'],
    ]);
    const byPage = new Map(marks().map((crop) => [crop.pageNum, crop]));
    expect(byPage.get(2)).toMatchObject({
      captureKind: 'text_highlight',
      extractedText: expect.stringMatching(/^Cesare Borgia .* of his father/),
      marginNote: { pluginId: 'glossary', said: '' },
    });
    expect(byPage.get(3)).toMatchObject({ captureKind: 'crop', spot: { bbox: { y: 0.04 } } });
    expect(new Set(heard)).toEqual(new Set([book.id, 'notes']));
    // Which note it is of, before there is one to press.
    expect(heard.lastIndexOf('notes')).toBeLessThan(heard.lastIndexOf(book.id));
    expect(notes.list(project.id)).toEqual(
      ['borgia', 'lost', 'page'].map((noteId) => ({
        itemId,
        noteId,
        cropId: expect.any(String) as string,
        goesWithItem: true,
      })),
    );
  });

  it('are where they are in a text as well, also at a picture that is not there', async () => {
    const { make, marks, add } = await setUp();
    const text = await add('notes.md', '# One\n\nA ring has two operations.\n');
    const of = { resourceId: text.id, pageNum: 1 };
    await make([
      { ...of, id: 'ring', at: { firstWords: 'A ring has' }, text: 'Not a wedding ring.' },
      { ...of, id: 'picture', at: { picture: 4 }, text: 'A drawing.' },
    ]);
    expect(marks().map(({ spot, extractedText }) => [spot.in, extractedText])).toEqual([
      ['text', 'A ring has'],
      ['text', expect.stringMatching(/^One/)],
    ]);
  });

  it('are at the exact place that was selected, or at the first of several', async () => {
    const { make, marks, library, book, add } = await setUp();
    const twice = await add(
      'twice.pdf',
      textPdf([['A state.', 'Another state.', 'The last state.']]),
    );
    const [first] = await library.placesToMark(twice, [{ pageNum: 1, firstWords: 'state' }], {
      takesFirst: true,
    });
    const [last] = await library.placesToMark(twice, [{ pageNum: 1, firstWords: 'last state' }]);
    if (!first || !last || !('spot' in first) || !('spot' in last)) throw new Error('not found');
    const of = { resourceId: twice.id, pageNum: 1 };
    const words = 'last state';
    await make([
      { ...of, id: 'word', at: { firstWords: 'state' }, text: 'The word.' },
      { ...of, id: 'exact', at: { spot: last.spot.spot as never, words }, text: 'This one.' },
      // Of another file, whose pages are fewer.
      { ...of, id: 'gone', pageNum: 4, at: { spot: last.spot.spot as never, words }, text: 'No.' },
      // A place in a text is none in a PDF.
      {
        id: 'text',
        resourceId: book.id,
        pageNum: 1,
        at: { spot: { in: 'text', part: 0, start: 0, end: 4 }, words: 'Kind' },
        text: 'At the top.',
      },
    ]);
    const found = marks().map(({ spot, extractedText, marginNote }) => [
      marginNote?.text,
      extractedText,
      spot,
    ]);
    expect(found).toEqual([
      ['The word.', first.text, first.spot.spot],
      ['This one.', 'last state', last.spot.spot],
      ['At the top.', '', expect.objectContaining({ boxes: [] })],
    ]);
    const text = await add('twice.md', 'A ring and a ring.\n\nThe ring.\n');
    await make([
      { id: 'r', resourceId: text.id, pageNum: 1, at: { firstWords: 'ring' }, text: 'R' },
    ]);
    expect(marks().at(-1)).toMatchObject({
      extractedText: 'ring',
      captureKind: 'text_highlight',
    });
  });

  it('follow what is in the item, with one search for each place', async () => {
    const { make, change, margin, library } = await setUp();
    const itemId = await make([BORGIA]);
    const looks = vi.spyOn(library, 'placesToMark');
    await change(itemId, [{ ...BORGIA, text: 'The pope’s son.' }]);
    expect(margin()).toEqual([[2, 'The pope’s son.']]);
    expect(looks).not.toHaveBeenCalled();
    await change(itemId, [{ ...BORGIA, pageNum: 3, at: SOLDIERS.at }]);
    expect(margin()).toEqual([[3, 'His father was the pope.']]);
    await change(itemId, []);
    expect(margin()).toEqual([]);
    expect(looks).toHaveBeenCalledTimes(1);
  });

  it('go and come back with Undo of what the tutor did', async () => {
    const { db, notes, project, make, contentOf, margin, seen } = await setUp();
    const itemId = await make([BORGIA]);
    const both = (there: unknown[]) => {
      expect(margin()).toEqual(there);
      // A window that is open shows the same.
      expect(seen()).toEqual(there);
    };
    db.items.changeByTutor(itemId, { content: contentOf([SOLDIERS]), reply: { turnId: 't' } });
    await notes.look(project.id);
    both([[3, 'They worked by contract.']]);
    db.items.setTutorChange({ itemId, tutorChange: 'out' });
    await notes.look(project.id);
    both([[2, 'His father was the pope.']]);
    db.items.setTutorChange({ itemId, tutorChange: 'in' });
    await notes.look(project.id);
    both([[3, 'They worked by contract.']]);
    // Of one that was only taken out, the mark is as it was.
    db.items.changeByTutor(itemId, { content: contentOf([]), reply: { turnId: 'u' } });
    await notes.look(project.id);
    both([]);
    db.items.setTutorChange({ itemId, tutorChange: 'out' });
    await notes.look(project.id);
    both([[3, 'They worked by contract.']]);
  });

  it('are out of sight while the plugin is off, also when Fairuz starts anew meanwhile', async () => {
    const { db, make, margin, turn } = await setUp();
    await make([BORGIA]);
    await make([SOLDIERS], 'calendar');
    await turn(false);
    expect(margin()).toEqual([[3, 'They worked by contract.']]);
    db.forgetRemovedCrops();
    await turn(true);
    expect(margin()).toEqual([
      [2, 'His father was the pope.'],
      [3, 'They worked by contract.'],
    ]);
  });

  it('go when the item is deleted, but not what the learner wrote or asked about', async () => {
    const { db, notes, project, make, marks, margin } = await setUp();
    const about = { id: 'states', pageNum: 1, at: null, text: 'Two kinds.' };
    const itemId = await make([about, BORGIA, SOLDIERS]);
    const [states, borgia] = [1, 2].map((page) => marks().find((one) => one.pageNum === page)!);
    db.setMarginNote(borgia!.id, { text: 'His father was the pope.', said: 'Alexander!' });
    const chat = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'x',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    db.attachCropToThread(states!.id, chat.id, { queued: false });
    expect(notes.list(project.id).map(({ goesWithItem }) => goesWithItem)).toEqual([
      true,
      false,
      true,
    ]);

    db.items.delete(itemId);
    await notes.look(project.id);
    expect(margin()).toEqual([[2, 'His father was the pope.']]);
    expect(db.getCrop(states!.id)).toMatchObject({ onlyAsked: true, marginNote: null });
    expect(notes.list(project.id)).toEqual([]);
  });

  it('keep what the learner wrote beside them, whatever they say next', async () => {
    const { db, make, change, marks, turn } = await setUp();
    const itemId = await make([BORGIA]);
    db.setMarginNote(marks()[0]!.id, { text: 'x', said: 'Alexander!' });
    const said = () => marks().map(({ marginNote }) => [marginNote?.text, marginNote?.said]);
    await change(itemId, [{ ...BORGIA, text: 'The pope’s son.' }]);
    expect(said()).toEqual([['The pope’s son.', 'Alexander!']]);
    await turn(false);
    expect(said()).toEqual([['The pope’s son.', 'Alexander!']]);
    await turn(true);
    await change(itemId, []);
    expect(said()).toEqual([['The pope’s son.', 'Alexander!']]);
  });

  it('are only in files of its project, and in none that was deleted', async () => {
    const { db, library, notes, project, add, make, margin, book } = await setUp();
    const elsewhere = db.createProject({ name: 'Other' });
    const other = await add('other.pdf', textPdf(PAGES), elsewhere.id);
    await make([{ ...BORGIA, resourceId: other.id }, SOLDIERS]);
    expect(margin()).toEqual([[3, 'They worked by contract.']]);
    expect(db.listCrops({ projectId: elsewhere.id, kind: 'marks' })).toEqual([]);
    library.deleteResource(book.id);
    await notes.look(project.id);
    expect(notes.list(project.id)).toEqual([]);
  });

  it('are looked for again once the text of a scan was read, or the file is back', async () => {
    const { notes, project, book, library, make, marks } = await setUp();
    const places = library.placesToMark.bind(library);
    const look = vi.spyOn(library, 'placesToMark');
    look.mockResolvedValueOnce([{ problem: { status: 'no_text' } }] as never);
    await make([BORGIA]);
    expect(marks()[0]).toMatchObject({ captureKind: 'crop' });
    look.mockImplementation(places);
    // Not for each page of a long scan: only for its own, and where it can go on.
    look.mockClear();
    notes.pageRead(project.id, book.id, 1);
    await notes.look(project.id);
    expect(look).not.toHaveBeenCalled();
    notes.pageRead(project.id, book.id, 2);
    await notes.look(project.id);
    expect(marks()).toMatchObject([{ captureKind: 'text_highlight' }]);

    look.mockRejectedValueOnce(new Error('It is missing.'));
    await make([SOLDIERS]);
    expect(marks()).toHaveLength(1);
    await notes.look(project.id);
    expect(marks()).toHaveLength(2);
  });

  it('stay at the top of a page while they are looked for on it again', async () => {
    const { notes, project, book, library, make, margin, heard } = await setUp();
    await make([{ ...BORGIA, at: { firstWords: 'Nobody wrote this' } }]);
    const top = [[2, 'His father was the pope.']];
    expect(margin()).toEqual(top);
    heard.length = 0;
    const places = library.placesToMark.bind(library);
    const look = vi.spyOn(library, 'placesToMark').mockImplementation((...asked) => {
      expect(margin()).toEqual(top);
      return places(...asked);
    });
    notes.pageRead(project.id, book.id, 2);
    await notes.look(project.id);
    expect(look).toHaveBeenCalledTimes(1);
    expect(margin()).toEqual(top);
    // Nothing about it changed, so a card that is open stays.
    expect(heard).not.toContain(book.id);
    // And that is all there is to look for.
    await notes.look(project.id);
    expect(look).toHaveBeenCalledTimes(1);
  });

  it('come back with Undo when they were taken off while they were looked for', async () => {
    const { notes, project, book, library, make, margin, press } = await setUp();
    await make([{ ...BORGIA, at: { firstWords: 'Nobody wrote this' } }]);
    const [{ cropId } = { cropId: '' }] = notes.list(project.id);
    const places = library.placesToMark.bind(library);
    vi.spyOn(library, 'placesToMark').mockImplementationOnce(async (file, _marks, how) => {
      notes.marksChanged(await library.changeMarks([cropId], 'removed'), 'removed');
      // The page has the passage now.
      return places(file, [{ pageNum: 2, firstWords: 'Cesare Borgia acquired' }], how);
    });
    notes.pageRead(project.id, book.id, 2);
    await notes.look(project.id);
    await notes.look(project.id);
    expect(margin()).toEqual([]);
    await press('mark', 2);
    expect(margin()).toEqual([[2, 'His father was the pope.']]);
  });

  it('wait for a text that can’t be read just now, whatever they need of it', async () => {
    const { add, library, notes, make, margin } = await setUp();
    const text = await add('notes.md', '# One\n\nA ring has two operations.\n');
    const of = { resourceId: text.id, pageNum: 1 };
    const exact = { spot: { in: 'text' as const, part: 0, start: 3, end: 8 }, words: 'A ring' };
    const open = vi.spyOn(library.texts, 'open').mockResolvedValue(null);
    open.mockClear();
    await make([
      { ...of, id: 'page', at: null, text: 'About the page.' },
      { ...of, id: 'exact', at: exact, text: 'About the words.' },
    ]);
    expect(margin()).toEqual([]);
    // Once for all of them: each time is a line in the log.
    expect(open).toHaveBeenCalledTimes(1);
    open.mockRestore();
    await notes.lookEverywhere();
    expect(margin().map(([, said]) => said)).toEqual(['About the page.', 'About the words.']);
  });

  it('come from the last of what was saved while their places were looked for', async () => {
    const { db, library, notes, project, make, contentOf, margin } = await setUp();
    const itemId = await make([]);
    const { promise, resolve } = Promise.withResolvers<void>();
    const places = library.placesToMark.bind(library);
    vi.spyOn(library, 'placesToMark').mockImplementationOnce(async (...asked) => {
      await promise;
      return places(...asked);
    });
    db.items.update(itemId, contentOf([BORGIA]));
    await new Promise((done) => setTimeout(done));
    db.items.update(itemId, contentOf([SOLDIERS]));
    resolve();
    await notes.look(project.id);
    expect(margin()).toEqual([[3, 'They worked by contract.']]);
  });
});

describe('notes on the same words', () => {
  it('share a mark, which says the same thing once', async () => {
    const { db, notes, project, make, change, margin } = await setUp();
    const first = await make([BORGIA]);
    const second = await make([{ ...BORGIA, id: 'other id' }]);
    expect(margin()).toEqual([[2, 'His father was the pope.']]);
    expect(notes.list(project.id).map(({ goesWithItem }) => goesWithItem)).toEqual([false, false]);
    await change(second, [{ ...BORGIA, text: 'He was the pope’s son.' }]);
    expect(margin()).toEqual([[2, 'His father was the pope.\n\nHe was the pope’s son.']]);
    db.items.delete(first);
    await notes.look(project.id);
    expect(margin()).toEqual([[2, 'He was the pope’s son.']]);
  });

  it('are apart from those of another plugin, and from what was read together', async () => {
    const { library, book, make, margin, turn } = await setUp();
    const [place] = await library.placesToMark(book, [{ ...BORGIA.at, pageNum: 2 } as never]);
    if (!place || !('spot' in place)) throw new Error('not found');
    library.putNote(book, place.spot, place.text, 'Read together.');
    await make([BORGIA]);
    await make([{ ...BORGIA, text: 'From the calendar.' }], 'calendar');
    expect(margin()).toHaveLength(3);
    await turn(false);
    expect(margin().map(([, text]) => text)).toEqual(['Read together.', 'From the calendar.']);
  });
});

describe('a note that the learner took off', () => {
  it('stays off, whatever its item says and also after the next start', async () => {
    const { db, notes, project, make, change, margin, press } = await setUp();
    const itemId = await make([BORGIA, SOLDIERS]);
    await press('removed', 2);
    expect(margin()).toEqual([[3, 'They worked by contract.']]);
    expect(notes.list(project.id).map(({ noteId }) => noteId)).toEqual(['soldiers']);
    db.forgetRemovedCrops();
    for (const more of [
      {},
      { text: 'The pope’s son.' },
      { pageNum: 1, at: { firstWords: 'All states' } },
    ]) {
      await change(itemId, [{ ...BORGIA, ...more }, SOLDIERS]);
      expect(margin()).toEqual([[3, 'They worked by contract.']]);
    }
    // Also when it was gone from the item in between.
    await change(itemId, []);
    await change(itemId, [BORGIA]);
    expect(margin()).toEqual([]);
  });

  it('comes back with Undo, and another one on the same words is there', async () => {
    const { make, change, margin, press } = await setUp();
    const itemId = await make([BORGIA]);
    await press('removed', 2);
    await press('mark', 2);
    expect(margin()).toEqual([[2, 'His father was the pope.']]);
    await press('removed', 2);
    await change(itemId, [BORGIA, { ...BORGIA, id: 'new', text: 'Another thing.' }]);
    expect(margin()).toEqual([[2, 'Another thing.']]);
  });
});

it('stays off when Undo is for another one that was in its place since', async () => {
  const { make, change, margin, press } = await setUp();
  const itemId = await make([BORGIA]);
  await press('removed', 2);
  const other = { ...BORGIA, id: 'other', text: 'Another thing.' };
  await change(itemId, [BORGIA, other]);
  await press('removed', 2);
  expect(margin()).toEqual([]);
  await press('mark', 2);
  expect(margin()).toEqual([[2, 'Another thing.']]);
});

it('has the pages say what the items say, whatever was done and in whichever order', async () => {
  const { db, notes, project, contentOf, margin, press, turn } = await setUp();
  let seed = 7;
  const pick = (below: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % below;
  };
  const NOTES = [BORGIA, SOLDIERS, { ...SOLDIERS, id: 'more', text: 'He had seen them run.' }];
  /** What each item has, by the ids of the notes that were not taken off. */
  const model = new Map<string, { notes: Note[]; off: Set<string> }>();
  let isOn = true;
  for (let step = 0; step < 60; step++) {
    const ids = [...model.keys()];
    const id = ids[pick(Math.max(1, ids.length))];
    const some = NOTES.filter(() => pick(2) === 0);
    const what = pick(6);
    if (what === 0 || id === undefined) {
      const input = { pluginId: 'glossary', kind: 'glossary', projectId: project.id, title: 'x' };
      const item = db.items.create({ ...input, content: contentOf(some) });
      model.set(item.id, { notes: some, off: new Set() });
    } else if (what === 1) {
      db.items.delete(id);
      model.delete(id);
    } else if (what === 2) await turn((isOn = !isOn));
    else if (what === 3 && isOn) {
      await notes.look(project.id);
      const page = 2 + pick(2);
      await press('removed', page);
      for (const one of model.values()) {
        for (const note of one.notes) if (note.pageNum === page) one.off.add(note.id);
      }
    } else {
      db.items.update(id, contentOf(some));
      model.get(id)!.notes = some;
    }
    // Not always waited for: they come one after the other, as in the app.
    if (pick(2) === 0) continue;
    await notes.look(project.id);
    const said = new Map<number, Set<string>>();
    for (const one of isOn ? model.values() : []) {
      for (const { id: noteId, pageNum, text } of one.notes) {
        if (!one.off.has(noteId)) said.set(pageNum, (said.get(pageNum) ?? new Set()).add(text!));
      }
    }
    const expected = [...said].map(([page, texts]) => [page, [...texts].join('\n\n')]);
    expect(margin(), `step ${step}`).toEqual(
      expected.toSorted(([a], [b]) => Number(a) - Number(b)),
    );
  }
});
