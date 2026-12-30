import { i18n, type MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { Highlight } from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table/kit';
import { Placeholder } from '@tiptap/extensions/placeholder';
import { splitBlock } from '@tiptap/pm/commands';
import { type Node as ProseMirrorNode, type ResolvedPos, Slice } from '@tiptap/pm/model';
import { NodeSelection, Selection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { type Editor, EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Attachment } from '../notes/extensions/attachment.tsx';
import { Callout } from '../notes/extensions/callout.tsx';
import { DirAuto } from '../notes/extensions/dir-auto.ts';
import { BlockMath, InlineMath, selectedFormula } from '../notes/extensions/math-nodes.tsx';
import { MermaidBlock } from '../notes/extensions/mermaid-block.tsx';
import { PdfCitation } from '../notes/extensions/pdf-citation.tsx';
import { ResourceMention } from '../notes/extensions/resource-mention.tsx';
import { insertInlineMath } from '../notes/note-blocks.ts';
import { markdownToProseMirrorDoc } from '../notes/note-markdown.ts';
import { SlashMenu } from '../notes/note-slash-menu.tsx';
import { NoteBubbleMenu } from '../notes/note-bubble-menu.tsx';
import { MOD, ToolButton, ToolDivider } from '../notes/note-toolbar.tsx';
import type { BlockCommand } from '../notes/note-blocks.ts';
import { MENTION_KIND_LABELS } from '../../lib/labels.ts';
import {
  BoldIcon,
  BulletListIcon,
  CodeIcon,
  FileIcon,
  InlineMathIcon,
  ItalicIcon,
  NoteIcon,
  OrderedListIcon,
  PlusIcon,
} from '../ui/icons.tsx';
import { Button } from '../ui/button.tsx';
import {
  DEFAULT_RICH_FIELD_MAX_HEIGHT_CLASS,
  DEFAULT_RICH_FIELD_MIN_ROWS,
  extractRichFieldImage,
  fieldVariantClass,
  getRichFieldKeyAction,
  isExternalMarkdownUpdate,
  looksLikeMarkdown,
  minRowsToMinHeight,
  resolveToolbarPlacement,
} from './rich-field-helpers.ts';
import type { MentionOption, RichFieldProps, RichFieldToolbarPlacement } from './rich-field.tsx';
import {
  cursorAfter,
  insertItems,
  isMessageItem,
  ItemsInSelection,
  removeAttachments,
  typeAfter,
} from './field-attachments.ts';
import { FieldImage } from './field-image.tsx';
import { picturesInAnswer, picturesOf } from './field-pictures.ts';
import {
  FIELD_MENTION_TRIGGER,
  limitMentionResults,
  useFieldSlashMenu,
} from './use-field-slash-menu.ts';

// Keep existing Mermaid and checklist Markdown lossless on load/save, while preventing accidental
// conversion while typing inside a compact answer or margin comment field.
const MermaidBlockPassive = MermaidBlock.extend({ addInputRules: () => [] });
const TaskItemPassive = TaskItem.extend({ addInputRules: () => [] }).configure({ nested: true });

const NO_COMMANDS: readonly BlockCommand[] = [];
type CoreMention = Exclude<MentionOption['kind'], 'plugin_item'>;
/** The sections of the "@" menu. Those of plugins come after the files. */
const MENTION_SECTIONS: Record<CoreMention, MessageDescriptor> = {
  pdf: msg({ message: 'Files', context: 'mention menu section' }),
  note: msg({ message: 'Notes', context: 'mention menu section' }),
  artifact: msg({ message: 'Saved work', context: 'mention menu section' }),
};
const MENTION_ICONS = { pdf: FileIcon, plugin_item: FileIcon, note: NoteIcon, artifact: NoteIcon };

const sectionOf = (mention: MentionOption) => mention.of?.key ?? mention.kind;

function mentionSections(mentions: readonly MentionOption[]) {
  const labels: Record<string, MessageDescriptor> = { ...MENTION_SECTIONS };
  for (const { of } of mentions) if (of) labels[of.key] = of.plural;
  const fromPlugins = Object.keys(labels).filter((key) => !(key in MENTION_SECTIONS));
  return { order: ['pdf', ...fromPlugins, 'note', 'artifact'], labels };
}

/** "@" menu entries, ordered by group so the arrow keys follow the menu's sections. */
function mentionsToCommands(
  mentions: readonly MentionOption[],
  sections: readonly string[],
): BlockCommand[] {
  return sections.flatMap((group) =>
    mentions
      .filter((m) => sectionOf(m) === group)
      .map((m): BlockCommand => ({
        id: `${m.kind}/${m.id}`,
        label: m.label,
        hint: m.hint ?? i18n._(MENTION_KIND_LABELS[m.kind]),
        group,
        keywords: (m.of && m.hint
          ? m.hint
          : i18n._(MENTION_KIND_LABELS[m.kind])
        ).toLocaleLowerCase(),
        icon: m.icon ?? MENTION_ICONS[m.kind],
        run: (editor) => {
          editor
            .chain()
            .focus()
            .insertContent([
              { type: 'resourceMention', attrs: { kind: m.kind, id: m.id, label: m.label } },
              { type: 'text', text: ' ' },
            ])
            .run();
        },
      })),
  );
}

/**
 * Pastes plain-text Markdown (from a chat, an editor, a notes app) as formatted content: lists,
 * math and code arrive as blocks rather than escaped characters. Rich (HTML) pastes and pastes
 * inside code keep ProseMirror's own handling.
 */
function pasteMarkdown(view: EditorView, data: DataTransfer | null): boolean {
  if (!data || data.types.includes('text/html')) return false;
  const text = data.getData('text/plain');
  if (!looksLikeMarkdown(text)) return false;
  const { $from } = view.state.selection;
  if ($from.parent.type.spec.code) return false;
  let doc: ProseMirrorNode;
  try {
    doc = view.state.schema.nodeFromJSON(markdownToProseMirrorDoc(text, { attachments: true }));
  } catch {
    return false;
  }
  if (doc.childCount === 0) return false;
  // Open the slice at paragraphs only, so text merges into the line being typed while a list
  // or an equation stays a block of its own.
  const first = doc.firstChild;
  const last = doc.lastChild;
  const slice = new Slice(
    doc.content,
    first?.type.name === 'paragraph' ? 1 : 0,
    last?.type.name === 'paragraph' ? 1 : 0,
  );
  view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
  return true;
}

/** Where the caret is, for Enter: in a code block or a list Enter keeps editing; else it may send. */
function enterContext($from: ResolvedPos): 'code' | 'list' | 'text' {
  if ($from.parent.type.name === 'codeBlock') return 'code';
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === 'listItem' || name === 'taskItem') return 'list';
  }
  return 'text';
}

