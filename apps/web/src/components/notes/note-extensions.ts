import { getSchema, type JSONContent } from '@tiptap/react';
import { Highlight } from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table/kit';
import { StarterKit } from '@tiptap/starter-kit';
import { Callout } from './extensions/callout.tsx';
import { DirAuto } from './extensions/dir-auto.ts';
import { BlockMath, InlineMath } from './extensions/math-nodes.tsx';
import { MermaidBlock } from './extensions/mermaid-block.tsx';
import { NoteImage } from './extensions/note-image.tsx';
import { PdfCitation } from './extensions/pdf-citation.tsx';
import { PluginItemNode } from './extensions/plugin-item.tsx';
import { ResourceMention } from './extensions/resource-mention.tsx';

/** All a note can hold. */
export const NOTE_CONTENT_EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    dropcursor: { color: 'var(--color-nuqta)', width: 2 },
    link: {
      openOnClick: false,
      autolink: true,
      HTMLAttributes: {
        rel: 'noopener noreferrer',
        target: '_blank',
      },
    },
  }),
  Highlight,
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: false } }),
  DirAuto,
  Callout,
  InlineMath,
  BlockMath,
  MermaidBlock,
  PdfCitation,
  ResourceMention,
  NoteImage,
  PluginItemNode,
];

let schema: ReturnType<typeof getSchema> | undefined;
export const noteSchema = () => (schema ??= getSchema(NOTE_CONTENT_EXTENSIONS));

/**
 * Whether the editor can hold this note. Tiptap opens one with a block or mark it does not know as an
 * empty note, and the next change would save that over it.
 */
export function canEdit(doc: JSONContent): boolean {
  try {
    noteSchema().nodeFromJSON(doc);
    return true;
  } catch (err) {
    console.error('[fairuz] a note could not be read:', err);
    return false;
  }
}
