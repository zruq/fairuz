import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { IntakeItem } from '../lib/file-intake.ts';
import type { Incoming } from '../lib/incoming-files.ts';
import { rememberHash, standInFor } from './give-file.ts';
import { areInSteps, type FilesTaker, provisionalName, useNewProject } from './new-project.ts';

const opened = vi.hoisted(() => ({ wait: Promise.resolve() }));
vi.mock('../lib/covers.ts', () => ({
  COVERS_MAX: 3,
  openItem: async (item: IntakeItem) => {
    await opened.wait;
    const none = { unreadable: [], isProtected: [] };
    if (item.kind === 'images') {
      const covers = item.pictures.slice(-3).map(({ file }) => ({ id: file.name }));
      return { ...none, item, covers };
    }
    if (item.kind === 'web') return { ...none, item, covers: [] };
    const content = await item.file.text();
    const left = { ...none, item: null, covers: [] };
    if (content === 'damaged') return { ...left, unreadable: [item.file.name] };
    if (content === 'protected') return { ...left, isProtected: [item.file.name] };
    return { ...none, item, covers: [{ id: item.file.name }] };
  },
}));

const file = (name: string, content = 'pages') => new File([content], name, { lastModified: 1 });
const came = (files: File[], rest: Partial<Incoming> = {}): Promise<Incoming> =>
  Promise.resolve({
    files: files.map((each) => ({ file: each, folders: [] })),
    unopened: [],
    ...rest,
  });
const state = () => useNewProject.getState();
const titles = () => state().files.map(({ item }) => item.title);

const name = () => provisionalName(state().files);

/** Lets a file go on being opened until `finish` is called. */
function heldBack() {
  let finish = () => {};
  opened.wait = new Promise((resolve) => (finish = resolve));
  return () => finish();
}

function taker() {
  const taken: string[] = [];
  const leftOut = vi.fn<FilesTaker['leaveOut']>();
  const add: FilesTaker['add'] = (item) => void taken.push(item.title);
  return { taken, leftOut, taker: { add, leaveOut: leftOut } };
}