function RichFieldToolbar({
  editor,
  disabled,
  placement,
  toolbarStart,
  toolbarEnd,
  formatting,
}: {
  editor: Editor | null;
  disabled: boolean;
  placement: RichFieldToolbarPlacement;
  toolbarStart?: ReactNode;
  toolbarEnd?: ReactNode;
  /** Bold, italic, equation and list buttons; off leaves only `toolbarStart`/`toolbarEnd`. */
  formatting: boolean;
}) {
  const { t } = useLingui();
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            code: e.isActive('code'),
            bulletList: e.isActive('bulletList'),
            orderedList: e.isActive('orderedList'),
            inCode: e.isActive('codeBlock'),
          }
        : null,
  });

  const ready = Boolean(editor && state) && !disabled;
  const marksOff = !ready || Boolean(state?.inCode);
  const compactBottom = placement === 'bottom';

  return (
    <div
      role="toolbar"
      aria-label={formatting ? t`Formatting` : t`Tools`}
      className={
        placement === 'top'
          ? 'mb-1 flex min-h-7 shrink-0 items-center justify-between gap-2 border-b border-stone-200/80 pb-1'
          : 'mt-1 flex min-h-7 shrink-0 items-center justify-between gap-2'
      }
    >
      <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {toolbarStart}
        {formatting ? (
          <>
            {toolbarStart ? <ToolDivider /> : null}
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
            {compactBottom ? null : (
              <ToolButton
                label={t`Inline code`}
                shortcut={`${MOD}E`}
                active={Boolean(state?.code)}
                disabled={marksOff}
                onClick={() => editor?.chain().focus().toggleCode().run()}
              >
                <CodeIcon size={16} />
              </ToolButton>
            )}

            {compactBottom ? null : <ToolDivider />}

            <ToolButton
              label={t`Inline equation`}
              shortcut="$x$"
              disabled={marksOff}
              onClick={() => editor && insertInlineMath(editor)}
            >
              <InlineMathIcon size={16} />
            </ToolButton>

            {compactBottom ? null : <ToolDivider />}

            <ToolButton
              label={t({ message: 'Bulleted list', context: 'note block' })}
              shortcut={t({
                message: '- Space',
                comment:
                  'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
              })}
              active={Boolean(state?.bulletList)}
              disabled={!ready}
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
            >
              <BulletListIcon size={16} />
            </ToolButton>
            <ToolButton
              label={t({ message: 'Numbered list', context: 'note block' })}
              shortcut={t({
                message: '1. Space',
                comment:
                  'Markdown shortcut: type the characters, then press Space. Translate only the key name.',
              })}
              active={Boolean(state?.orderedList)}
              disabled={!ready}
              onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            >
              <OrderedListIcon size={16} />
            </ToolButton>
          </>
        ) : null}
      </div>
      {toolbarEnd ? (
        <div className="ms-auto flex shrink-0 items-center gap-1.5">{toolbarEnd}</div>
      ) : null}
    </div>
  );
}

