// @vitest-environment jsdom
import { createRef } from 'react';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { describeToolCall } from '../../lib/tool-labels.ts';
import { layNothingOut, setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { saveAllEditors } from '../../state/autosave.ts';
import { MessageText } from '../chat/message-text.tsx';
import { NoteEditor, type NoteEditorHandle } from './note-editor.tsx';

/**
 * Notes and chats can name a sketch or a whiteboard in ways that nothing knows. All of them open,
 * and none loses its text.
 */

setUpWindow();
beforeEach(layNothingOut);

const saves: unknown[] = [];
const note = (content: string | null, markdown: string, ref?: React.Ref<NoteEditorHandle>) => (
  <NoteEditor
    ref={ref}
    projectId="p"
    notePageId="np_1"
    initialContent={content}
    initialMarkdown={markdown}
    resources={[]}
    onSave={async (snapshot) => void saves.push(snapshot)}
    onJumpToPage={() => undefined}
    onUploadImage={() => new Promise(() => {})}
    resolveDrawingUrl={() => null}
    resolveCropUrl={() => null}
  />
);

it('shows the text of a note with an old sketch, and never saves over it', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const content = JSON.stringify({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Mine' }] },
      { type: 'noteSketch', attrs: { whiteboardId: 'wb_1', drawingId: null, caption: 'A cell' } },
    ],
  });
  const editor = createRef<NoteEditorHandle>();
  const t = await show([], note(content, 'Mine\n\n[A cell](fairuz-whiteboard:wb_1)', editor));
  expect(t.host.textContent).toContain('it can’t be edited');
  expect(t.host.textContent).toContain('Mine');
  expect(t.host.textContent).toContain('A cell');
  expect(t.host.querySelector('[contenteditable="true"]')).toBeNull();
  expect(editor.current).toBeNull();
  await settle(saveAllEditors);
  await t.render(null);
  await settle();
  expect(saves).toEqual([]);
  logged.mockRestore();
});

it('opens a note that only names an old board', async () => {
  const mention = { kind: 'whiteboard', id: 'wb_1', label: 'Groups' };
  const content = JSON.stringify({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'resourceMention', attrs: mention }] }],
  });
  const t = await show([], note(content, ''));
  expect(t.host.querySelector('[contenteditable="true"]')!.textContent).toBe('Groups');
  // One that the tutor wrote has no document yet.
  await t.render(null);
  await t.render(
    note(null, 'See [Groups](fairuz-ref:whiteboard/wb_1), [a cell](fairuz-whiteboard:wb_2)'),
  );
  expect(t.host.querySelector('[contenteditable="true"]')!.textContent).toBe('See Groups, a cell');
});

it('shows old links and tools in a chat as words', async () => {
  const text = 'I drew on [Groups](fairuz-ref:whiteboard/wb_1).';
  const t = await show([], <MessageText content={text} />);
  expect(t.host.textContent!.trim()).toBe('I drew on Groups.');
  expect(t.host.querySelector('a[href], button')).toBeNull();
  for (const name of ['read_whiteboard', 'add_to_whiteboard']) {
    expect(describeToolCall(name, {})).toBe('Used a tool');
  }
});
