import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginItemHref } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { exportProjectMarkdown } from './resources/export-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { listRecentItems, searchProject } from './search/project-search.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { WHITEBOARD_ITEM } from './testing/our-plugins.ts';

/**
 * A kind that has little in common with a whiteboard: Markdown, no picture, and never in a note. It
 * exists only here, to show that nothing in the storage, the tools or
 * search assumes a board.
 */
const DECK = { pluginId: 'flashcards', kind: 'deck' };
const cards = (...fronts: string[]) => ({
  data: JSON.stringify({ cards: fronts.map((front) => ({ front, back: `${front}!` })) }),
  dataVersion: 3,
  markdown: fronts.map((front) => `- **${front}**: ${front}!`).join('\n'),
  imageDrawingId: null,
});

const open: Array<() => void> = [];

afterEach(() => {
  for (const close of open.splice(0)) close();
});

function setup() {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'plugin-items-'));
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
  });
  const project = db.createProject({ name: 'Spanish' });
  const run = async (tool: string, input: unknown = {}) => {
    const { isError, output } = await executor.execute({ projectId: project.id }, tool, input);
    return { isError, output: output as Record<string, unknown> };
  };
  return { db, dir, executor, project, run };
}

describe('a second kind of item, without a picture and never in a note', () => {
  it('is saved, listed, copied, counted and deleted like any other', () => {
    const { db, project } = setup();
    const { items } = db;
    const verbs = items.create({ ...DECK, projectId: project.id, title: 'Deck', numbered: true });
    // Numbers are counted for each kind: a board with that name takes none away.
    items.create({ ...WHITEBOARD_ITEM, projectId: project.id, title: 'Deck 2' });
    const second = items.create({ ...DECK, projectId: project.id, title: 'Deck', numbered: true });
    expect([verbs.title, second.title]).toEqual(['Deck', 'Deck 2']);
    expect(verbs).toMatchObject({ ...DECK, dataVersion: null, imageStale: false, inNote: false });

    const saved = items.update(verbs.id, cards('ser', 'estar'))!.item;
    // It has no picture, so there is none to wait for either.
    expect(saved).toMatchObject({ dataVersion: 3, imageDrawingId: null, imageStale: false });
    expect(items.saved(verbs.id)).toEqual({
      data: cards('ser', 'estar').data,
      markdown: '- **ser**: ser!\n- **estar**: estar!',
    });

    expect(items.list(project.id, { type: DECK }).map(({ id }) => id)).toEqual([
      verbs.id,
      second.id,
    ]);
    expect(items.counts(project.id)).toEqual([
      { ...DECK, count: 2 },
      { ...WHITEBOARD_ITEM, count: 1 },
    ]);
    const copy = items.copy({ itemId: verbs.id, title: 'Copy' });
    expect(items.saved(copy.id)).toEqual(items.saved(verbs.id));
    expect(copy).toMatchObject({ ...DECK, title: 'Copy', dataVersion: 3, imageStale: false });

    // Only what was made in a note is ever cleaned up.
    expect(items.sweepOrphans({ now: new Date('2099-01-01') })).toBe(0);
    expect(items.delete(copy.id)).toBe(true);
    expect(items.get(copy.id)).toBeNull();
    db.deleteProject(project.id);
    expect(items.get(verbs.id)).toBeNull();
  });

  it('is there with something in it from the start', () => {
    const { db, project } = setup();
    const type = { ...DECK, projectId: project.id, title: 'Verbs' };
    const deck = db.items.create({ ...type, content: cards('ser') });
    expect(db.items.saved(deck.id).markdown).toBe('- **ser**: ser!');
    expect(deck).toMatchObject({ dataVersion: 3, imageStale: true, tutorChange: null });
    expect(deck.learnerUpdatedAt).not.toBeNull();
  });

  it('knows the chat in which the tutor made it, for as long as that is there', () => {
    const { db, project } = setup();
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const own = db.items.create({ ...DECK, projectId: project.id, title: 'Mine' });
    expect(own.madeInThreadId).toBeNull();
    const item = db.items.create(
      { ...DECK, projectId: project.id, title: 'Verbs', content: cards('ser') },
      { threadId: thread.id, turnId: 't' },
    );
    expect(item.madeInThreadId).toBe(thread.id);
    expect(db.items.copy({ itemId: item.id, title: 'Copy' }).madeInThreadId).toBeNull();
    db.deleteThread(thread.id);
    expect(db.items.get(item.id)!.madeInThreadId).toBeNull();
  });

  it('can be the one thing a plugin keeps for itself, outside every project', () => {
    const { db, project } = setup();
    const { items } = db;
    const { pluginId } = DECK;
    expect(items.ownData(pluginId)).toBeNull();
    const mine = items.saveOwnData(pluginId, cards('hola'));
    expect(items.saveOwnData(pluginId, cards('hola', 'adiós')).id).toBe(mine.id);
    expect(items.ownData(pluginId)).toMatchObject({ id: mine.id, projectId: null, dataVersion: 3 });
    expect(items.saved(mine.id).markdown).toContain('adiós');
    expect(items.ownData('whiteboards')).toBeNull();
    expect([...items.list(project.id), ...items.ofPlugin(pluginId)]).toEqual([]);
    expect(items.countOf(pluginId)).toBe(1);
    expect(() => items.copy({ itemId: mine.id, title: 'Mine' })).toThrow();
    // Pictures belong to a project.
    const drawing = db.insertDrawing({
      projectId: project.id,
      kind: 'attachment',
      mimeType: 'image/png',
      imagePath: '/tmp/none.png',
      width: 1,
      height: 1,
    });
    expect(() => items.update(mine.id, { imageDrawingId: drawing.id })).toThrow(
      /Drawing not found/,
    );
    // It goes with no project.
    db.deleteProject(project.id);
    expect(items.get(mine.id)).not.toBeNull();
  });

  it('keeps no description of what is not in it any more', () => {
    const { db, project } = setup();
    const { items } = db;
    const deck = items.create({ ...DECK, projectId: project.id, title: 'Verbs' });
    items.update(deck.id, cards('ser'));
    expect(items.saved(deck.id).markdown).toContain('**ser**');
    items.update(deck.id, { data: '{}', dataVersion: 3 });
    expect(items.saved(deck.id).markdown).toBeNull();
  });

  it('is found and read by the tutor', async () => {
    const { db, project, run } = setup();
    const deck = db.items.create({ ...DECK, projectId: project.id, title: 'Irregular verbs' });
    db.items.update(deck.id, cards('ser'));
    const ref = expect.objectContaining({ id: deck.id, plugin: 'flashcards', kind: 'deck' });

    expect((await run('get_project_context')).output.pluginItems).toEqual([ref]);
    expect((await run('get_recent_activity')).output.pluginItems).toEqual([ref]);
    const { output } = await run('read_plugin_item', { title: 'irregular verbs' });
    expect(output).toMatchObject({ item: ref, hasPicture: false, truncated: false });
    expect(output.content).toContain('- **ser**: ser!');
    expect(output).not.toHaveProperty('pictureNote');
  });

  it('is in search by its title only, and among what was worked on last', () => {
    const { db, project } = setup();
    const deck = db.items.create({ ...DECK, projectId: project.id, title: 'Irregular verbs' });
    db.items.update(deck.id, cards('ser'));
    const found = searchProject(db, project.id, 'irregular').items;
    expect(found).toMatchObject([{ kind: 'plugin_item', id: deck.id, plugin: DECK }]);
    expect(searchProject(db, project.id, 'ser').items).toEqual([]);
    db.items.update(deck.id, { title: 'Adjectives' });
    expect(searchProject(db, project.id, 'irregular').items).toEqual([]);
    expect(searchProject(db, project.id, 'adjectives').items).toHaveLength(1);
    expect(listRecentItems(db, project.id)).toMatchObject([
      { kind: 'plugin_item', id: deck.id, title: 'Adjectives', plugin: DECK },
    ]);
  });
});

