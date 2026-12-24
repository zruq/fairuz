import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { AssessmentPayloadSchema, pluginItemHref } from '@fairuz/contracts';
import { FairuzDatabase } from './db.ts';
import { resolveProjectWorkspaceDir, resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { exportProjectMarkdown } from './resources/export-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import {
  formatNoteForTutor,
  NOTE_READ_MAX_CHARS,
  UNTRUSTED_NOTE_HEADER,
  NOTE_TOOLS,
} from './tools/note-tools.ts';
import { FAIRUZ_STUDY_TOOLS, FairuzToolExecutor } from './tools/tool-handlers.ts';
import { WHITEBOARD_ITEM } from './testing/our-plugins.ts';
import { closedAfterTest, removeTestDir } from './test-support.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

function setup(options: { maxNoteAdditionsPerTurn?: number; maxPending?: number } = {}) {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'note-tools-'));
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const saved: string[] = [];
  const savedPages: string[] = [];
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
    maxNoteAdditionsPerTurn: options.maxNoteAdditionsPerTurn,
    maxPendingAdditionsPerNote: options.maxPending,
    onNotePageSaved: (page) => savedPages.push(page.id),
    onNoteAdditionAdded: ({ addition }) => saved.push(addition.id),
  });
  const project = db.createProject({ name: 'Analysis' });
  return { db, paths, executor, project, saved, savedPages };
}