/**
 * Compact Tiptap editor backed by a controlled Markdown string.
 * Supports all node/mark types `markdownToProseMirrorDoc` can emit so content authored elsewhere
 * (e.g. headings, tables, callouts, checklists, Mermaid blocks, citations, note images) loads and
 * round-trips losslessly without throwing or dropping text.
 */
export default function RichFieldEditor({
  value,
  onChange,
  placeholder,
  disabled = false,
  autoFocus = false,
  focusToken,
  minRows = DEFAULT_RICH_FIELD_MIN_ROWS,
  maxHeightClass = DEFAULT_RICH_FIELD_MAX_HEIGHT_CLASS,
  toolbar = false,
  formatting = true,
  toolbarStart,
  toolbarEnd,
  variant = 'ui',
  slashMenu = true,
  ariaLabel,
  ariaDescribedBy,
  className,
  onSubmit,
  onCancel,
  onPasteImage,
  onSketch,
  onPickImage,
  submitOnEnter = false,
  slashCommands,
  slashGroups,
  menuButton,
  menuPlace,
  mentions,
  attachmentsRef,
  picturesRef,
  underPicture,
}: RichFieldProps) {
  const { t } = useLingui();
  const [linkEditing, setLinkEditing] = useState(false);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const onPasteImageRef = useRef(onPasteImage);
  onPasteImageRef.current = onPasteImage;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const linkEditingRef = useRef(linkEditing);
  linkEditingRef.current = linkEditing;
  const placeholderRef = useRef(placeholder);
  placeholderRef.current = placeholder;
  const underPictureRef = useRef(underPicture);
  underPictureRef.current = underPicture;
  const takesPicturesRef = useRef(Boolean(picturesRef));
  takesPicturesRef.current = Boolean(picturesRef);
  const syncSlashRef = useRef<(instance: Editor) => void>(() => {});
  const clearSlashRef = useRef<() => void>(() => {});
  const leaveTextRef = useRef<() => void>(() => {});
  const slashOpenRef = useRef(false);
  const syncMentionRef = useRef<(instance: Editor) => void>(() => {});
  const clearMentionRef = useRef<() => void>(() => {});
  const mentionOpenRef = useRef(false);
  const submitOnEnterRef = useRef(submitOnEnter);
  submitOnEnterRef.current = submitOnEnter;
  const lastEmittedRef = useRef<string>(value);
  const didAutoFocusRef = useRef(false);
  const usedRef = useRef(false);
  /** What the editor's text was at its last change; null when it has just been loaded. */
  const lastTextRef = useRef<string | null>(null);

  const initialDoc = useMemo(
    () => markdownToProseMirrorDoc(value, { attachments: true }),
    // Hydrate once on mount; subsequent external `value` changes sync in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const editor = useEditor({
    editable: !disabled,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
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
      TaskItemPassive,
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({
        showOnlyWhenEditable: false,
        placeholder: ({ editor: e, node }) =>
          e.isEmpty && node.type.name === 'paragraph' ? (placeholderRef.current ?? '') : '',
      }),
      DirAuto,
      Callout,
      InlineMath,
      BlockMath,
      MermaidBlockPassive,
      PdfCitation,
      ResourceMention,
      Attachment,
      ItemsInSelection,
      FieldImage,
      picturesInAnswer({
        isAnswer: () => takesPicturesRef.current,
        hint: () => underPictureRef.current,
      }),
    ],
    content: initialDoc,
    editorProps: {
      attributes: {
        class: `fairuz-field-editor ${fieldVariantClass(variant)} focus:outline-none`,
        ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
        ...(ariaDescribedBy ? { 'aria-describedby': ariaDescribedBy } : {}),
      },
      handleKeyDown(view, event) {
        // An accent or an input method composes in place, before any text comes: move first.
        if (event.key === 'Dead' || event.key === 'Process' || event.keyCode === 229) {
          const { selection, tr } = view.state;
          if (selection instanceof NodeSelection && isMessageItem(selection.node)) {
            view.dispatch(cursorAfter(tr, selection.to));
          }
        }
        const menuOpen = slashOpenRef.current || mentionOpenRef.current;
        const where = enterContext(view.state.selection.$from);
        const action = getRichFieldKeyAction(event, {
          disabled: disabledRef.current,
          linkEditing: linkEditingRef.current || menuOpen,
          hasSubmit: Boolean(onSubmitRef.current),
          hasCancel: Boolean(onCancelRef.current),
          // On a formula Enter opens it.
          enterSubmits:
            submitOnEnterRef.current &&
            !menuOpen &&
            where === 'text' &&
            !selectedFormula(view.state),
        });
        if (action === 'submit') {
          event.preventDefault();
          event.stopPropagation();
          clearSlashRef.current();
          clearMentionRef.current();
          onSubmitRef.current?.();
          return true;
        }
        // Where Enter sends, Shift+Enter starts a new paragraph rather than a hard line break.
        if (
          submitOnEnterRef.current &&
          where === 'text' &&
          event.key === 'Enter' &&
          event.shiftKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.isComposing &&
          event.keyCode !== 229
        ) {
          event.preventDefault();
          return splitBlock(view.state, view.dispatch);
        }
        if (action === 'cancel') {
          event.preventDefault();
          event.stopPropagation();
          onCancelRef.current?.();
          return true;
        }
        return false;
      },
      handleTextInput(view, _from, _to, text) {
        // Clicked to be previewed, an item in a message is not to be typed over.
        const { selection } = view.state;
        if (!(selection instanceof NodeSelection) || !isMessageItem(selection.node)) return false;
        view.dispatch(typeAfter(view.state.tr, selection.to, text));
        return true;
      },
      handlePaste(view, event) {
        const file = extractRichFieldImage(event.clipboardData, { preferText: true });
        if (file) {
          event.preventDefault();
          if (!disabledRef.current) onPasteImageRef.current?.(file);
          return true;
        }
        return pasteMarkdown(view, event.clipboardData);
      },
      handleDrop(view, event) {
        const file = extractRichFieldImage(event.dataTransfer, { preferText: false });
        if (!file) return false;
        event.preventDefault();
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (at && takesPicturesRef.current) {
          usedRef.current = true;
          const { tr } = view.state;
          view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at.pos))));
        }
        if (!disabledRef.current) onPasteImageRef.current?.(file);
        return true;
      },
    },
    onSelectionUpdate({ editor: updated }) {
      syncSlashRef.current(updated);
      syncMentionRef.current(updated);
    },
    onFocus() {
      usedRef.current = true;
    },
    onBlur() {
      leaveTextRef.current();
      clearMentionRef.current();
    },
    onUpdate({ editor: updated, transaction }) {
      syncSlashRef.current(updated);
      syncMentionRef.current(updated);
      const markdown = serializeProseMirrorToMarkdown(updated.getJSON());
      const before =
        lastTextRef.current ?? serializeProseMirrorToMarkdown(transaction.before.toJSON());
      lastTextRef.current = markdown;
      // Focusing a text can tidy its document (a paragraph after a final list): not an edit, so
      // the text keeps the Markdown it was written in.
      if (markdown === before) return;
      lastEmittedRef.current = markdown;
      onChangeRef.current(markdown);
    },
  });

  const slash = useFieldSlashMenu({
    editor,
    enabled: slashMenu,
    disabled,
    onSketch,
    onPickImage,
    onSubmit,
    commands: slashCommands,
  });
  syncSlashRef.current = slash.syncSlash;
  clearSlashRef.current = slash.clearSlash;
  leaveTextRef.current = slash.leaveText;
  slashOpenRef.current = slash.slashOpen;

  const sections = useMemo(() => mentionSections(mentions ?? []), [mentions]);
  const mentionCommands = useMemo(
    () => (mentions && mentions.length > 0 ? mentionsToCommands(mentions, sections.order) : null),
    [mentions, sections],
  );
  const mention = useFieldSlashMenu({
    editor,
    enabled: mentionCommands !== null,
    disabled,
    onSubmit,
    trigger: FIELD_MENTION_TRIGGER,
    commands: mentionCommands ?? NO_COMMANDS,
    limitResults: limitMentionResults,
  });
  syncMentionRef.current = mention.syncSlash;
  clearMentionRef.current = mention.clearSlash;
  mentionOpenRef.current = mention.slashOpen;

  // Sync controlled `value` when changed externally (reset, cancel, or suggestion fill).
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (!isExternalMarkdownUpdate(value, lastEmittedRef.current)) return;
    lastEmittedRef.current = value;
    lastTextRef.current = null;
    const nextDoc = markdownToProseMirrorDoc(value, { attachments: true });
    editor
      .chain()
      .setContent(nextDoc, { emitUpdate: false })
      .command(({ tr }) => {
        tr.setMeta('addToHistory', false);
        return true;
      })
      .run();
  }, [editor, value]);

  useImperativeHandle(
    attachmentsRef,
    () => ({
      insert: (items) => insertItems(editor, items, usedRef.current),
      remove: (gone) => removeAttachments(editor, gone),
      focus: () => editor.commands.focus(usedRef.current ? null : 'end'),
    }),
    [editor],
  );

  useImperativeHandle(picturesRef, () => picturesOf(editor, () => usedRef.current), [editor]);

  // Keep editable flag and link editing state aligned with `disabled`.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setEditable(!disabled);
    if (disabled) setLinkEditing(false);
  }, [editor, disabled]);

  // Keep aria-label synchronized if updated dynamically.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (ariaLabel) editor.view.dom.setAttribute('aria-label', ariaLabel);
    else editor.view.dom.removeAttribute('aria-label');
  }, [editor, ariaLabel]);

  // Refresh placeholder decoration when `placeholder` changes.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false));
  }, [editor, placeholder, underPicture]);

  // Focus at end on mount when `autoFocus` is set.
  useEffect(() => {
    if (!editor || editor.isDestroyed || !autoFocus || disabled || didAutoFocusRef.current) return;
    didAutoFocusRef.current = true;
    editor.commands.focus('end');
  }, [editor, autoFocus, disabled]);

  // Focus at end whenever `focusToken` changes to a non-zero value.
  useEffect(() => {
    if (!editor || editor.isDestroyed || disabled) return;
    if (focusToken === undefined || focusToken === 0) return;
    editor.commands.focus('end');
  }, [editor, focusToken, disabled]);

  const fieldStyle = useMemo(
    () => ({ '--fairuz-field-min-height': minRowsToMinHeight(minRows, variant) }) as CSSProperties,
    [minRows, variant],
  );

  const menuNode = menuButton ? (
    <Button
      variant="ghost"
      icon={<PlusIcon size={16} />}
      disabled={disabled}
      aria-label={menuPlace ? undefined : menuButton}
      title={menuButton}
      aria-haspopup="listbox"
      aria-expanded={slash.slashOpen}
      data-popup-open={slash.slashOpen || undefined}
      // The caret stays in the text, where what they pick goes.
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => (slash.slashOpen ? slash.closeSlash() : slash.openFrom(e.currentTarget))}
    >
      {menuPlace?.words}
    </Button>
  ) : null;
  const placement = resolveToolbarPlacement(toolbar);
  const toolbarNode = placement ? (
    <RichFieldToolbar
      editor={editor}
      disabled={disabled}
      placement={placement}
      toolbarStart={
        menuNode && !menuPlace ? (
          <>
            {menuNode}
            {toolbarStart}
          </>
        ) : (
          toolbarStart
        )
      }
      toolbarEnd={toolbarEnd}
      formatting={formatting}
    />
  ) : null;

  return (
    <div
      data-disabled={disabled ? 'true' : undefined}
      className={`relative flex min-w-0 flex-col ${disabled ? 'text-stone-500' : ''} ${className ?? ''}`}
      style={fieldStyle}
      onKeyDownCapture={(e) => {
        slash.handleKeyDownCapture(e);
        if (!e.isPropagationStopped()) mention.handleKeyDownCapture(e);
      }}
    >
      {placement === 'top' ? toolbarNode : null}
      <div
        // Room around the text for the outline of what is selected in it.
        className={`${maxHeightClass} -m-1 min-w-0 overflow-y-auto p-1`}
      >
        <EditorContent editor={editor} />
      </div>
      {placement === 'bottom' ? toolbarNode : null}
      {menuNode && menuPlace ? createPortal(menuNode, menuPlace.node) : null}
      {editor && !disabled ? (
        <NoteBubbleMenu
          floating
          editor={editor}
          linkEditing={linkEditing}
          onLinkEditingChange={setLinkEditing}
        />
      ) : null}
      {slash.slashOpen && slash.slash && slash.slashCaret ? (
        // Stop React synthetic pointerdown bubbling from the document.body portal into
        // `pdf-reader.tsx`'s page `onPointerDown`, which would otherwise drop the selection.
        <span className="contents" onPointerDown={(e) => e.stopPropagation()}>
          <SlashMenu
            caret={slash.slashCaret}
            items={slash.matchingSlash}
            activeIndex={slash.activeIndex}
            query={slash.slash.query}
            onHover={slash.setActiveIndex}
            onPick={slash.runSlashCommand}
            search={slash.search}
            groups={slashGroups}
            compact={submitOnEnter}
          />
        </span>
      ) : null}
      {mention.slashOpen && mention.slash && mention.slashCaret ? (
        <span className="contents" onPointerDown={(e) => e.stopPropagation()}>
          <SlashMenu
            caret={mention.slashCaret}
            items={mention.matchingSlash}
            activeIndex={mention.activeIndex}
            query={mention.slash.query}
            onHover={mention.setActiveIndex}
            onPick={mention.runSlashCommand}
            groups={sections.order}
            groupLabels={sections.labels}
            ariaLabel={t`Mention an item`}
            compact
          />
        </span>
      ) : null}
    </div>
  );
}
