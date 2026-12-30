import { describe, expect, it } from 'vite-plus/test';
import {
  addItems,
  addressesIn,
  fileKind,
  type IncomingFile,
  type IntakeItem,
  isClutter,
  nameFrom,
  nameOfAddress,
  needsOffice,
  type PicturesItem,
  sortIncoming,
  splitSeparate,
} from './file-intake.ts';

const TAKEN = Date.UTC(2026, 9, 3);
const nameLoose = (taken: number) => `Photos ${new Date(taken).toISOString().slice(0, 10)}`;

function incoming(path: string, type = ''): IncomingFile {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  return { file: new File(['x'], name, { type, lastModified: TAKEN }), folders: parts };
}

const sort = (...paths: string[]) =>
  sortIncoming(
    paths.map((path) => incoming(path)),
    nameLoose,
  );

const pictureNames = (item: IntakeItem | undefined) =>
  item?.kind === 'images' ? item.pictures.map((p) => p.file.name) : null;

describe('file intake', () => {
  it('knows a file by its name, and by its type when the name says nothing', () => {
    expect(fileKind({ name: 'Week 1.PDF', type: '' })).toBe('pdf');
    expect(fileKind({ name: 'IMG_0001.HEIC', type: '' })).toBe('picture');
    expect(fileKind({ name: 'image', type: 'image/png' })).toBe('picture');
    expect(fileKind({ name: 'course.zip', type: 'application/x-zip-compressed' })).toBe('zip');
    expect(fileKind({ name: 'figure.svg', type: 'image/svg+xml' })).toBe('other');
    expect(fileKind({ name: 'grades.XLSX', type: '' })).toBe('table');
    expect(fileKind({ name: 'grades.csv', type: 'application/vnd.ms-excel' })).toBe('table');
    expect(fileKind({ name: 'grades.numbers', type: '' })).toBe('other');
  });

  it('finds web addresses in a text that is nothing else', () => {
    expect(addressesIn('https://a.example/1\n a.example/2  https://a.example/1')).toEqual([
      'https://a.example/1',
      'https://a.example/2',
    ]);
    expect(addressesIn('see https://a.example/1')).toEqual([]);
    expect(addressesIn(' ')).toEqual([]);
  });

  it('names a page by its address, or by its site when the address says nothing', () => {
    expect(nameOfAddress('https://plato.example/entries/kant-metaphysics/')).toBe(
      'Kant metaphysics',
    );
    expect(nameOfAddress('https://ar.example/wiki/%D8%AE%D9%84%D9%8A%D8%A9')).toBe('خلية');
    expect(nameOfAddress('https://www.a.example/biology/index.html')).toBe('Biology');
    expect(nameOfAddress('https://arxiv.example/pdf/1706.03762')).toBe('arxiv.example');
    expect(nameOfAddress('https://a.example/100%')).toBe('a.example');
  });

  it('names a project after the first document that has a name', () => {
    const { items } = sort('IMG_1.jpg', 'IMG_2.jpg', 'z/Trees/IMG_3.jpg');
    expect(nameFrom(items)).toBe('Trees');
    expect(nameFrom(sort('IMG_1.jpg', 'IMG_2.jpg').items)).toBe('');
  });

  it('knows which files LibreOffice opens', () => {
    const { items } = sort(
      'Essay.DOCX',
      'old.doc',
      'a.rtf',
      'Week 1.pptx',
      'b.ppt',
      'c.odp',
      'd.md',
    );
    expect(items.map(({ kind }) => kind)).toEqual([
      'word',
      'slides',
      'slides',
      'markdown',
      'word',
      'word',
      'slides',
    ]);
    expect(items.filter(needsOffice)).toHaveLength(6);
    // Fairuz reads the tables that most people have by itself.
    const tables = sort('a.csv', 'b.tsv', 'c.xlsx', 'd.xlsm', 'e.xls', 'f.ODS').items;
    expect(tables.every(({ kind }) => kind === 'table')).toBe(true);
    expect(tables.filter(needsOffice).map(({ title }) => title)).toEqual(['e', 'f']);
  });

  it('makes one document of the pictures dropped together, in the order of their names', () => {
    const { items } = sort('IMG_10.jpg', 'IMG_2.jpg', 'IMG_1.jpg');
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('Photos 2026-10-03');
    expect(pictureNames(items[0])).toEqual(['IMG_1.jpg', 'IMG_2.jpg', 'IMG_10.jpg']);
  });

  it('makes one document per folder of pictures, called after the folder', () => {
    const { items } = sort('Course/Week 2/b.png', 'Course/Week 2/a.png', 'Course/Week 10/c.png');
    // One picture on its own is called after itself.
    expect(items.map((item) => item.title)).toEqual(['Week 2', 'c']);
    expect(pictureNames(items[0])).toEqual(['a.png', 'b.png']);
  });

  it('gives each PDF a row and names what it cannot add', () => {
    const { items, skipped } = sort('b.pdf', 'talk.key', 'Course/a.v2.pdf');
    expect(items.map((item) => item.title)).toEqual(['b', 'a.v2']);
    expect(skipped).toEqual(['talk.key']);
  });

  it('adds later pictures to the ones without a folder, keeping a name the learner gave', () => {
    const [first] = sort('one.jpg').items;
    expect(first?.title).toBe('one');
    const later = sort('two.jpg', 'notes.pdf').items;

    const joined = addItems([first!], later, nameLoose);
    expect(joined.map((item) => item.title)).toEqual(['Photos 2026-10-03', 'notes']);
    expect(pictureNames(joined[0])).toEqual(['one.jpg', 'two.jpg']);

    const renamed = addItems([{ ...first!, title: 'Whiteboard' }], later, nameLoose);
    expect(renamed[0]?.title).toBe('Whiteboard');
  });

  it('keeps folders of pictures apart from later ones', () => {
    const { items } = sort('Lab/1.jpg', 'Lab/2.jpg');
    const all = addItems(items, sort('3.jpg').items, nameLoose);
    expect(all.map(pictureNames)).toEqual([['1.jpg', '2.jpg'], ['3.jpg']]);
  });

  it('splits pictures the learner wants apart, each under its own name', () => {
    const [group] = sort('a.png', 'b.png').items as [PicturesItem];
    expect(splitSeparate([group])).toEqual([group]);
    const parts = splitSeparate([{ ...group, separate: true }]);
    expect(parts.map((item) => item.title)).toEqual(['a', 'b']);
    expect(new Set(parts.map((item) => item.id)).size).toBe(2);
  });

  it('leaves out what systems hide in folders and zips', () => {
    expect(isClutter('__MACOSX/Week 1/._notes.pdf')).toBe(true);
    expect(isClutter('Week 1/.DS_Store')).toBe(true);
    expect(isClutter('Week 1/Thumbs.db')).toBe(true);
    // Word keeps one beside a document that is open.
    expect(isClutter('Week 1/~$essay.docx')).toBe(true);
    expect(isClutter('Week 1/notes.pdf')).toBe(false);
  });
});
