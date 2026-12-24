import type { I18n, MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { NodeSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import type { ComponentType } from 'react';
import { i18n as appI18n } from '../../i18n/i18n.ts';
import type { NamedKind } from '../../plugins/plugins.ts';
import {
  BulletListIcon,
  CalloutIcon,
  ChecklistIcon,
  CitePageIcon,
  CodeBlockIcon,
  DiagramIcon,
  DividerIcon,
  HeadingIcon,
  ImageIcon,
  InlineMathIcon,
  OrderedListIcon,
  QuoteIcon,
  SigmaIcon,
  TableIcon,
  TextIcon,
} from '../ui/icons.tsx';

import { newItemId } from './extensions/plugin-item-logic.ts';

export interface BlockActionContext {
  /** Opens the page-citation popover at the caret. */
  openCitation: () => void;
  /** Opens the file picker for an image. */
  pickImage: () => void;
}

export type BlockGroup = 'Text' | 'Lists' | 'Math and diagrams' | 'Insert';

export interface BlockCommand {
  id: string;
  /** Translated text shown in menus (see `blockCommands()` for the note blocks). */
  label: string;
  hint: string;
  /** A `BlockGroup` id for note blocks; menus elsewhere may use their own groups. */
  group: string;
  /** Extra words the / menu matches on. */
  keywords: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  /** Left out of the / menu until something typed matches it. */
  isFoundByName?: boolean;
  /** Shown in tooltips and the / menu, e.g. "Ctrl+Alt+1" or "# Space". */
  shortcut?: string;
  run: (editor: Editor, ctx: BlockActionContext) => void;
}

/** Group ids, in menu order. They double as English section titles; show `BLOCK_GROUP_LABELS`. */
export const BLOCK_GROUPS: BlockGroup[] = ['Text', 'Lists', 'Math and diagrams', 'Insert'];

/** Section titles in the / menu and the toolbar's Insert menu. */
export const BLOCK_GROUP_LABELS = {
  Text: msg({ message: 'Text', context: 'block menu section' }),
  Lists: msg({ message: 'Lists', context: 'block menu section' }),
  'Math and diagrams': msg({ message: 'Math and diagrams', context: 'block menu section' }),
  Insert: msg({ message: 'Insert', context: 'block menu section' }),
} satisfies Record<BlockGroup, MessageDescriptor>;

const DEFAULT_MERMAID = 'flowchart LR\n  A --> B';

let justInserted: string | null = null;

/** Whether this item was inserted from a menu just now, so that its block opens. True only once. */
export function opensAtOnce(itemId: string): boolean {
  if (justInserted !== itemId) return false;
  justInserted = null;
  return true;
}

export function insertCallout(editor: Editor) {
  editor
    .chain()
    .focus()
    .insertContent({ type: 'callout', attrs: { tone: 'note' }, content: [{ type: 'paragraph' }] })
    .run();
}

export function insertBlockMath(editor: Editor) {
  editor
    .chain()
    .focus()
    .insertContent({ type: 'blockMath', attrs: { latex: '' } })
    .run();
}

export function insertInlineMath(editor: Editor) {
  const { from, to, empty } = editor.state.selection;
  // A selection becomes the equation's source, so "x^2" can be typed first and converted.
  const latex = empty ? '' : editor.state.doc.textBetween(from, to, ' ').trim();
  editor
    .chain()
    .focus()
    .insertContentAt({ from, to }, { type: 'inlineMath', attrs: { latex } })
    .run();
}

export function insertDiagram(editor: Editor) {
  editor
    .chain()
    .focus()
    .insertContent({ type: 'mermaidBlock', attrs: { source: DEFAULT_MERMAID } })
    .run();
}

export function insertItem(editor: Editor, { pluginId, kind, is }: NamedKind) {
  const itemId = newItemId();
  const title = is.inNote?.defaultTitle ?? null;
  justInserted = itemId;
  // One that was put in just before is still selected, and this must not take its place.
  const { selection } = editor.state;
  const at = selection instanceof NodeSelection ? selection.to : selection;
  // Without the focus, which is the item's: it opens.
  editor.commands.insertContentAt(at, {
    type: 'pluginItem',
    attrs: { pluginId, kind, itemId, title },
  });
}

export function insertTable(editor: Editor) {
  editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
}

/** A note block with its label and hint as descriptors, translated by `blockCommands()`. */
type BlockCommandDef = Omit<BlockCommand, 'label' | 'hint' | 'group' | 'shortcut'> & {
  label: MessageDescriptor;
  hint: MessageDescriptor;
  group: BlockGroup;
  /** Plain strings are typed literally (Markdown or LaTeX) and are never translated. */
  shortcut?: string | MessageDescriptor;
};

const BLOCK_COMMAND_DEFS: readonly BlockCommandDef[] = [
  {
    id: 'text',
    label: msg({ message: 'Text', context: 'note block' }),
    hint: msg`Plain paragraph`,
    group: 'Text',
    keywords: 'paragraph body plain normal',
    icon: TextIcon,
    run: (editor) => editor.chain().focus().setParagraph().run(),
  },
  {
    id: 'h1',
    label: msg({ message: 'Heading 1', context: 'note block' }),
    hint: msg`Section title`,
    group: 'Text',
    keywords: 'title h1 big',
    icon: (p) => HeadingIcon({ ...p, level: 1 }),
    shortcut: msg({
      message: '# Space',
      comment:
        'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
    }),
    run: (editor) => editor.chain().focus().setHeading({ level: 1 }).run(),
  },
  {
    id: 'h2',
    label: msg({ message: 'Heading 2', context: 'note block' }),
    hint: msg`Subsection`,
    group: 'Text',
    keywords: 'subtitle h2',
    icon: (p) => HeadingIcon({ ...p, level: 2 }),
    shortcut: msg({
      message: '## Space',
      comment:
        'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
    }),
    run: (editor) => editor.chain().focus().setHeading({ level: 2 }).run(),
  },
  {
    id: 'h3',
    label: msg({ message: 'Heading 3', context: 'note block' }),
    hint: msg`Smaller heading`,
    group: 'Text',
    keywords: 'h3',
    icon: (p) => HeadingIcon({ ...p, level: 3 }),
    shortcut: msg({
      message: '### Space',
      comment:
        'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
    }),
    run: (editor) => editor.chain().focus().setHeading({ level: 3 }).run(),
  },
  {
    id: 'quote',
    label: msg({ message: 'Quote', context: 'note block' }),
    hint: msg`Block quote`,
    group: 'Text',
    keywords: 'blockquote excerpt passage',
    icon: QuoteIcon,
    shortcut: msg({
      message: '> Space',
      comment:
        'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
    }),
    run: (editor) => editor.chain().focus().toggleBlockquote().run(),
  },
  {
    id: 'callout',
    label: msg({ message: 'Callout', context: 'note block' }),
    hint: msg`Note, tip or warning box`,
    group: 'Text',
    keywords: 'box note tip warning info aside',
    icon: CalloutIcon,
    run: (editor) => insertCallout(editor),
  },
  {
    id: 'bullet',
    label: msg({ message: 'Bulleted list', context: 'note block' }),
    hint: msg`Simple list`,
    group: 'Lists',
    keywords: 'ul unordered bullets',
    icon: BulletListIcon,
    shortcut: msg({
      message: '- Space',
      comment:
        'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
    }),
    run: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    id: 'numbered',
    label: msg({ message: 'Numbered list', context: 'note block' }),
    hint: msg`Steps in order`,
    group: 'Lists',
    keywords: 'ol ordered steps',
    icon: OrderedListIcon,
    shortcut: msg({
      message: '1. Space',
      comment:
        'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
    }),
    run: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    id: 'checklist',
    label: msg({ message: 'Checklist', context: 'note block' }),
    hint: msg`Task list`,
    group: 'Lists',
    keywords: 'todo task checkbox',
    icon: ChecklistIcon,
    shortcut: msg({
      message: '[ ] Space',
      comment:
        'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
    }),
    run: (editor) => editor.chain().focus().toggleTaskList().run(),
  },
  {
    id: 'equation',
    label: msg({ message: 'Equation', context: 'note block' }),
    hint: msg`Display LaTeX on its own line`,
    group: 'Math and diagrams',
    keywords: 'math latex formula block katex display',
    icon: SigmaIcon,
    shortcut: msg({
      message: '$$ Space',
      comment:
        'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
    }),
    run: (editor) => insertBlockMath(editor),
  },
  {
    id: 'inline-equation',
    label: msg({ message: 'Inline equation', context: 'note block' }),
    hint: msg`LaTeX inside a sentence`,
    group: 'Math and diagrams',
    keywords: 'math latex formula inline',
    icon: InlineMathIcon,
    shortcut: '$x$',
    run: (editor) => insertInlineMath(editor),
  },
  {
    id: 'diagram',
    label: msg({ message: 'Diagram', context: 'note block' }),
    hint: msg`Mermaid flowchart or sequence`,
    group: 'Math and diagrams',
    keywords: 'mermaid flowchart chart graph sequence',
    icon: DiagramIcon,
    shortcut: '```mermaid',
    run: (editor) => insertDiagram(editor),
  },
  {
    id: 'citation',
    label: msg({ message: 'Page citation', context: 'note block' }),
    hint: msg`Link to a page of a file`,
    group: 'Insert',
    keywords: 'cite pdf page source reference',
    icon: CitePageIcon,
    run: (_editor, ctx) => ctx.openCitation(),
  },
  {
    id: 'image',
    label: msg({ message: 'Image', context: 'note block' }),
    hint: msg`Upload or paste an image`,
    group: 'Insert',
    keywords: 'picture photo screenshot figure upload',
    icon: ImageIcon,
    run: (_editor, ctx) => ctx.pickImage(),
  },
  {
    id: 'table',
    label: msg({ message: 'Table', context: 'note block' }),
    hint: msg`3 × 3 with a header row`,
    group: 'Insert',
    keywords: 'grid rows columns',
    icon: TableIcon,
    run: (editor) => insertTable(editor),
  },
  {
    id: 'code',
    label: msg({ message: 'Code', context: 'note block' }),
    hint: msg`Monospace block`,
    group: 'Insert',
    keywords: 'code snippet pre monospace program',
    icon: CodeBlockIcon,
    shortcut: msg({
      message: '``` Space',
      comment:
        'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
    }),
    run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: 'divider',
    label: msg({ message: 'Divider', context: 'note block' }),
    hint: msg`Separate sections`,
    group: 'Insert',
    keywords: 'hr rule line separator',
    icon: DividerIcon,
    shortcut: '---',
    run: (editor) => editor.chain().focus().setHorizontalRule().run(),
  },
];

/**
 * The note blocks with labels and hints in the active UI language, with the items of plugins that
 * can be put in a note. Call it at render or use time (never at module scope) so a language switch
 * is picked up.
 */
export function blockCommands(kinds: readonly NamedKind[], i18n: I18n = appI18n): BlockCommand[] {
  const fromPlugins = kinds.flatMap<BlockCommandDef>((item) => {
    const { icon, inNote } = item.is;
    if (!inNote) return [];
    return {
      id: `${item.pluginId}/${item.kind}`,
      label: inNote.label,
      hint: inNote.hint,
      group: 'Math and diagrams',
      keywords: inNote.keywords,
      icon,
      run: (editor) => insertItem(editor, item),
    };
  });
  const afterDiagrams = BLOCK_COMMAND_DEFS.findIndex(({ group }) => group === 'Insert');
  return BLOCK_COMMAND_DEFS.toSpliced(afterDiagrams, 0, ...fromPlugins).map(
    ({ shortcut, ...def }) => ({
      ...def,
      label: i18n._(def.label),
      hint: i18n._(def.hint),
      ...(shortcut === undefined
        ? {}
        : { shortcut: typeof shortcut === 'string' ? shortcut : i18n._(shortcut) }),
    }),
  );
}

/**
 * Blocks matching the / query, best first: a label starting with it, then a word of the label,
 * then a keyword. Labels match in the UI language; keywords and ids stay English.
 */
export function filterBlockCommands(
  query: string,
  kinds: readonly NamedKind[],
  i18n: I18n = appI18n,
): BlockCommand[] {
  const commands = blockCommands(kinds, i18n);
  const q = query.trim().toLocaleLowerCase(i18n.locale);
  if (!q) return commands;
  const rank = (c: BlockCommand): number => {
    const label = c.label.toLocaleLowerCase(i18n.locale);
    if (label.startsWith(q)) return 0;
    if (label.split(/\s+/).some((w) => w.startsWith(q))) return 1;
    if (
      `${c.keywords} ${c.id}`
        .toLowerCase()
        .split(/\s+/)
        .some((w) => w.startsWith(q))
    )
      return 2;
    if (label.includes(q)) return 3;
    return -1;
  };
  return commands
    .map((c) => ({ c, r: rank(c) }))
    .filter((x) => x.r >= 0)
    .sort((x, y) => x.r - y.r)
    .map((x) => x.c);
}

/** Names the block the caret is in, for the toolbar's block menu. */
export function currentBlockId(editor: Editor): string {
  if (editor.isActive('heading', { level: 1 })) return 'h1';
  if (editor.isActive('heading', { level: 2 })) return 'h2';
  if (editor.isActive('heading', { level: 3 })) return 'h3';
  if (editor.isActive('codeBlock')) return 'code';
  if (editor.isActive('taskList')) return 'checklist';
  if (editor.isActive('orderedList')) return 'numbered';
  if (editor.isActive('bulletList')) return 'bullet';
  if (editor.isActive('blockquote')) return 'quote';
  if (editor.isActive('callout')) return 'callout';
  return 'text';
}