describe('a kind whose Markdown is a text for people too', () => {
  const GLOSSARY = { pluginId: 'glossary', kind: 'glossary' };
  const isReadable = ({ pluginId }: { pluginId: string }) => pluginId === GLOSSARY.pluginId;
  const words = (markdown: string) => ({ data: '{}', dataVersion: 1, markdown });

  it('is found by its words, and a board that says the same is not', async () => {
    const { db, project, run } = setup();
    const at = { projectId: project.id };
    const terms = db.items.create({ ...GLOSSARY, ...at, title: 'Vector Spaces' });
    db.items.update(
      terms.id,
      words(
        '**List** (*n*-uplet): Elements in a fixed order. [p. 5](fairuz-resource:axler#page=5)',
      ),
    );
    const board = db.items.create({ ...WHITEBOARD_ITEM, ...at, title: 'Sketch' });
    db.items.update(board.id, words('A list in a rectangle, in a fixed order'));
    const find = (query: string) =>
      searchProject(db, project.id, query, isReadable).items.map(({ id, excerpt }) => [
        id,
        excerpt,
      ]);
    expect(find('fixed order')).toEqual([[terms.id, expect.stringContaining('fixed order')]]);
    expect(find('uplet')).toHaveLength(1);
    expect(find('vector')).toEqual([[terms.id, null]]);
    // Some of it in the title, and the rest in the text.
    expect(find('vector uplet')).toEqual([[terms.id, null]]);
    expect(find('sketch')).toEqual([[board.id, null]]);
    // The address of the page is nothing it says.
    expect(find('axler')).toEqual([]);
    // Ours say so in their plugin.json, which the tutor's search goes by.
    const { output } = await run('find_items', { query: 'fixed order' });
    expect(JSON.stringify(output)).toContain(terms.id);
    expect(JSON.stringify(output)).not.toContain(board.id);
  });

  it('is exported with the names of the files its pages are in', () => {
    const { db, dir, project } = setup();
    const { id } = db.insertResource({
      projectId: project.id,
      title: 'Axler',
      sha256: 'a'.repeat(64),
      filePath: join(dir, 'axler.pdf'),
      captureProfile: 'text_first',
      pageCount: 40,
      toc: [],
    });
    const terms = db.items.create({ ...GLOSSARY, projectId: project.id, title: 'Vector Spaces' });
    db.items.update(terms.id, words(`**List**: In order. [p. 5](fairuz-resource:${id}#page=5)`));
    const { markdown } = exportProjectMarkdown(db, '', project.id, false);
    expect(markdown).toContain('**List**: In order. [Axler, p. 5]');
  });
});

