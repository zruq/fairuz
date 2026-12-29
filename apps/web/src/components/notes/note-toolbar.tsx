import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Editor } from '@tiptap/react';
import { useEditorState } from '@tiptap/react';
import type { ReactNode } from 'react';
import { useItemKinds } from '../../plugins/use-plugins.ts';
import {
  BoldIcon,
  ChevronDownIcon,
  CitePageIcon,
  CodeIcon,
  ColumnAddIcon,
  ColumnRemoveIcon,
  HighlightIcon,
  ImageIcon,
  InlineMathIcon,
  ItalicIcon,
  LinkIcon,
  PlusIcon,
  RedoIcon,
  RowAddIcon,
  RowRemoveIcon,
  SigmaIcon,
  StrikeIcon,
  TableHeaderIcon,
  TrashIcon,
  UndoIcon,
} from '../ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuSeparator, MenuTrigger } from '../ui/menu.tsx';
import {
  BLOCK_GROUPS,
  type BlockActionContext,
  blockCommands,
  currentBlockId,
  insertBlockMath,
  insertInlineMath,
} from './note-blocks.ts';
import { Button } from '../ui/button.tsx';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl+';

export function ToolButton({
  active = false,
  disabled = false,
  label,
  shortcut,
  onClick,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  label: string;
  shortcut?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <Button
      variant="ghost"
      icon={children}
      disabled={disabled}
      title={
        shortcut
          ? t({
              message: `${ph({ label })} (${ph({ shortcut })})`,
              comment: 'Toolbar tooltip: the button name, then its keyboard shortcut',
            })
          : label
      }
      aria-label={label}
      aria-pressed={active}
      // Keep focus and selection in the editor.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    />
  );
}

export function ToolDivider() {
  return <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-stone-200" />;
}

const TEXT_BLOCK_IDS = [
  'text',
  'h1',
  'h2',
  'h3',
  'bullet',
  'numbered',
  'checklist',
  'quote',
  'code',
];

