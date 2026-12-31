// @vitest-environment jsdom
import type { ResourceKind } from '@fairuz/contracts';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { filesChosen } from '../../lib/incoming-files.ts';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { type AddFiles, useAddFiles } from '../../state/use-add-files.ts';
import { AddFilesDialog } from './add-files-dialog.tsx';

vi.mock('../../lib/covers.ts', () => ({
  lookAt: async (_file: File, kind: ResourceKind) => ({
    cover: null,
    begins: null,
    pageCount: kind === 'pdf' ? 8 : null,
  }),
}));
/** Lets the file go in that is being added. */
const goingIn = vi.hoisted(() => [] as (() => void)[]);
vi.mock('../../state/add-item.ts', () => ({
  addItem: () => new Promise<object>((done) => goingIn.push(() => done({ id: 'r' }))),
  whyNotAdded: String,
}));

setUpWindow();
beforeEach(() => {
  goingIn.length = 0;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly #seen: (entries: object[]) => void;
      constructor(seen: (entries: object[]) => void) {
        this.#seen = seen;
      }
      observe() {
        this.#seen([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
});

async function open() {
  let files!: AddFiles;
  function Window() {
    files = useAddFiles('p');
    return <AddFilesDialog open onOpenChange={() => {}} files={files} onAdded={() => {}} />;
  }
  const t = await show([], <Window />);
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const send = async (target: Element, type: string, data: object) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    await settle(() => target.dispatchEvent(Object.assign(event, data)));
    await settle();
  };
  return {
    ...t,
    dialog,
    choose: async (...names: string[]) => {
      await settle(() => void files.take(filesChosen(names.map((name) => new File(['a'], name)))));
      await settle();
    },
    titles: () =>
      [...dialog().querySelectorAll<HTMLInputElement>('[aria-label="Title"]')].map(
        ({ value }) => value,
      ),
    isList: () => dialog().querySelector('.add-rows') !== null,
    drag: (target: Element, type: string, file = new File(['a'], 'dropped.md')) =>
      send(target, type, {
        dataTransfer: {
          types: ['Files'],
          items: [{ kind: 'file', getAsFile: () => file, webkitGetAsEntry: () => null }],
        },
      }),
    type: (field: HTMLInputElement, text: string) => {
      // As React hears of it.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
      return send(field, 'input', {});
    },
    paste: (target: Element, text: string) =>
      send(target, 'paste', { clipboardData: { getData: () => text, files: [] } }),
  };
}

it('has one main button: to choose files, then to add them', async () => {
  const t = await open();
  expect(t.button('Choose files…')).toBeDefined();
  expect(t.button('Add to project')).toBeUndefined();

  await t.choose('Don Quixote.pdf');
  expect(t.titles()).toEqual(['Don Quixote']);
  expect(t.dialog().querySelector('.add-about')!.textContent).toBe('PDF8 pages');
  expect(t.button('Choose files…')).toBeUndefined();
  expect(t.button('Add to project')).toBeDefined();
});

it('lists several, and shows the last one that is left by itself again', async () => {
  const t = await open();
  await t.choose('a.md', 'b.md');
  expect(t.isList()).toBe(true);
  await t.press('Remove a');
  expect(t.isList()).toBe(false);
  expect(t.titles()).toEqual(['b']);
});

it('stays a list while files leave it for the project', async () => {
  const t = await open();
  await t.choose('a.md', 'b.md');
  await t.press('Add to project');
  await settle(() => goingIn[0]!());
  expect(t.titles()).toEqual(['a']);
  expect(t.isList()).toBe(true);
});

it('has the keyboard on what comes next, also when a row that had it is removed', async () => {
  const t = await open();
  await settle(() => t.button('Choose files…')!.focus());
  await t.choose('a.md', 'b.md');
  expect(document.activeElement).toBe(t.button('Add to project'));
  await settle(() => t.button('Remove a')!.focus());
  await t.press('Remove a');
  expect(document.activeElement).toBe(t.button('Add to project'));
});

it('takes a file dropped on photos, which let nothing of a drag through', async () => {
  const t = await open();
  await t.choose('1.jpg', '2.jpg');
  const photos = t.dialog().querySelector('[role="grid"]')!;
  for (const type of ['dragenter', 'dragover', 'drop']) {
    photos.addEventListener(type, (e) => e.stopPropagation());
  }
  await t.drag(photos, 'dragenter');
  const cover = t.dialog().querySelector('.fairuz-drop')!;
  expect(cover.textContent).toBe('Drop to add to this project');
  await t.drag(cover, 'drop');
  expect(t.titles()).toHaveLength(2);
  expect(t.titles()).toContain('dropped');
  expect(t.dialog().querySelector('.fairuz-drop')).toBeNull();
});

it('has one place for files and links, where a link is written when asked for', async () => {
  const t = await open();
  const field = () => t.dialog().querySelector<HTMLInputElement>('[inputmode="url"]');
  expect(field()).toBeNull();
  await t.press('Add a web page…');
  expect(document.activeElement).toBe(field());
  await t.type(field()!, 'not a link');
  await t.press('Add to project');
  expect(t.dialog().querySelector('[role="alert"]')!.textContent).toBe(
    'This isn’t a link to a web page.',
  );
  // It is not left behind when the others are added.
  await t.choose('a.md');
  await t.press('Add to project');
  expect(goingIn).toHaveLength(0);

  await t.type(field()!, 'example.org/one');
  await t.press('Add to project');
  expect(goingIn).toHaveLength(1);
  expect(field()).toBeNull();
  expect(t.dialog().querySelectorAll('.add-row')).toHaveLength(2);
});

it('takes a link pasted anywhere but in the title of a file', async () => {
  const t = await open();
  await t.choose('a.md');
  await t.paste(t.dialog().querySelector('[aria-label="Title"]')!, 'https://example.org/one');
  expect(t.isList()).toBe(false);
  await t.paste(t.button('Add to project')!, 'https://example.org/two');
  expect(t.dialog().querySelectorAll('.add-row')).toHaveLength(2);
});