describe('an item in a note', () => {
  const SKETCH = 'pi_oldsketch0001';
  const drawn = { data: '{"elements":[1]}', dataVersion: 1 };
  /** A note with a drawn sketch, and a picture for each time it is asked for. */
  const setupSketch = () => {
    const base = setup();
    const { db, dir, project } = base;
    const { items } = db;
    const note = db.createNotePage({ projectId: project.id, title: 'Notes' });
    items.createInNote({
      ...WHITEBOARD_ITEM,
      id: SKETCH,
      projectId: project.id,
      notePageId: note.id,
      title: 'Sketch',
    });
    const saved = items.update(SKETCH, drawn)!.item;
    let pictures = 0;
    const picture = () => {
      const imagePath = join(dir, `sketch-${++pictures}.png`);
      writeFileSync(imagePath, 'png');
      return db.insertDrawing({
        projectId: project.id,
        kind: 'ink',
        mimeType: 'image/png',
        imagePath,
        width: 1,
        height: 1,
      }).id;
    };
    return { ...base, items, note, saved, picture };
  };
  const later = () => new Promise((r) => setTimeout(r, 5));

  it('takes the picture of what was drawn, whatever else changed since', async () => {
    const { items, saved, picture } = setupSketch();
    const basedOnUpdatedAt = saved.updatedAt;
    await later();
    // A caption typed before Done.
    items.update(SKETCH, { title: 'A cell' });
    const first = picture();
    const after = items.update(SKETCH, { imageDrawingId: first, basedOnUpdatedAt })!;
    expect(after.item).toMatchObject({ imageDrawingId: first, imageStale: false });

    // Not once more was drawn, also when the title changed with it.
    items.update(SKETCH, { data: '{"elements":[1,2]}', dataVersion: 1, title: 'Two cells' });
    const outdated = picture();
    const refused = items.update(SKETCH, { imageDrawingId: outdated, basedOnUpdatedAt })!;
    expect(refused.item).toMatchObject({ imageDrawingId: first, imageStale: true });
    expect(refused.unusedFiles).toHaveLength(1);
  });

  it('is copied when it is pasted into a note of another project', () => {
    const { db, items, picture } = setupSketch();
    const imageDrawingId = picture();
    items.update(SKETCH, { imageDrawingId });
    const other = db.createProject({ name: 'French' });
    const target = db.createNotePage({ projectId: other.id, title: 'Pasted' });
    const paste = { id: SKETCH, projectId: other.id, notePageId: target.id, title: 'Sketch' };
    const copy = items.createInNote({ ...WHITEBOARD_ITEM, ...paste });
    expect(copy).toMatchObject({ projectId: other.id, notePageId: target.id, inNote: true });
    expect(copy.id).not.toBe(SKETCH);
    expect(items.saved(copy.id)).toEqual(items.saved(SKETCH));
    // Its picture is a row of its own project.
    expect(copy.imageDrawingId).not.toBe(imageDrawingId);
    expect(db.getDrawing(copy.imageDrawingId!)?.projectId).toBe(other.id);
    expect(items.list(other.id)).toHaveLength(1);
    // An ID that something else has is still refused.
    expect(() => items.createInNote({ ...DECK, ...paste })).toThrow(/Another item/);
  });

  it('is kept for a week after its note is deleted, however old it is', () => {
    const { db, items, note } = setupSketch();
    db.db.prepare("UPDATE plugin_items SET updated_at = '2020-01-01T00:00:00.000Z'").run();
    db.deleteNotePage(note.id);
    const inDays = (days: number) => ({ now: new Date(Date.now() + days * 24 * 60 * 60 * 1000) });
    expect(items.sweepOrphans(inDays(0))).toBe(0);
    expect(items.sweepOrphans(inDays(6))).toBe(0);
    expect(items.get(SKETCH)).not.toBeNull();
    expect(items.sweepOrphans(inDays(8))).toBe(1);
  });

  it('is not in none while its place in a note still waits for the note to be opened', () => {
    const { db, items, project, note } = setupSketch();
    const later = { now: new Date('2099-01-01') };
    const content = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });
    const place = (notePageId: string) =>
      db.createNoteAddition({
        notePageId,
        threadId: null,
        caption: null,
        markdown: `[Sketch](${pluginItemHref({ ...WHITEBOARD_ITEM, id: SKETCH })})`,
      });
    const waiting = place(note.id);
    db.updateNotePage(note.id, { content });
    expect(items.isOrphaned(SKETCH)).toBe(false);
    expect(items.sweepOrphans(later)).toBe(0);

    // Also when it waits in another note than the one it was in.
    const other = db.createNotePage({ projectId: project.id, title: 'Other' });
    const moved = place(other.id);
    db.applyNoteAdditions({
      notePageId: note.id,
      applied: [],
      failed: [{ id: waiting.id, error: 'x' }],
    });
    expect(items.get(SKETCH)?.notePageId).toBe(other.id);

    // Once it could not be put in, it is in none.
    db.applyNoteAdditions({
      notePageId: other.id,
      applied: [],
      failed: [{ id: moved.id, error: 'x' }],
    });
    expect(items.isOrphaned(SKETCH)).toBe(true);
    expect(items.sweepOrphans(later)).toBe(1);
  });

  it('goes to a note that the tutor wrote once the other no longer shows it, though nobody opened it yet', () => {
    const { db, items, project, note } = setupSketch();
    const markdown = `[Sketch](${pluginItemHref({ ...WHITEBOARD_ITEM, id: SKETCH })})`;
    const shows = { type: 'pluginItem', attrs: { ...WHITEBOARD_ITEM, itemId: SKETCH } };
    db.updateNotePage(note.id, { content: JSON.stringify({ type: 'doc', content: [shows] }) });
    const written = db.createNotePage({
      projectId: project.id,
      title: 'Summary',
      markdown,
      by: 'tutor',
    });
    // The first one still shows it.
    expect(items.get(SKETCH)?.notePageId).toBe(note.id);
    db.updateNotePage(note.id, {
      content: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
    });
    expect(items.get(SKETCH)?.notePageId).toBe(written.id);
    // An addition that could not be put in there changes nothing about it.
    const failed = db.createNoteAddition({
      notePageId: written.id,
      threadId: null,
      caption: null,
      markdown: 'More.',
    });
    db.applyNoteAdditions({
      notePageId: written.id,
      applied: [],
      failed: [{ id: failed.id, error: 'x' }],
    });
    expect(items.sweepOrphans({ now: new Date('2099-01-01') })).toBe(0);
    expect(items.get(SKETCH)).not.toBeNull();
  });
});