describe('a new project', () => {
  beforeEach(() => {
    opened.wait = Promise.resolve();
    state().reset();
  });

  it('is called after its first file, before anyone says better', async () => {
    await state().add(came([file('History.pdf')]));
    await state().add(came([file('Biology.epub')]));
    expect(titles()).toEqual(['History', 'Biology']);
    expect(name()).toBe('History');
  });

  it('takes a copy of a file that was opened from outside once, also while the first is read', async () => {
    const about = { type: '', lastModified: 1, problem: null };
    const [one, copy, other] = ['a.pdf', 'a (1).pdf', 'b.pdf'].map((name, i) => {
      rememberHash(`id_${i}`, name === 'b.pdf' ? 'other' : 'same');
      return standInFor({ id: `id_${i}`, name, ...about });
    });
    const finish = heldBack();
    const adding = [one, copy, other].map((each) => state().add(came([each!])));
    expect(areInSteps(['same'])).toBe(false);
    finish();
    await Promise.all(adding);
    expect(titles()).toEqual(['a', 'b']);
    expect([areInSteps(['same', 'other']), areInSteps(['same', null]), areInSteps([])]).toEqual([
      true,
      false,
      false,
    ]);
    // Of a file that was dropped, nobody knows it.
    await state().add(came([file('a.pdf')]));
    expect(titles()).toEqual(['a', 'b', 'a']);
  });

  it('has no name from photos, and takes the one of a page on the web', async () => {
    await state().add(came([file('IMG_1.jpg'), file('IMG_2.jpg')]));
    expect(name()).toBe('');
    await state().add(came([], { links: ['https://a.example/wiki/Cell_biology'] }));
    expect(name()).toBe('Cell biology');
    // The page's own title is what its document gets.
    expect(titles().at(-1)).toBe('');
  });

  it('puts photos added in several goes in one document', async () => {
    await state().add(came([file('IMG_1.jpg'), file('IMG_2.jpg')]));
    await state().add(came([file('IMG_2.jpg'), file('IMG_3.jpg'), file('IMG_4.jpg')]));
    expect(state().files).toHaveLength(1);
    const [{ item, covers } = { item: null, covers: [] }] = state().files;
    const pictures = item?.kind === 'images' ? item.pictures : [];
    expect(pictures.map((picture) => picture.file.name)).toEqual([
      'IMG_1.jpg',
      'IMG_2.jpg',
      'IMG_3.jpg',
      'IMG_4.jpg',
    ]);
    // The last to come are the ones on top.
    expect(covers.map(({ id }) => id)).toEqual(['IMG_2.jpg', 'IMG_3.jpg', 'IMG_4.jpg']);
  });

  it('keeps the good files and says which were left out', async () => {
    await state().add(
      came(
        [
          file('lecture.mp3'),
          file('Broken.pdf', 'damaged'),
          file('Novel.epub', 'protected'),
          file('History.pdf'),
          file('History.pdf'),
        ],
        { unopened: ['course.zip'] },
      ),
    );
    expect(titles()).toEqual(['History']);
    expect(state().problem).toEqual({
      wrongType: ['lecture.mp3'],
      unreadable: ['course.zip', 'Broken.pdf'],
      isProtected: ['Novel.epub'],
      notMade: null,
    });
    // Still there on the question that comes by itself, gone after it.
    state().goTo('tutor');
    expect(state().problem).not.toBeNull();
    state().goTo('setup');
    expect(state().problem).toBeNull();
  });

  it('goes on without some of the files', async () => {
    await state().add(came([file('History.pdf'), file('Week 1.pptx')]));
    state().leaveOut((item) => item.kind === 'slides');
    expect(titles()).toEqual(['History']);
  });

  it('sends its files on once there is a project, those opened later too', async () => {
    const { taken, taker: takes } = taker();
    await state().add(came([file('History.pdf')]));
    const finish = heldBack();
    const adding = state().add(came([file('Biology.pdf')]));
    state().setMade('proj_1', takes);
    expect(state()).toMatchObject({ projectId: 'proj_1', open: true });
    expect(taken).toEqual(['History']);
    finish();
    await adding;
    expect(taken).toEqual(['History', 'Biology']);
  });

  it('makes photos added after that a document of their own', async () => {
    const { taker: takes } = taker();
    await state().add(came([file('IMG_1.jpg')]));
    state().setMade('proj_1', takes);
    await state().add(came([file('IMG_2.jpg')]));
    expect(state().files).toHaveLength(2);
  });

  it('goes on taking files in when it is opened before they are all read', async () => {
    const { taken, leftOut, taker: takes } = taker();
    await state().add(came([file('History.pdf')]));
    state().setMade('proj_1', takes);
    const finish = heldBack();
    const adding = state().add(came([file('Biology.pdf'), file('Broken.pdf', 'damaged')]));
    await vi.waitFor(() => expect(state().reading).toBe(true));
    state().leave();
    finish();
    await adding;
    expect(taken).toEqual(['History', 'Biology']);
    expect(leftOut).toHaveBeenCalledWith(expect.objectContaining({ unreadable: ['Broken.pdf'] }));
    // The next one starts from nothing.
    expect(state()).toMatchObject({ files: [], projectId: null, reading: false, problem: null });
  });

  it('is kept when a new one is asked for halfway, and says why it could not be made', async () => {
    state().start('proj_before');
    expect(state()).toMatchObject({ open: true, startedFrom: 'proj_before' });
    state().setNotMade('The disk is full.');
    expect(state().problem?.notMade).toBe('The disk is full.');
    state().setMade('proj_1', taker().taker);
    state().start('proj_other');
    expect(state()).toMatchObject({ projectId: 'proj_1', startedFrom: 'proj_before' });
  });

  it('forgets a file that was still being opened when the learner started over', async () => {
    const finish = heldBack();
    const adding = state().add(came([file('History.pdf')]));
    await vi.waitFor(() => expect(state().reading).toBe(true));
    state().reset();
    finish();
    await adding;
    expect(titles()).toEqual([]);
    expect(state().reading).toBe(false);
  });
});
