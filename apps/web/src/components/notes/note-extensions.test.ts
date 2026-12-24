import { describe, expect, it, vi } from 'vite-plus/test';
import { appendNodesToSavedNote } from './append-to-saved-note.ts';
import { storedNoteDoc } from './note-document.ts';
import { canEdit } from './note-extensions.ts';

const paragraph = { type: 'paragraph', content: [{ type: 'text', text: 'Mine.' }] };
const doc = (...content: object[]) => JSON.stringify({ type: 'doc', content });
const isEditable = (content: string | null, markdown = '') => {
  const stored = storedNoteDoc(content, markdown);
  return stored !== null && canEdit(stored);
};

describe('notes that can’t be read', () => {
  it('opens for editing what the editor knows', () => {
    expect(isEditable(doc(paragraph, { type: 'pluginItem', attrs: {} }))).toBe(true);
    expect(isEditable(null, '# Cells\n\n- [ ] Read\n\n| a | b |\n| - | - |\n| 1 | 2 |')).toBe(true);
    expect(isEditable(null, '')).toBe(true);
  });

  it('does not open a note with a block or mark it does not know, or that is no document', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(isEditable(doc(paragraph, { type: 'hologram' }))).toBe(false);
    const marked = { type: 'text', text: 'x', marks: [{ type: 'glow' }] };
    expect(isEditable(doc({ type: 'paragraph', content: [marked] }))).toBe(false);
    expect(isEditable('{"type":"doc"', 'Mine.')).toBe(false);
    expect(isEditable('[]', 'Mine.')).toBe(false);
    logged.mockRestore();
  });

  it('adds nothing to one that can’t be edited', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const add = (content: string) =>
      appendNodesToSavedNote({ content, markdown: 'Mine.' }, [paragraph]);
    expect(() => add('{"type":"doc"')).toThrow('nothing was added');
    expect(() => add(doc(paragraph, { type: 'hologram' }))).toThrow('nothing was added');
    expect(add(doc(paragraph)).content).toBe(doc(paragraph, paragraph));
    logged.mockRestore();
  });
});