/** The formatting bar above the page. Table tools appear while the caret is in a table. */
export function NoteToolbar({
  editor,
  ctx,
  citationOpen,
  uploading,
  onEditLink,
}: {
  editor: Editor | null;
  ctx: BlockActionContext;
  citationOpen: boolean;
  uploading: boolean;
  onEditLink: () => void;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            block: currentBlockId(e),
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            strike: e.isActive('strike'),
            code: e.isActive('code'),
            highlight: e.isActive('highlight'),
            link: e.isActive('link'),
            table: e.isActive('table'),
            canUndo: e.can().undo(),
            canRedo: e.can().redo(),
            inCode: e.isActive('codeBlock'),
          }
        : null,
  });

  const { t, i18n } = useLingui();
  // Built per render so labels follow the UI language.
  const kinds = useItemKinds();
  const commands = blockCommands(kinds, i18n);
  const textBlocks = commands.filter((c) => TEXT_BLOCK_IDS.includes(c.id));
  const ready = Boolean(editor && state);
  const current = textBlocks.find((c) => c.id === state?.block) ?? textBlocks[0]!;
  const CurrentIcon = current.icon;
  const marksOff = !ready || Boolean(state?.inCode);
  // Closing a menu returns focus to the page, not the menu button.
  const returnFocus = () => (editor && !editor.isDestroyed ? editor.view.dom : true);

  return (
    <div
      role="toolbar"
      aria-label={t`Formatting`}
      className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-stone-200 bg-stone-50 px-2 py-1 [scrollbar-width:none]"
    >
      <ToolButton
        label={t`Undo`}
        shortcut={`${MOD}Z`}
        disabled={!state?.canUndo}
        onClick={() => editor?.chain().focus().undo().run()}
      >
        <UndoIcon size={16} />
      </ToolButton>
      <ToolButton
        label={t`Redo`}
        shortcut={isMac ? '⇧⌘Z' : 'Ctrl+Y'}
        disabled={!state?.canRedo}
        onClick={() => editor?.chain().focus().redo().run()}
      >
        <RedoIcon size={16} />
      </ToolButton>

      <ToolDivider />

      <MenuRoot>
        <MenuTrigger
          disabled={!ready}
          aria-label={t({
            message: `Block type: ${ph({ blockType: current.label })}`,
            comment: 'Toolbar menu button; blockType is the current block, e.g. Heading 1',
          })}
          title={t`Change block type`}
          render={
            <Button
              variant="ghost"
              icon={<CurrentIcon size={16} />}
              more={<ChevronDownIcon size={11} />}
              className="w-36 px-1.5 [&>span]:flex-1 [&>span]:text-start"
            />
          }
        >
          {current.label}
        </MenuTrigger>
        <MenuPopup align="start" className="min-w-52" finalFocus={returnFocus}>
          {textBlocks.map((c) => {
            const Icon = c.icon;
            const selected = c.id === current.id;
            return (
              <MenuItem
                key={c.id}
                onClick={() => editor && c.run(editor, ctx)}
                data-checked={selected || undefined}
              >
                <Icon size={15} />
                <span className="flex-1">{c.label}</span>
                {c.shortcut ? <span className="text-2xs opacity-75">{c.shortcut}</span> : null}
              </MenuItem>
            );
          })}
        </MenuPopup>
      </MenuRoot>

      <ToolDivider />

      <ToolButton
        label={t({ message: 'Bold', context: 'note toolbar' })}
        shortcut={`${MOD}B`}
        active={Boolean(state?.bold)}
        disabled={marksOff}
        onClick={() => editor?.chain().focus().toggleBold().run()}
      >
        <BoldIcon size={16} />
      </ToolButton>
      <ToolButton
        label={t({ message: 'Italic', context: 'note toolbar' })}
        shortcut={`${MOD}I`}
        active={Boolean(state?.italic)}
        disabled={marksOff}
        onClick={() => editor?.chain().focus().toggleItalic().run()}
      >
        <ItalicIcon size={16} />
      </ToolButton>
      <ToolButton
        label={t`Strikethrough`}
        shortcut={isMac ? '⇧⌘S' : 'Ctrl+Shift+S'}
        active={Boolean(state?.strike)}
        disabled={marksOff}
        onClick={() => editor?.chain().focus().toggleStrike().run()}
      >
        <StrikeIcon size={16} />
      </ToolButton>
      <ToolButton
        label={t({ message: 'Highlight', context: 'note toolbar' })}
        shortcut={isMac ? '⇧⌘H' : 'Ctrl+Shift+H'}
        active={Boolean(state?.highlight)}
        disabled={marksOff}
        onClick={() => editor?.chain().focus().toggleHighlight().run()}
      >
        <HighlightIcon size={16} />
      </ToolButton>
      <ToolButton
        label={t`Inline code`}
        shortcut={`${MOD}E`}
        active={Boolean(state?.code)}
        disabled={marksOff}
        onClick={() => editor?.chain().focus().toggleCode().run()}
      >
        <CodeIcon size={16} />
      </ToolButton>
      <ToolButton
        label={t({ message: 'Link', context: 'note toolbar' })}
        active={Boolean(state?.link)}
        disabled={marksOff}
        onClick={onEditLink}
      >
        <LinkIcon size={16} />
      </ToolButton>

      <ToolDivider />

      <ToolButton
        label={t`Inline equation`}
        shortcut="$x$"
        disabled={marksOff}
        onClick={() => editor && insertInlineMath(editor)}
      >
        <InlineMathIcon size={16} />
      </ToolButton>
      <ToolButton
        label={t({ message: 'Equation', context: 'note toolbar' })}
        shortcut={t({
          message: '$$ Space',
          comment:
            'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
        })}
        disabled={!ready}
        onClick={() => editor && insertBlockMath(editor)}
      >
        <SigmaIcon size={16} />
      </ToolButton>
      <ToolButton
        label={t`Cite a page`}
        active={citationOpen}
        disabled={!ready}
        onClick={ctx.openCitation}
      >
        <CitePageIcon size={16} />
      </ToolButton>
      <ToolButton
        label={t({ message: 'Image', context: 'note toolbar' })}
        disabled={!ready || uploading}
        onClick={ctx.pickImage}
      >
        <ImageIcon size={16} />
      </ToolButton>

      <MenuRoot>
        <MenuTrigger
          disabled={!ready}
          title={t`Insert block (/)`}
          render={<Button variant="ghost" icon={<PlusIcon size={16} />} className="ms-0.5" />}
        >
          <Trans context="note toolbar">Insert</Trans>
        </MenuTrigger>
        <MenuPopup
          align="start"
          className="max-h-[70vh] min-w-56 overflow-y-auto"
          finalFocus={returnFocus}
        >
          {BLOCK_GROUPS.map((group, gi) => (
            <div key={group}>
              {gi > 0 ? <MenuSeparator /> : null}
              {commands
                .filter((c) => c.group === group && c.id !== 'text')
                .map((c) => {
                  const Icon = c.icon;
                  return (
                    <MenuItem key={c.id} onClick={() => editor && c.run(editor, ctx)}>
                      <Icon size={15} />
                      <span className="flex-1">{c.label}</span>
                    </MenuItem>
                  );
                })}
            </div>
          ))}
        </MenuPopup>
      </MenuRoot>

      {state?.table ? (
        <>
          <ToolDivider />
          <span className="px-1 text-2xs text-stone-500">
            <Trans context="note toolbar">Table</Trans>
          </span>
          <ToolButton
            label={t`Add row below`}
            onClick={() => editor?.chain().focus().addRowAfter().run()}
          >
            <RowAddIcon size={16} />
          </ToolButton>
          <ToolButton
            label={t`Add column after`}
            onClick={() => editor?.chain().focus().addColumnAfter().run()}
          >
            <ColumnAddIcon size={16} />
          </ToolButton>
          <ToolButton
            label={t`Delete row`}
            onClick={() => editor?.chain().focus().deleteRow().run()}
          >
            <RowRemoveIcon size={16} />
          </ToolButton>
          <ToolButton
            label={t`Delete column`}
            onClick={() => editor?.chain().focus().deleteColumn().run()}
          >
            <ColumnRemoveIcon size={16} />
          </ToolButton>
          <ToolButton
            label={t`Toggle header row`}
            onClick={() => editor?.chain().focus().toggleHeaderRow().run()}
          >
            <TableHeaderIcon size={16} />
          </ToolButton>
          <ToolButton
            label={t`Delete table`}
            onClick={() => editor?.chain().focus().deleteTable().run()}
          >
            <TrashIcon size={16} />
          </ToolButton>
        </>
      ) : null}
    </div>
  );
}