describe('items of a plugin that is off', () => {
  const pictureOf = (db: FairuzDatabase, projectId: string, imagePath: string) => {
    writeFileSync(imagePath, 'png');
    const { id } = db.insertDrawing({
      projectId,
      kind: 'ink',
      mimeType: 'image/png',
      imagePath,
      width: 1,
      height: 1,
    });
    return id;
  };

  it('are kept and counted, and shown to nobody until it is on again', async () => {
    const { db, executor, project, run } = setup();
    const { items } = db;
    const deck = items.create({ ...DECK, projectId: project.id, title: 'Verbs' });
    const board = items.create({ ...WHITEBOARD_ITEM, projectId: project.id, title: 'Verbs tree' });
    items.update(board.id, { data: '{"elements":[]}', dataVersion: 1, markdown: '- a tree' });

    db.updateAppSettings({ plugins: { whiteboards: false } });
    const deckOnly = [expect.objectContaining({ id: deck.id })];
    expect((await run('get_project_context')).output.pluginItems).toEqual(deckOnly);
    expect((await run('get_recent_activity')).output.pluginItems).toEqual(deckOnly);
    const read = await run('read_plugin_item');
    expect(read.output).toMatchObject({ item: { id: deck.id }, otherItems: [] });
    // The learner's own copy of the project leaves nothing out.
    const { markdown } = exportProjectMarkdown(db, '', project.id, false);
    expect(markdown).toContain('### Verbs tree (`board`)\n\n- a tree');
    expect(markdown).not.toContain('### Verbs (');
    expect(searchProject(db, project.id, 'verbs').items.map(({ id }) => id)).toEqual([deck.id]);
    expect(listRecentItems(db, project.id).map(({ id }) => id)).toEqual([deck.id]);
    // An older reply can still have its id.
    const chat = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const scope = { projectId: project.id, threadId: chat.id, turnId: 't1' };
    for (const [tool, input] of [
      ['read_plugin_item', { itemId: board.id }],
      ['open_item', { kind: 'plugin_item', id: board.id }],
    ] as const) {
      const { isError, output } = await executor.execute(scope, tool, input);
      expect(isError, tool).toBe(true);
      expect(JSON.stringify(output), tool).toContain('turned off in Settings');
    }

    // Still there: a drawing that was open is saved, and deleting the project says what goes.
    expect(items.update(board.id, { title: 'Verb tree' })?.item.title).toBe('Verb tree');
    expect(items.counts(project.id)).toContainEqual({ ...WHITEBOARD_ITEM, count: 1 });

    db.updateAppSettings({ plugins: { whiteboards: true } });
    expect((await run('get_project_context')).output.pluginItems).toHaveLength(2);
    expect(items.saved(board.id)).toEqual({ data: '{"elements":[]}', markdown: '- a tree' });
  });

  it('leaves the tutor nothing to draw with', async () => {
    const { db, executor, project, run } = setup();
    const offered = async () =>
      JSON.stringify(await executor.toolsFor({ projectId: project.id })).toLowerCase();
    expect(await offered()).toContain('whiteboards_draw');
    db.updateAppSettings({ plugins: { whiteboards: false } });
    expect(await offered()).not.toContain('whiteboard');
    expect((await run('whiteboards_draw', { mermaid: 'flowchart TD\n  A --> B' })).isError).toBe(
      true,
    );
    expect(db.items.list(project.id)).toEqual([]);
  });

  it('are nothing but a picture in a note', async () => {
    const { db, dir, project, run } = setup();
    const note = db.createNotePage({ projectId: project.id, title: 'Waves' });
    const inNote = (caption: string) => ({
      type: 'pluginItem',
      attrs: { ...WHITEBOARD_ITEM, itemId: `pi_${caption.repeat(12)}`, caption },
    });
    db.updateNotePage(note.id, {
      content: JSON.stringify({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'See below.' }] },
          inNote('a'),
          inNote('b'),
        ],
      }),
    });
    for (const caption of ['a', 'b']) {
      db.items.createInNote({
        ...WHITEBOARD_ITEM,
        id: `pi_${caption.repeat(12)}`,
        projectId: project.id,
        notePageId: note.id,
        title: caption,
      });
    }
    const imageDrawingId = pictureOf(db, project.id, join(dir, 'a.png'));
    db.items.update('pi_aaaaaaaaaaaa', { data: '{}', dataVersion: 1, imageDrawingId });
    const read = () => run('read_note', { notePageId: note.id });

    const on = (await read()).output;
    expect(on.items).toHaveLength(2);
    expect(on.markdown).toContain('fairuz-item:whiteboards/board/');

    db.updateAppSettings({ plugins: { whiteboards: false } });
    const off = (await read()).output;
    expect(off.markdown).toContain(`See below.\n\n![a](fairuz-drawing:${imageDrawingId})`);
    expect(off).not.toHaveProperty('items');
    expect(off.images).toEqual([
      expect.objectContaining({ kind: 'drawing', drawingId: imageDrawingId, included: true }),
    ]);
    expect(JSON.stringify(off)).not.toContain('whiteboard');
    // Only for the tutor: the note itself is as it was.
    expect(db.getNotePageDetail(note.id)?.content).toContain('pluginItem');
  });
});