describe('note pages DB and tools', () => {
  it('registers read_note and append_to_note once', () => {
    const names = FAIRUZ_STUDY_TOOLS.map((t) => t.name);
    expect(names.filter((n) => n === 'read_note')).toHaveLength(1);
    expect(names.filter((n) => n === 'append_to_note')).toHaveLength(1);
  });

  it('says of every text for a whole note that the title is there already', () => {
    // Haiku began a shorter summary with its title, which then stood in the note twice.
    for (const name of ['append_to_note', 'change_note']) {
      const { jsonSchema } = NOTE_TOOLS.find((tool) => tool.name === name)!;
      const { markdown } = jsonSchema.properties as Record<string, { description: string }>;
      expect(markdown!.description).toMatch(/has its title already, so do not begin with it/);
    }
  });

  it('auto-names, updates, derives markdown, and deletes note pages', () => {
    const { db, project } = setup();
    const first = db.createNotePage({ projectId: project.id });
    const second = db.createNotePage({ projectId: project.id });
    expect(first.title).toBe('Notes');
    expect(second.title).toBe('Notes 2');

    const doc = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Limits' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Definition ' },
            { type: 'inlineMath', attrs: { latex: '\\epsilon > 0' } },
          ],
        },
      ],
    });
    db.updateNotePage(first.id, { content: doc, title: 'Epsilon-Delta' });
    const detail = db.getNotePageDetail(first.id);
    expect(detail?.notePage.title).toBe('Epsilon-Delta');
    expect(detail?.content).toBe(doc);
    expect(detail?.markdown).toBe('# Limits\n\nDefinition $\\epsilon > 0$');

    expect(db.deleteNotePage(second.id)).toBe(true);
    expect(db.getNotePage(second.id)).toBeNull();
  });

  it('writes a new note at once, and only in a note that is named', async () => {
    const { db, executor, project, saved, savedPages } = setup();
    const scope = { projectId: project.id, threadId: null, turnId: 't1' };
    // More than the 20,000 characters there once was room for.
    const markdown = `## Lemma\n\n${'Every convergent sequence is bounded.\n'.repeat(900)}`.trim();
    const { output, isError } = await executor.execute(scope, 'append_to_note', {
      noteTitle: 'Sequences',
      markdown,
    });
    expect(isError).toBe(false);
    const { notePage, createdNotePage } = output as {
      notePage: { id: string };
      createdNotePage: boolean;
    };
    expect(createdNotePage).toBe(true);
    // Search and the export have it, though nobody opened it.
    expect(db.getNotePageDetail(notePage.id)).toMatchObject({
      markdown,
      notePage: { title: 'Sequences' },
    });
    expect([saved, savedPages]).toEqual([[], [notePage.id]]);

    const nowhere = await executor.execute(scope, 'append_to_note', { markdown: 'Where?' });
    expect(nowhere.isError).toBe(true);
    expect(JSON.stringify(nowhere.output)).toContain('Say which note');
    expect(db.listNotePages(project.id)).toHaveLength(1);
  });

  it('queues additions via append_to_note and applies them atomically', async () => {
    const { db, paths, executor, project, saved } = setup();
    const page = db.createNotePage({ projectId: project.id, title: 'Lemmas', markdown: 'Mine.' });
    const out = await executor.execute(
      { projectId: project.id, threadId: null, turnId: 't1' },
      'append_to_note',
      {
        noteTitle: 'lemmas',
        caption: 'Key lemma',
        markdown: '## Lemma\n\nEvery convergent sequence is bounded.',
      },
    );
    expect(out.isError).toBe(false);
    const result = out.output as {
      notePage: { id: string; title: string };
      createdNotePage: boolean;
      addition: { id: string; status: string };
    };
    expect(result.createdNotePage).toBe(false);
    expect(result.notePage.id).toBe(page.id);
    expect(saved).toEqual([result.addition.id]);

    // It can be open, so nothing is written over what is in it. Whoever reads it gets both.
    expect(db.getNotePageDetail(page.id)?.markdown).toBe('Mine.');
    const { output } = await executor.execute({ projectId: project.id }, 'read_note', {});
    expect((output as { markdown: string }).markdown).toContain(
      'Mine.\n\n## Lemma\n\nEvery convergent sequence is bounded.',
    );
    expect(exportProjectMarkdown(db, paths.exportsDir, project.id, false).markdown).toContain(
      'Mine.\n\n## Lemma',
    );

    const updatedDoc = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Lemma' }] },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Every convergent sequence is bounded.' }],
        },
      ],
    });
    const applied = db.applyNoteAdditions({
      notePageId: result.notePage.id,
      content: updatedDoc,
      applied: [result.addition.id],
      failed: [],
    });
    expect(applied?.additions[0]?.status).toBe('applied');
    expect(db.listNoteAdditions(result.notePage.id, { status: 'pending' })).toHaveLength(0);
    expect(db.getNotePageDetail(result.notePage.id)?.markdown).toContain(
      'Every convergent sequence is bounded.',
    );
  });

  it('reads a long note in parts, each with its own pictures', async () => {
    const { db, executor, project } = setup();
    const lines = Array.from({ length: 700 }, (_, i) => `Line ${i} of a note that goes on and on.`);
    lines[600] = '![A sketch](fairuz-drawing:dr_late)';
    const { id } = db.createNotePage({ projectId: project.id, markdown: lines.join('\n') });
    const read = async (from?: number) => {
      const { output } = await executor.execute({ projectId: project.id }, 'read_note', {
        notePageId: id,
        ...(from ? { from } : {}),
      });
      return output as { markdown: string; nextFrom?: number };
    };
    const parts: string[] = [];
    let from: number | undefined;
    do {
      const part = await read(from);
      parts.push(part.markdown.replace(`${UNTRUSTED_NOTE_HEADER}\n`, ''));
      from = part.nextFrom;
    } while (from);
    expect(parts).toHaveLength(2);
    expect(parts.join('')).toBe(lines.join('\n'));
    expect(parts[0]!.endsWith('goes on and on.\n')).toBe(true);
    expect((await read(1_000_000)).markdown).toContain('ends before that');
    // In one line, with characters that take two places.
    const smiles = '😀'.repeat(NOTE_READ_MAX_CHARS);
    const first = formatNoteForTutor(`a${smiles}`, null);
    expect(first.text.endsWith('😀')).toBe(true);
    expect(formatNoteForTutor(`a${smiles}`, null, first.nextFrom).text.startsWith('😀')).toBe(true);
  });

  it('wraps read_note output as untrusted, tells of what waits, and enforces isolation', async () => {
    const { db, executor, project } = setup();
    const other = db.createProject({ name: 'Other' });
    const foreign = db.createNotePage({
      projectId: other.id,
      title: 'Private',
      markdown: 'Secret note',
    });

    const longBody = 'x'.repeat(NOTE_READ_MAX_CHARS + 200);
    const mine = db.createNotePage({
      projectId: project.id,
      title: 'Lecture 1',
      markdown: longBody,
    });
    db.createNoteAddition({
      notePageId: mine.id,
      threadId: null,
      caption: 'Pending',
      markdown: 'New line',
    });

    const readOut = await executor.execute({ projectId: project.id }, 'read_note', {
      noteTitle: 'lecture 1',
    });
    expect(readOut.isError).toBe(false);
    const data = readOut.output as {
      markdown: string;
      nextFrom: number;
      waitingToBeAdded: { caption: string }[];
      waitingNote: string;
    };
    expect(data.markdown.startsWith(UNTRUSTED_NOTE_HEADER)).toBe(true);
    expect(data.nextFrom).toBe(NOTE_READ_MAX_CHARS);
    expect(data.waitingToBeAdded[0]?.caption).toBe('Pending');
    expect(data.markdown).not.toContain('New line');
    expect(data.waitingNote).toContain('is in the text of the note as you read it');
    const last = await executor.execute({ projectId: project.id }, 'read_note', {
      noteTitle: 'lecture 1',
      from: data.nextFrom,
    });
    expect((last.output as typeof data).markdown).toContain('New line');

    const crossRead = await executor.execute({ projectId: project.id }, 'read_note', {
      notePageId: foreign.id,
    });
    expect(crossRead.isError).toBe(true);

    const crossAppend = await executor.execute({ projectId: project.id }, 'append_to_note', {
      notePageId: foreign.id,
      markdown: 'Injected',
    });
    expect(crossAppend.isError).toBe(true);
  });

  describe('change_note', () => {
    const swapOf = (before: object) => ({
      note: null,
      was: '',
      is: '',
      places: [
        {
          at: 0,
          before: [before],
          after: [{ type: 'paragraph' }],
          left: [],
          right: [],
          elsewhere: 0,
        },
      ],
    });
    const TEXT = '# Traces\n\nAdd up the diagonal.\n\n- one\n- two';
    function withNote(markdown = TEXT) {
      const t = setup();
      const note = t.db.createNotePage({ projectId: t.project.id, title: 'Traces', markdown });
      const scope = { projectId: t.project.id, threadId: null, turnId: 't1' };
      const call = async (tool: string, input: object) => {
        const { output, isError } = await t.executor.execute(scope, tool, {
          notePageId: note.id,
          ...input,
        });
        return { ...(output as { error?: string; markdown: string }), isError };
      };
      const pending = () => t.db.listNoteAdditions(note.id, { status: 'pending' });
      return { ...t, note, call, pending };
    }

    it('waits for the editor, and reads as changed already', async () => {
      const { db, note, call, pending, project } = withNote();
      const right = await call('change_note', {
        changes: [
          { find: 'the diagonal', replaceWith: 'the main diagonal' },
          { find: 'main   diagonal.', replaceWith: 'one.' },
          { find: '\n- two\n', replaceWith: '' },
        ],
        caption: 'Shorter',
      });
      expect(right.error).toBeUndefined();
      expect(db.getNotePageDetail(note.id)?.markdown).toBe(TEXT);
      expect(pending().map(({ place, markdown }) => [place, markdown])).toEqual([
        [{ replaces: 'the diagonal', orAtEnd: false }, 'the main diagonal'],
        [{ replaces: 'main diagonal.', orAtEnd: false }, 'one.'],
        [{ replaces: '- two', orAtEnd: false }, ''],
      ]);
      const read = await call('read_note', {});
      expect(read.markdown).toContain('# Traces\n\nAdd up the one.\n\n- one');
      expect(read.markdown).not.toContain('two');
      expect(exportProjectMarkdown(db, '/nowhere', project.id, false).markdown).toContain(
        'Add up the one.',
      );
    });

    describe('all of it anew', () => {
      const whole = (call: ReturnType<typeof withNote>['call'], markdown = 'Short.') =>
        call('change_note', { markdown });

      it('is only for a note that the tutor has read in this reply', async () => {
        const { db, note, call, pending, executor, project } = withNote();
        expect((await whole(call)).error).toContain('read all of it with read_note first');
        await call('read_note', {});
        // They go on writing while it thinks.
        db.updateNotePage(note.id, { markdown: `${TEXT}\n\nThe exam is on the 14th.` });
        expect((await whole(call)).error).toContain('is different now from what you read');
        expect(pending()).toEqual([]);
        await call('read_note', {});
        expect((await whole(call)).error).toBeUndefined();
        // What it wrote itself it knows, but not in its next reply.
        expect((await whole(call, 'Shorter.')).error).toBeUndefined();
        const next = { projectId: project.id, threadId: null, turnId: 't2' };
        const { output } = await executor.execute(next, 'change_note', {
          notePageId: note.id,
          markdown: 'Again.',
        });
        expect(output).toMatchObject({ error: expect.stringContaining('in this same reply') });
        expect(pending()).toHaveLength(2);
      });

      it('is not for one of which it has read only a part', async () => {
        const { call } = withNote(`${'A line of it.\n\n'.repeat(2_000)}The end.`);
        const { nextFrom } = (await call('read_note', {})) as unknown as { nextFrom: number };
        expect((await whole(call)).error).toContain(`you have read only the first ${nextFrom} of`);
        // Not with a hole in it either.
        await call('read_note', { from: nextFrom + 5_000 });
        expect((await whole(call)).error).toContain('you have read only');
        await call('read_note', { from: nextFrom });
        expect((await whole(call)).error).toBeUndefined();
      });

      it('is for one that it has just made, and added to', async () => {
        const { db, project, executor } = setup();
        const scope = { projectId: project.id, threadId: null, turnId: 't1' };
        const call = async (tool: string, input: object) =>
          (await executor.execute(scope, tool, input)).output as { error?: string };
        await call('append_to_note', { noteTitle: 'New', markdown: 'One.' });
        const notePageId = db.getLatestNotePage(project.id)!.id;
        await call('append_to_note', { notePageId, markdown: 'Two.' });
        const input = { notePageId, markdown: 'One and two.' };
        expect((await call('change_note', input)).error).toBeUndefined();
      });
    });

    it('says at once what is wrong with every place, and changes nothing', async () => {
      const { call, pending } = withNote();
      const { error } = await call('change_note', {
        changes: [
          { find: 'o', replaceWith: 'x' },
          { find: 'Add up', replaceWith: 'Sum' },
          { find: 'a passage it does not have', replaceWith: 'x' },
        ],
      });
      expect(error).toContain('changes[0]: this is in the note 3 times');
      expect(error).not.toContain('changes[1]');
      expect(error).toContain('changes[2]: this is not in the note');
      for (const input of [
        {},
        { changes: [] },
        { changes: [{ find: 'one', replaceWith: '' }], markdown: 'All.' },
      ]) {
        expect((await call('change_note', input)).error).toContain('one of the two');
      }
      expect(pending()).toEqual([]);
    });

    it('writes all of it anew, but never without what is only linked there', async () => {
      const link = '[Sketch](fairuz-item:whiteboards/whiteboard/pi_1)';
      const { call, pending } = withNote(`${TEXT}\n\n${link}\n\n![A page](fairuz-crop:crop_1)`);
      await call('read_note', {});
      const lost = await call('change_note', { markdown: `Short. ${link}` });
      expect(lost.error).toContain('leaves out fairuz-crop:crop_1.');
      expect(pending()).toEqual([]);
      const all = `Short.\n\n${link}\n\n![A page](fairuz-crop:crop_1)`;
      expect((await call('change_note', { markdown: all, changes: [] })).isError).toBe(false);
      expect((await call('read_note', {})).markdown).toContain(`]\n${all}`);
      // Taken out by name, when they asked for that.
      const out = { changes: [{ find: link, replaceWith: '' }] };
      expect((await call('change_note', out)).isError).toBe(false);
      expect((await call('read_note', {})).markdown).not.toContain('pi_1');
    });

    it('is not written anew where a sketch would be lost, as its plugin is off', async () => {
      const { db, note, call, pending, project } = withNote();
      const { id: itemId } = db.items.createInNote({
        id: 'pi_aaaaaaaaaaaaaaaa',
        ...WHITEBOARD_ITEM,
        projectId: project.id,
        notePageId: note.id,
        title: 'Sketch',
      });
      const sketch = { type: 'pluginItem', attrs: { ...WHITEBOARD_ITEM, itemId } };
      const line = { type: 'paragraph', content: [{ type: 'text', text: 'Teh cell.' }] };
      const content = JSON.stringify({ type: 'doc', content: [line, sketch] });
      db.updateNotePage(note.id, { content });
      db.updateAppSettings({ plugins: { [WHITEBOARD_ITEM.pluginId]: false } });
      const { error } = await call('change_note', { markdown: 'The cell.' });
      expect(error).toContain('a plugin that is turned off');
      expect(pending()).toEqual([]);
      const changes = [{ find: 'Teh', replaceWith: 'The' }];
      expect((await call('change_note', { changes })).isError).toBe(false);
    });

    it.each([
      [
        'an item that moves out, named with the line above it',
        '- one\n  - two\n  - three\n\nEnd.',
        { find: '  - two\n  - three', replaceWith: '  - two\n- three' },
        '- one\n  - two\n- three\n\nEnd.',
      ],
      [
        'one that moves in',
        '- one\n- two\n\nEnd.',
        { find: '- two', replaceWith: '  - two' },
        '- one\n  - two\n\nEnd.',
      ],
      [
        'one that stays, copied with other spaces',
        '- [ ] one\n  - two',
        { find: '      - two', replaceWith: '      - 2' },
        '- [ ] one\n  - 2',
      ],
      [
        'two paragraphs of an item, copied without the empty line',
        '- [ ] one\n\n  more\n\n  - two',
        {
          find: '- [ ] one\n      more\n      - two',
          replaceWith: '- [x] one\n      And more\n      - two',
        },
        '- [x] one\n\n  And more\n\n  - two',
      ],
      [
        'the same with a line more',
        '- [ ] one\n\n  more\n  - two',
        {
          find: '- [ ] one\n      more\n      - two',
          replaceWith: '- [ ] one\n      more\n      - two\n      - three',
        },
        '- [ ] one\n\n  more\n  - two\n  - three',
      ],
      [
        'a date that begins a line, named without its backslash',
        '14\\. Juli 1789\n\n21\\. Januar 1793: Koenig',
        { find: '21. Januar 1793: Koenig', replaceWith: '21\\. Januar 1793: König' },
        '14\\. Juli 1789\n\n21\\. Januar 1793: König',
      ],
      [
        'a word in the middle of a line',
        'one two three',
        { find: ' two', replaceWith: '2' },
        'one 2 three',
      ],
    ])('gives it the spaces of the note: %s', async (_, note, change, now) => {
      const { call } = withNote(note);
      expect((await call('change_note', { changes: [change] })).error).toBeUndefined();
      expect((await call('read_note', {})).markdown).toBe(`${UNTRUSTED_NOTE_HEADER}\n${now}`);
    });

    it('is told what to name when only spaces would say how far in a line is', async () => {
      const { call, pending } = withNote('- one\n  - [ ] two\n    - three\n\n> - a\n>   - b');
      for (const [find, replaceWith] of [
        ['  - [ ] two', '- [ ] two'],
        // Moved out, or only without its spaces: nobody can tell.
        ['  - [ ] two', '- [x] two'],
        ['- [ ] two', '  - [x] two'],
        ['  - b', '- b'],
      ]) {
        const { error } = await call('change_note', { changes: [{ find, replaceWith }] });
        expect(error, find).toContain('changes[0]: `find` and `replaceWith` begin with different');
      }
      expect(pending()).toEqual([]);
      const changes = [{ find: '- [ ] two', replaceWith: '- [x] two' }];
      expect((await call('change_note', { changes })).isError).toBe(false);
    });

    it('is not written into the middle of a link', async () => {
      const link = '[![Cell](fairuz-drawing:drw_1)](fairuz-item:whiteboards/whiteboard/pi_1)';
      const page = '[p. 5](fairuz-resource:res_1#page=5)';
      const { call, pending } = withNote(`See ${page} there.\n\n${link}\n\nThe end.`);
      for (const find of [
        'whiteboard/pi_1)\n\nThe',
        `${link.slice(0, 30)}`,
        '5](fairuz-resource:res_1',
        'See [p.',
      ]) {
        const { error } = await call('change_note', { changes: [{ find, replaceWith: 'x' }] });
        expect(error, find).toContain('changes[0]: this cuts through the link');
      }
      expect(pending()).toEqual([]);
      // The words of a link, all of one, and one that is still there after.
      for (const [find, replaceWith] of [
        ['Cell', 'My cell'],
        [`${page} there`, 'page 5'],
        ['pi_1)\n\nThe end.', 'pi_1)\n\nThis is all.'],
      ]) {
        const { error } = await call('change_note', { changes: [{ find, replaceWith }] });
        expect(error, find).toBeUndefined();
      }
    });

    it('hears which signs stay the text that the learner typed', async () => {
      const note = '\\# Cells\n\n21\\. Januar\n\nTeh end';
      const { call, pending } = withNote(note);
      const bare = note.replaceAll('\\', '').replace('Teh', 'The');
      await call('read_note', {});
      const all = await call('change_note', { markdown: bare });
      expect(all).toMatchObject({
        staysText: { lines: ['# Cells', '21. Januar'], why: expect.stringContaining('typed') },
      });
      expect(pending()).toMatchObject([{ markdown: note.replace('Teh', 'The') }]);
      // Only that is what they asked for.
      const heading = { changes: [{ find: '\\# Cells', replaceWith: '# Cells' }] };
      const made = await call('change_note', heading);
      expect(made).not.toHaveProperty('staysText');
      expect((await call('read_note', {})).markdown).toContain('\n# Cells\n\n21\\. Januar');
    });

    it('hears which place was left out', async () => {
      const { db, note, call, pending } = withNote();
      await call('change_note', {
        changes: [
          { find: 'one', replaceWith: '1' },
          { find: 'two', replaceWith: '2' },
        ],
      });
      const [first, second] = pending();
      db.applyNoteAdditions({
        notePageId: note.id,
        applied: [first!.id],
        failed: [{ id: second!.id, error: 'Not this.' }],
      });
      expect(await call('read_note', {})).toMatchObject({
        recentlyFailed: [{ passage: 'two', error: 'Not this.' }],
      });
    });

    it('hears of what the learner undid', async () => {
      const { db, note, call, pending } = withNote();
      await call('change_note', {
        changes: [{ find: 'one', replaceWith: '1' }],
        caption: 'Digits',
      });
      const { id } = pending()[0]!;
      const swap = swapOf({ type: 'paragraph' });
      db.applyNoteAdditions({
        notePageId: note.id,
        applied: [id],
        failed: [],
        swaps: [{ id, swap }],
      });
      expect(db.listNoteAdditionsToShow(note.id)).toMatchObject([{ id, swap }]);
      const settle = (to: 'undone' | 'there' | 'kept') =>
        db.settleNoteChanges({ notePageId: note.id, ids: [id], to });
      settle('undone');
      // What it did is kept, for when it comes back with redo.
      expect(db.listNoteAdditionsToShow(note.id)).toMatchObject([{ status: 'undone', swap }]);
      settle('there');
      expect(db.listNoteAdditionsToShow(note.id)).toMatchObject([{ status: 'applied', swap }]);
      settle('undone');
      expect(await call('read_note', {})).toMatchObject({
        undoneByLearner: [{ caption: 'Digits' }],
      });
    });

    it('keeps the note from before for a week, and as long as Undo could need it', async () => {
      const { db, note, call, pending } = withNote();
      const DAY = 24 * 60 * 60 * 1000;
      const [first, second] = [new Date('2026-12-01T10:00:00Z'), new Date('2026-12-04T10:00:00Z')];
      const versions = () => db.listNotesBefore(note.id).map(({ id }) => id);
      const change = async (find: string, replaceWith: string, at: Date) => {
        await call('change_note', { changes: [{ find, replaceWith }] });
        const { id } = pending()[0]!;
        const line = { type: 'paragraph', content: [{ type: 'text', text: find }] };
        const swap = { ...swapOf(line), note: [line] };
        const swaps = [{ id, swap }];
        vi.setSystemTime(at);
        const input = { notePageId: note.id, applied: [id], failed: [], swaps };
        const { additions } = db.applyNoteAdditions(input)!;
        // The whole note does not go along with each change: it is asked for when it is needed.
        expect(additions).toMatchObject([{ id, swap: { note: null } }]);
        expect(db.getNoteBefore(note.id, id)!.markdown).toBe(find);
        return id;
      };
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const [short, back] = [await change('one', '1', first), await change('two', '2', second)];
        const after = (days: number) => {
          db.forgetOldNoteChanges(new Date(first.getTime() + days * DAY));
          return versions();
        };
        expect(after(6)).toEqual([back, short]);
        // The second can still be undone, which would take the old words out again.
        expect(after(8)).toEqual([back, short]);
        db.settleNoteChanges({ notePageId: note.id, ids: [back], to: 'kept' });
        expect(after(8)).toEqual([back]);
        expect(after(11)).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('can be undone for a week, and a picture it took out is kept as long', async () => {
      const { db, note, call, pending, project } = withNote();
      const drawing = db.insertDrawing({
        projectId: project.id,
        kind: 'attachment',
        mimeType: 'image/png',
        imagePath: '/nowhere.png',
        width: 1,
        height: 1,
      });
      await call('change_note', { changes: [{ find: 'one', replaceWith: '1' }] });
      const { id } = pending()[0]!;
      const image = { type: 'noteImage', attrs: { drawingId: drawing.id } };
      const swap = swapOf(image);
      db.applyNoteAdditions({
        notePageId: note.id,
        applied: [id],
        failed: [],
        swaps: [{ id, swap }],
      });
      const isKept = () => !db.deleteDrawingIfUnreferenced(drawing.id);
      db.forgetOldNoteChanges();
      expect(isKept()).toBe(true);
      db.forgetOldNoteChanges(new Date(Date.now() + 8 * 24 * 60 * 60 * 1000));
      expect(db.listNoteAdditionsToShow(note.id)).toEqual([]);
      expect(isKept()).toBe(false);
    });
  });

  it('enforces per-turn and pending note addition budgets', async () => {
    const { db, executor, project } = setup({ maxNoteAdditionsPerTurn: 1, maxPending: 1 });
    db.createNotePage({ projectId: project.id, title: 'Notes' });
    const first = await executor.execute(
      { projectId: project.id, turnId: 'turn-1' },
      'append_to_note',
      { noteTitle: 'Notes', markdown: 'One' },
    );
    expect(first.isError).toBe(false);

    const turnBlocked = await executor.execute(
      { projectId: project.id, turnId: 'turn-1' },
      'append_to_note',
      { noteTitle: 'Notes', markdown: 'Two' },
    );
    expect(turnBlocked.isError).toBe(true);

    executor.releaseTurnBudget('turn-1');
    const pendingBlocked = await executor.execute(
      { projectId: project.id, turnId: 'turn-2' },
      'append_to_note',
      { noteTitle: 'Notes', markdown: 'Three' },
    );
    expect(pendingBlocked.isError).toBe(true);
  });

  it('includes note pages in Markdown project export and project context', async () => {
    const { db, paths, executor, project } = setup();
    const resource = db.insertResource({
      projectId: project.id,
      title: 'Rudin [3rd ed]',
      sha256: 'abc123',
      filePath: '/tmp/rudin.pdf',
      captureProfile: 'text_first',
      pageCount: 342,
      toc: [],
    });
    db.createNotePage({
      projectId: project.id,
      title: 'Proof Sketch',
      markdown: `Use compactness of $[0, 1]$ [p. 36](fairuz-resource:${resource.id}#page=36 "every open cover (of K) … has") and [Theorem 2](fairuz-resource:missing#page=5).`,
    });

    const chat = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const cite = `[p. 26](fairuz-resource:${resource.id}#page=36)`;
    db.insertMessage({
      threadId: chat.id,
      role: 'assistant',
      content: `Stated on ${cite}, written \`${cite}\`.`,
    });
    const passage = db.insertCrop({
      id: 'crop_rudin_40',
      projectId: project.id,
      resourceId: resource.id,
      threadId: chat.id,
      pageNum: 40,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.4, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'Compact sets are closed',
    });
    db.insertMessage({
      threadId: chat.id,
      role: 'user',
      content: `Why does [p. 40](fairuz-attachment:capture/${passage.id}) hold?`,
      captureIds: [passage.id],
    });

    db.saveArtifact({
      projectId: project.id,
      primitive: 'assessment',
      title: 'Compactness',
      payload: AssessmentPayloadSchema.parse({
        mode: 'practice',
        items: [
          {
            id: 'q1',
            kind: 'short_answer',
            prompt: `What does [p. 26](fairuz-resource:${resource.id}#page=36 "a compact set") say?`,
          },
        ],
      }),
    });

    const exported = exportProjectMarkdown(db, paths.exportsDir, project.id, false);
    expect(exported.markdown).toContain('What does [Rudin \\[3rd ed\\], p. 36] say?');
    expect(exported.markdown).toContain(
      `Stated on [Rudin \\[3rd ed\\], p. 36], written \`${cite}\`.`,
    );
    expect(exported.markdown).toContain('Why does [Rudin \\[3rd ed\\], p. 40] hold?');
    expect(exported.markdown).toContain('## Notes');
    expect(exported.markdown).toContain('### Proof Sketch');
    expect(exported.markdown).toContain(
      'Use compactness of $[0, 1]$ [Rudin \\[3rd ed\\], p. 36] and [p. 5].',
    );

    const ctx = await executor.execute({ projectId: project.id }, 'get_project_context', {});
    expect(ctx.isError).toBe(false);
    expect((ctx.output as { notePages: { title: string }[] }).notePages[0]?.title).toBe(
      'Proof Sketch',
    );
  });

  it('puts what the tutor wrote on a highlight after the words that the learner had just begun', async () => {
    const { db, executor, project } = setup();
    const resource = db.insertResource({
      projectId: project.id,
      title: 'Rudin',
      sha256: 'hash-rudin',
      filePath: '/tmp/rudin.pdf',
      captureProfile: 'text_first',
      pageCount: 200,
      toc: [],
    });
    const highlight = (id: string) =>
      db.insertCrop({
        id,
        projectId: project.id,
        resourceId: resource.id,
        threadId: null,
        pageNum: 10,
        spot: { in: 'page', bbox: { x: 0.1, y: 0.3, width: 0.5, height: 0.1 }, boxes: [] },
        dpi: 216,
        captureKind: 'text_highlight',
        imagePath: null,
        extractedText: 'Completeness axiom',
      }).id;
    const saying = (text: string) => ({
      content: JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      }),
      markdown: text,
    });
    const scope = { projectId: project.id, threadId: null, turnId: 't1' };
    const cropId = highlight('crop_1');
    const sketch = 'pi_sketch00000001';
    const markdown = `Every bounded set has a supremum.\n\n[Sketch](${pluginItemHref({ ...WHITEBOARD_ITEM, id: sketch })})`;
    await executor.execute(scope, 'append_to_note', { cropId, caption: 'Why', markdown });
    const { id } = db.getNotePageByCropId(cropId)!;
    db.items.createInNote({
      ...WHITEBOARD_ITEM,
      id: sketch,
      projectId: project.id,
      notePageId: id,
      title: 'Sketch',
    });

    const words = saying('Mine');
    const first = db.ensureNotePageForCrop({ cropId, ...words, isBegun: true });
    expect(first).toMatchObject({ created: false, notePage: { id, excerpt: 'Mine' } });
    expect(first.waits).toMatchObject({ caption: 'Why', markdown, turnId: 't1' });
    expect(db.getNotePageDetail(id)).toMatchObject(words);
    expect(db.listNoteAdditionsToShow(id)).toEqual([first.waits]);
    // What waits is not lost for anybody, and neither is the sketch in it.
    const { output } = await executor.execute(scope, 'read_note', { cropId });
    expect((output as { markdown: string }).markdown).toContain('Mine\n\nEvery bounded set');
    db.items.sweepOrphans({ now: new Date('2099-01-01') });
    expect(db.items.get(sketch)?.notePageId).toBe(id);

    // The same words once more, when the first answer was lost. Those of the learner never wait.
    const again = db.ensureNotePageForCrop({ cropId, ...saying('Mine too'), isBegun: true });
    expect(again.waits).toBeUndefined();
    expect(db.getNotePageDetail(id)).toMatchObject(words);
    expect(db.listNoteAdditionsToShow(id)).toHaveLength(1);

    // Whoever adds to the note itself, as “Ask for a note” does, changes nothing here.
    const other = highlight('crop_2');
    await executor.execute(scope, 'append_to_note', { cropId: other, markdown: 'Why?' });
    const kept = db.ensureNotePageForCrop({ cropId: other, ...words });
    expect([kept.waits, kept.notePage.excerpt]).toEqual([undefined, 'Why?']);
  });

  it('keeps highlight-attached notes out of standalone filters, detachCropFromThread, and supports cropId tools', async () => {
    const { db, executor, project, saved, savedPages } = setup();
    const resource = db.insertResource({
      projectId: project.id,
      title: 'Rudin',
      sha256: 'hash-rudin',
      filePath: '/tmp/rudin.pdf',
      captureProfile: 'text_first',
      pageCount: 200,
      toc: [],
    });
    const standalone = db.createNotePage({
      projectId: project.id,
      title: 'Notes',
      markdown: 'Main notes',
    });
    const crop = db.insertCrop({
      id: 'crop_rudin_1',
      projectId: project.id,
      resourceId: resource.id,
      threadId: null,
      pageNum: 10,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.3, width: 0.5, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'Completeness axiom',
    });

    // read_note on a highlight with no note yet reports empty cleanly.
    const emptyRead = await executor.execute({ projectId: project.id }, 'read_note', {
      cropId: crop.id,
    });
    expect(emptyRead.isError).toBe(false);
    expect((emptyRead.output as { notePage: null; isEmpty: boolean }).isEmpty).toBe(true);

    // First append_to_note with cropId writes straight to the new attached page (no queue).
    const firstAppend = await executor.execute(
      { projectId: project.id, turnId: 't-crop-1' },
      'append_to_note',
      { cropId: crop.id, markdown: 'Initial highlight note.' },
    );
    expect(firstAppend.isError).toBe(false);
    const createdInfo = firstAppend.output as {
      notePage: { id: string; title: string };
      createdNotePage: boolean;
    };
    expect(createdInfo.createdNotePage).toBe(true);
    expect(savedPages).toEqual([createdInfo.notePage.id]);
    expect(saved).toEqual([]);
    expect(db.getNotePageDetail(createdInfo.notePage.id)?.content).toBeNull();
    expect(db.getNotePageDetail(createdInfo.notePage.id)?.markdown).toBe('Initial highlight note.');

    // Standalone filters ignore the newer attached page.
    expect(db.getLatestNotePage(project.id)?.id).toBe(standalone.id);
    expect(db.findNotePageByTitle(project.id, createdInfo.notePage.title)).toBeNull();
    const secondStandalone = db.createNotePage({ projectId: project.id });
    expect(secondStandalone.title).toBe('Notes 2');

    // Second append_to_note with cropId queues a pending addition.
    const secondAppend = await executor.execute(
      { projectId: project.id, turnId: 't-crop-1' },
      'append_to_note',
      { cropId: crop.id, caption: 'Follow-up', markdown: 'More detail.' },
    );
    expect(secondAppend.isError).toBe(false);
    expect(saved).toHaveLength(1);
    expect(db.listNoteAdditions(createdInfo.notePage.id, { status: 'pending' })).toHaveLength(1);

    // read_note with cropId returns the attached note and excludes it from otherNotes (standalone only).
    const readBack = await executor.execute({ projectId: project.id }, 'read_note', {
      cropId: crop.id,
    });
    expect(readBack.isError).toBe(false);
    const readData = readBack.output as {
      notePage: { id: string };
      markdown: string;
      otherNotes: { id: string }[];
    };
    expect(readData.notePage.id).toBe(createdInfo.notePage.id);
    expect(readData.markdown).toContain('Initial highlight note.');
    expect(readData.otherNotes.map((n) => n.id)).not.toContain(createdInfo.notePage.id);
    expect(readData.otherNotes.map((n) => n.id)).toContain(standalone.id);

    // get_project_context lists standalone notes only.
    const ctx = await executor.execute({ projectId: project.id }, 'get_project_context', {});
    const ctxIds = (ctx.output as { notePages: { id: string }[] }).notePages.map((n) => n.id);
    expect(ctxIds).not.toContain(createdInfo.notePage.id);
    expect(ctxIds).toContain(standalone.id);

    // detachCropFromThread never takes a crop that has an attached note page off the page.
    const thread = db.createThread({
      projectId: project.id,
      scope: 'anchor',
      title: 'Highlight chat',
      resourceId: resource.id,
      pageNum: 10,
      pinned: false,
    });
    const ownedCrop = db.insertCrop({
      id: 'crop_owned_1',
      projectId: project.id,
      resourceId: resource.id,
      threadId: thread.id,
      pageNum: 11,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.3, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'Keep me',
    });
    db.ensureNotePageForCrop({ cropId: ownedCrop.id, markdown: 'User note' });
    const detachRes = db.detachCropFromThread(ownedCrop.id, thread.id);
    expect(detachRes.leftPage).toBe(false);
    expect(db.getCrop(ownedCrop.id)).not.toBeNull();
  });

  it('exports standalone notes and Highlight notes separately, sorted by page and y', () => {
    const { db, paths, project } = setup();
    const resource = db.insertResource({
      projectId: project.id,
      title: 'Linear Algebra',
      sha256: 'hash-la',
      filePath: '/tmp/la.pdf',
      captureProfile: 'text_first',
      pageCount: 100,
      toc: [],
    });
    db.createNotePage({
      projectId: project.id,
      title: 'Summary Page',
      markdown: 'Standalone content.',
    });
    const cBottom = db.insertCrop({
      id: 'crop_la_bottom',
      projectId: project.id,
      resourceId: resource.id,
      threadId: null,
      pageNum: 5,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.8, width: 0.4, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'Bottom passage',
    });
    const cTop = db.insertCrop({
      id: 'crop_la_top',
      projectId: project.id,
      resourceId: resource.id,
      threadId: null,
      pageNum: 5,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.2, width: 0.4, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'crop',
      imagePath: null,
      extractedText: '',
    });
    const cEmpty = db.insertCrop({
      id: 'crop_la_empty',
      projectId: project.id,
      resourceId: resource.id,
      threadId: null,
      pageNum: 6,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.2, width: 0.4, height: 0.1 }, boxes: [] },
      dpi: 216,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'Ignored empty',
    });
    db.ensureNotePageForCrop({
      cropId: cBottom.id,
      markdown: `See [p. 2](fairuz-resource:${resource.id}#page=2).`,
    });
    db.ensureNotePageForCrop({ cropId: cTop.id, markdown: 'Top note.' });
    db.ensureNotePageForCrop({ cropId: cEmpty.id, markdown: '   ' });

    const { markdown } = exportProjectMarkdown(db, paths.exportsDir, project.id, false);
    const notesIdx = markdown.indexOf('## Notes');
    const highlightIdx = markdown.indexOf('## Highlight notes');
    expect(notesIdx).toBeGreaterThan(-1);
    expect(highlightIdx).toBeGreaterThan(notesIdx);

    const notesSection = markdown.slice(notesIdx, highlightIdx);
    expect(notesSection).toContain('### Summary Page');
    expect(notesSection).not.toContain('Top note.');

    const hlSection = markdown.slice(highlightIdx);
    expect(hlSection).toContain('### Linear Algebra');
    expect(hlSection).toContain('> Selected area');
    expect(hlSection).toContain('> Bottom passage');
    expect(hlSection).toContain('See [Linear Algebra, p. 2].');
    expect(hlSection).not.toContain('Ignored empty');
    expect(hlSection.indexOf('Top note.')).toBeLessThan(hlSection.indexOf('Bottom passage'));
  });

  it('describes embedded sketches in read_note and refreshes stale previews for read_note and export', async () => {
    const { db, paths, executor, project } = setup();
    const note = db.createNotePage({ projectId: project.id, title: 'Optics' });
    const oldPreview = db.insertDrawing({
      projectId: project.id,
      kind: 'ink',
      mimeType: 'image/png',
      imagePath: '/tmp/old.png',
      width: 100,
      height: 100,
    });
    const newPreview = db.insertDrawing({
      projectId: project.id,
      kind: 'ink',
      mimeType: 'image/png',
      imagePath: '/tmp/new.png',
      width: 100,
      height: 100,
    });
    const board = db.items.createInNote({
      ...WHITEBOARD_ITEM,
      id: 'pi_222233334444',
      projectId: project.id,
      notePageId: note.id,
      title: 'Ray diagram',
    });
    db.items.update(board.id, {
      data: '{}',
      dataVersion: 1,
      markdown: 'rectangle "Lens"',
      imageDrawingId: oldPreview.id,
    });
    db.updateNotePage(note.id, {
      content: JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'pluginItem',
            attrs: {
              ...WHITEBOARD_ITEM,
              itemId: board.id,
              drawingId: oldPreview.id,
              caption: 'Ray diagram',
            },
          },
        ],
      }),
    });
    // Board preview advances without rewriting the note's cached drawingId.
    db.items.update(board.id, { imageDrawingId: newPreview.id });

    const out = await executor.execute({ projectId: project.id }, 'read_note', {
      notePageId: note.id,
    });
    expect(out.isError).toBe(false);
    const data = out.output as {
      markdown: string;
      items: Array<{
        itemId: string;
        caption: string;
        content: string;
      }>;
    };
    expect(data.markdown).toContain(
      `[![Ray diagram](fairuz-drawing:${newPreview.id})](fairuz-item:whiteboards/board/${board.id})`,
    );
    expect(data.items).toEqual([
      expect.objectContaining({
        itemId: board.id,
        plugin: 'whiteboards',
        kind: 'board',
        caption: 'Ray diagram',
        content: 'rectangle "Lens"',
      }),
    ]);

    const { markdown } = exportProjectMarkdown(db, paths.exportsDir, project.id, false);
    expect(markdown).toContain(
      `[![Ray diagram](fairuz-drawing:${newPreview.id})](fairuz-item:whiteboards/board/${board.id})`,
    );

    // Emptied since, it has no picture, whatever the note still says.
    db.items.update(board.id, { imageDrawingId: null });
    const emptied = await executor.execute({ projectId: project.id }, 'read_note', {
      notePageId: note.id,
    });
    expect(emptied.output).toMatchObject({ items: [{ hasPicture: false }] });
    expect(JSON.stringify(emptied.output)).not.toContain('fairuz-drawing:');
    const later = exportProjectMarkdown(db, paths.exportsDir, project.id, false).markdown;
    expect(later).toContain(`[Ray diagram](fairuz-item:whiteboards/board/${board.id})`);
    expect(later).not.toContain('fairuz-drawing:');
  });

  it('attaches rendered images for embedded sketches, note images, PDF crops, and markdown-only notes (project-scoped)', async () => {
    const { db, paths, executor, project } = setup();
    const otherProject = db.createProject({ name: 'Other' });
    mkdirSync(paths.drawingsDir, { recursive: true });
    mkdirSync(paths.cropsDir, { recursive: true });

    const sketchPng = Buffer.from('fake-sketch-png-bytes');
    const photoJpg = Buffer.from('fake-photo-jpg-bytes');
    const cropPng = Buffer.from('fake-crop-png-bytes');
    const secretPng = Buffer.from('secret-other-project-bytes');

    const sketchPath = join(paths.drawingsDir, 'sketch.png');
    const photoPath = join(paths.drawingsDir, 'photo.jpg');
    const cropPath = join(paths.cropsDir, 'crop.png');
    const secretPath = join(paths.drawingsDir, 'secret.png');
    writeFileSync(sketchPath, sketchPng);
    writeFileSync(photoPath, photoJpg);
    writeFileSync(cropPath, cropPng);
    writeFileSync(secretPath, secretPng);

    const sketchDrawing = db.insertDrawing({
      projectId: project.id,
      kind: 'ink',
      mimeType: 'image/png',
      imagePath: sketchPath,
      width: 400,
      height: 300,
    });
    const photoDrawing = db.insertDrawing({
      projectId: project.id,
      kind: 'attachment',
      mimeType: 'image/jpeg',
      imagePath: photoPath,
      width: 300,
      height: 200,
    });
    const secretDrawing = db.insertDrawing({
      projectId: otherProject.id,
      kind: 'attachment',
      mimeType: 'image/png',
      imagePath: secretPath,
      width: 100,
      height: 100,
    });
    const resource = db.insertResource({
      projectId: project.id,
      title: 'Algebra',
      sha256: 'hash_alg',
      filePath: '/tmp/algebra.pdf',
      captureProfile: 'text_first',
      pageCount: 10,
      toc: [],
    });
    const crop = db.insertCrop({
      id: 'crop_alg_prop1',
      projectId: project.id,
      resourceId: resource.id,
      threadId: null,
      pageNum: 4,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.5, height: 0.2 }, boxes: [] },
      dpi: 216,
      captureKind: 'crop',
      imagePath: cropPath,
      extractedText: 'Proposition 1',
    });

    const note = db.createNotePage({ projectId: project.id, title: 'Subgroup proof' });
    const board = db.items.createInNote({
      ...WHITEBOARD_ITEM,
      id: 'pi_333344445555',
      projectId: project.id,
      notePageId: note.id,
      title: 'Proof sketch',
    });
    db.items.update(board.id, {
      data: '{}',
      dataVersion: 1,
      markdown: '2 freehand strokes',
      imageDrawingId: sketchDrawing.id,
    });

    db.updateNotePage(note.id, {
      content: JSON.stringify({
        type: 'doc',
        content: [
          {
            type: 'pluginItem',
            attrs: {
              ...WHITEBOARD_ITEM,
              itemId: board.id,
              drawingId: sketchDrawing.id,
              title: 'Sketch',
              caption: 'My proof',
            },
          },
          {
            type: 'noteImage',
            attrs: { drawingId: photoDrawing.id, alt: 'Whiteboard photo', caption: 'Board photo' },
          },
          {
            type: 'noteImage',
            attrs: { cropId: crop.id, alt: 'Prop 1', caption: '', pageNum: 4 },
          },
          {
            type: 'noteImage',
            attrs: { drawingId: secretDrawing.id, alt: 'Cross-project', caption: 'Should skip' },
          },
        ],
      }),
    });

    const out = await executor.execute({ projectId: project.id }, 'read_note', {
      notePageId: note.id,
    });
    expect(out.isError).toBe(false);
    expect(out.images).toHaveLength(3);
    expect(out.images?.map((img) => ({ label: img.label, mimeType: img.mimeType }))).toEqual([
      { label: 'Sketch: My proof', mimeType: 'image/png' },
      { label: 'Note image: Board photo', mimeType: 'image/jpeg' },
      { label: 'Note PDF crop (p. 4): Prop 1', mimeType: 'image/png' },
    ]);

    const data = out.output as {
      items: Array<{
        itemId: string;
        hasPicture: boolean;
        workspacePath?: string;
        pictureNote: string;
      }>;
      images: Array<{
        kind: 'drawing' | 'crop';
        drawingId?: string;
        cropId?: string;
        included: boolean;
        workspacePath?: string;
      }>;
    };
    expect(data.items[0]).toMatchObject({ itemId: board.id, hasPicture: true });
    expect(data.items[0]?.pictureNote).toContain('Look at it directly');
    expect(data.images).toHaveLength(2);
    expect(data.images.map((i) => i.drawingId ?? i.cropId)).toEqual([photoDrawing.id, crop.id]);

    // Every returned image is also materialized inside the project's ephemeral workspace.
    const wsDir = resolveProjectWorkspaceDir(paths.workspacesDir, project.id);
    for (const img of out.images ?? []) {
      expect(img.workspacePath).toBeTruthy();
      expect(existsSync(join(wsDir, img.workspacePath!))).toBe(true);
    }

    // Markdown-only note (content_json = null) also attaches referenced drawings and crops.
    const mdNote = db.createNotePage({
      projectId: project.id,
      title: 'Markdown only',
      markdown: `Check ![Photo](fairuz-drawing:${photoDrawing.id}) and ![Crop](fairuz-crop:${crop.id})`,
    });
    const mdOut = await executor.execute({ projectId: project.id }, 'read_note', {
      notePageId: mdNote.id,
    });
    expect(mdOut.isError).toBe(false);
    expect(mdOut.images).toHaveLength(2);
  });
});
