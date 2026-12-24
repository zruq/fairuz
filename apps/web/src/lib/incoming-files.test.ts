import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vite-plus/test';
import { filesDropped, readableName, unzipFile } from './incoming-files.ts';

function zipOf(entries: Record<string, string>, name = 'Biology.zip'): File {
  const bytes = zipSync(
    Object.fromEntries(Object.entries(entries).map(([path, text]) => [path, strToU8(text)])),
  );
  return new File([bytes as Uint8Array<ArrayBuffer>], name, { lastModified: 5 });
}

const gone = () => new DOMException('It is no longer there', 'NotFoundError');

function fileEntry(name: string, opens = true) {
  return {
    name,
    isDirectory: false,
    file: (resolve: (file: File) => void, reject: (err: unknown) => void) =>
      opens ? resolve(new File(['x'], name)) : reject(gone()),
  };
}

/** A folder that gives its entries in turns, and fails after the last when it is not `whole`. */
function folderEntry(name: string, turns: unknown[][], whole = true) {
  const left = [...turns];
  const readEntries = (resolve: (entries: unknown[]) => void, reject: (err: unknown) => void) =>
    left.length > 0 || whole ? resolve(left.shift() ?? []) : reject(gone());
  return { name, isDirectory: true, createReader: () => ({ readEntries }) };
}

function dropOf(entries: Array<{ name: string; isDirectory: boolean }>): DataTransfer {
  const items = entries.map((entry) => ({
    kind: 'file',
    webkitGetAsEntry: () => entry,
    getAsFile: () => (entry.isDirectory ? null : new File(['x'], entry.name)),
  }));
  return { items } as unknown as DataTransfer;
}

describe('incoming files', () => {
  it('takes what can be read of a drop, and names the rest', async () => {
    const { files, unopened } = await filesDropped(
      dropOf([
        fileEntry('main.pdf'),
        folderEntry('Course', [
          [fileEntry('a.pdf'), fileEntry('gone.pdf', false)],
          [folderEntry('Week 1', [[fileEntry('b.pdf')]], false), fileEntry('c.pdf')],
        ]),
        fileEntry('broken.zip'),
      ]),
    );
    expect(files.map((f) => [...f.folders, f.file.name].join('/'))).toEqual([
      'main.pdf',
      'Course/a.pdf',
      'Course/Week 1/b.pdf',
      'Course/c.pdf',
    ]);
    expect(unopened).toEqual(['gone.pdf', 'Week 1', 'broken.zip']);
  });

  it('takes a link dragged from a browser, unless a picture came with it', async () => {
    const data = { getData: () => '# A page\r\nhttps://a.example/cells\r\nfile:///etc/hosts' };
    expect(await filesDropped({ ...data, items: [] } as unknown as DataTransfer)).toEqual({
      files: [],
      unopened: [],
      links: ['https://a.example/cells'],
    });
    const { items } = dropOf([fileEntry('cell.png')]);
    const picture = await filesDropped({ ...data, items } as unknown as DataTransfer);
    expect(picture.files.map(({ file }) => file.name)).toEqual(['cell.png']);
    expect(picture.links).toBeUndefined();
  });

  it('opens a zip as a folder of its name', async () => {
    const file = zipOf({
      'Week 1/slides.pdf': 'one',
      'Week 1/photos/a.jpg': 'two',
      'syllabus.pdf': 'three',
      '__MACOSX/Week 1/._slides.pdf': 'junk',
      'Week 1/.DS_Store': 'junk',
    });
    const files = await unzipFile({ file, folders: ['Spring'] });
    expect(files.map((f) => [...f.folders, f.file.name].join('/')).sort()).toEqual([
      'Spring/Biology/Week 1/photos/a.jpg',
      'Spring/Biology/Week 1/slides.pdf',
      'Spring/Biology/syllabus.pdf',
    ]);
    const slides = files.find((f) => f.file.name === 'slides.pdf');
    expect(await slides?.file.text()).toBe('one');
    expect(slides?.file.lastModified).toBe(5);
  });

  it('refuses a file that is not a zip', async () => {
    const file = new File(['not a zip'], 'broken.zip');
    await expect(unzipFile({ file, folders: [] })).rejects.toThrow();
  });

  it('reads names that a zip did not mark as UTF-8', () => {
    const asBytes = (name: string) => String.fromCharCode(...new TextEncoder().encode(name));
    expect(readableName(asBytes('Résumé.pdf'))).toBe('Résumé.pdf');
    expect(readableName(asBytes('الدرس ١.pdf'))).toBe('الدرس ١.pdf');
    // Already read right, or in an older encoding: left alone.
    expect(readableName('الدرس.pdf')).toBe('الدرس.pdf');
    expect(readableName('caf\u00e9.pdf')).toBe('caf\u00e9.pdf');
  });
});
