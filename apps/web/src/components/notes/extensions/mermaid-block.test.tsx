// @vitest-environment jsdom
import { Editor, EditorContent } from '@tiptap/react';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { layNothingOut, setUpWindow, settle, show } from '../../../plugins/testing/window.tsx';
import { NOTE_CONTENT_EXTENSIONS } from '../note-extensions.ts';

vi.mock('mermaid', () => ({
  default: { initialize: () => {}, render: async () => ({ svg: '<svg></svg>' }) },
}));

setUpWindow();
beforeEach(layNothingOut);

it('saves the source of a diagram when its field is left, also before it is shown', async () => {
  const diagram = { type: 'mermaidBlock', attrs: { source: '' } };
  const content = { type: 'doc', content: [diagram] };
  const editor = new Editor({ extensions: NOTE_CONTENT_EXTENSIONS, content });
  await show([], <EditorContent editor={editor} />);
  await settle();
  const field = () => document.querySelector('textarea')!;
  const source = () => editor.state.doc.firstChild!.attrs.source as string;

  // Left with nothing in it, it stays to be written.
  await settle(() => field().focus());
  await settle(() => field().blur());
  expect([source(), document.querySelectorAll('textarea').length]).toEqual(['', 1]);

  await settle(() => {
    field().focus();
    Reflect.set(HTMLTextAreaElement.prototype, 'value', 'flowchart LR', field());
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle(() => field().blur());
  expect([source(), field().value]).toEqual(['flowchart LR', 'flowchart LR']);
  editor.destroy();
});
