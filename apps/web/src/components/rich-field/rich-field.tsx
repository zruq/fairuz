import { useLingui } from '@lingui/react/macro';
import type { AttachmentRef, MentionKind } from '@fairuz/contracts';
import type { MessageDescriptor } from '@lingui/core';
import { type ReactNode, type Ref, Suspense } from 'react';
import type { TextItem } from '../../lib/composer-attachments.ts';
import { lazyPart } from '../../lib/lazy-part.tsx';
import type { BlockCommand } from '../notes/note-blocks.ts';
import {
  DEFAULT_RICH_FIELD_MAX_HEIGHT_CLASS,
  DEFAULT_RICH_FIELD_MIN_ROWS,
  type RichFieldVariant,
  fieldVariantClass,
  minRowsToMinHeight,
  resolveToolbarPlacement,
} from './rich-field-helpers.ts';

export type { RichFieldVariant };

export type RichFieldToolbarPlacement = 'top' | 'bottom';

export interface RichFieldProps {
  value: string; // Markdown
  onChange: (markdown: string) => void;
  placeholder?: string;
  disabled?: boolean; // editor becomes non-editable, looks muted
  autoFocus?: boolean; // focus at end on mount
  focusToken?: number; // when it changes (and is non-zero) focus at end
  minRows?: number; // min height ≈ minRows lines (default 2)
  maxHeightClass?: string; // Tailwind max-height; content scrolls beyond (default 'max-h-60')
  toolbar?: boolean | RichFieldToolbarPlacement; // slim toolbar row (`true` = 'top'; default false)
  formatting?: boolean; // bold/italic/equation/list buttons in the toolbar row; false keeps only `toolbarStart`/`toolbarEnd`, and the selection bubble and / menu still format (default true)
  variant?: RichFieldVariant; // 'ui' = app sans (comments); 'prose' = reading serif for the learner's own writing (default 'ui')
  toolbarStart?: ReactNode; // rendered before the formatting buttons inside the toolbar row
  toolbarEnd?: ReactNode; // rendered at the far end of the toolbar row
  slashMenu?: boolean; // enable "/" command menu (default true)
  ariaLabel?: string;
  ariaDescribedBy?: string; // id of the words that explain the field, as it is on mount
  className?: string; // extra classes on the outer wrapper
  onSubmit?: () => void; // Mod-Enter (Ctrl/Cmd+Enter). IME-safe: ignore while composing
  onCancel?: () => void; // Escape (when no bubble-menu link field or slash menu is open); stopPropagation so dialogs/cards don't also close
  onPasteImage?: (file: File) => void; // pasted/dropped image files go here instead of into the doc; when absent, ignore image paste/drop (don't insert). Prefer text when the clipboard also has plain text (see note-editor.tsx handlePaste).
  onSketch?: () => void; // adds a "Sketch" entry to the "/" menu (deletes "/query" before calling)
  onPickImage?: () => void; // adds an "Image" entry to the "/" menu (deletes "/query" before calling)
  submitOnEnter?: boolean; // chat: Enter sends (outside lists and code blocks), Shift+Enter starts a new paragraph; Mod-Enter always sends
  slashCommands?: readonly BlockCommand[]; // everything the "/" menu offers (default: lists, quote, code, equations)
  slashGroups?: readonly string[]; // "/" menu section order when those commands use their own groups
  menuButton?: string; // name of a "+" at the start of the toolbar row that opens the "/" menu, with a search in it
  menuPlace?: { node: HTMLElement; words: string }; // somewhere else for that "+", which has words there
  mentions?: readonly MentionOption[]; // enables the "@" menu: picking one inserts a mention chip
  picturesRef?: Ref<FieldPictures>; // an answer: puts pictures in the text; set once the editor is ready
  underPicture?: string; // the hint on the empty line after a picture that is last
  attachmentsRef?: Ref<FieldAttachments>; // a message box: puts attachments in the text and takes them out; set once the editor is ready
}

/** Changes the pictures in the text of an answer. */
export interface FieldPictures {
  /** On a line of its own at the cursor, or at the end of a field not used yet. */
  insert: (picture: { drawingId?: string; sketchId?: string }) => void;
  /** A sketch gets another picture. With null it goes: there is nothing on it. */
  update: (sketchId: string, drawingId: string | null) => void;
  /** The cursor goes under a sketch, for when they come back to the text. */
  placeUnder: (sketchId: string) => void;
  /** Where the cursor is, and never on a picture: a letter would take its place. */
  focus: () => void;
  /** The same, and brings it into view. */
  goOn: () => void;
}

/** Changes the attachments in the text of a message box. */
export interface FieldAttachments {
  /** At the cursor, or at the end of a box not used yet. Items of the project can go in as well. */
  insert: (items: readonly TextItem[]) => void;
  remove: (gone: (ref: AttachmentRef) => boolean) => void;
  /** Where the cursor is, or at the end of a box not used yet. */
  focus: () => void;
}

/** One item the "@" menu can mention. */
export interface MentionOption {
  /** Chats are named by the app, such as in a note that quotes one. */
  kind: Exclude<MentionKind, 'chat'>;
  id: string;
  label: string;
  /** Second line in the menu, e.g. "12 pages". */
  hint?: string;
  /** For a kind that has several, such as what was made in the project. */
  icon?: BlockCommand['icon'];
  /** For an item of a plugin: the section it is listed in. */
  of?: { key: string; plural: MessageDescriptor };
}

const LazyRichFieldEditor = lazyPart(() =>
  import('./rich-field-editor.tsx').then((m) => m.default),
);

/**
 * Compact, borderless rich-text input controlled by Markdown.
 * Lazy-loads Tiptap so it stays out of the main bundle.
 */
export function RichField(props: RichFieldProps) {
  const { t } = useLingui();
  const {
    value,
    placeholder,
    disabled = false,
    minRows = DEFAULT_RICH_FIELD_MIN_ROWS,
    maxHeightClass = DEFAULT_RICH_FIELD_MAX_HEIGHT_CLASS,
    toolbar = false,
    toolbarStart,
    toolbarEnd,
    formatting = true,
    variant = 'ui',
    ariaLabel,
    className,
  } = props;

  const placement = resolveToolbarPlacement(toolbar);
  const toolbarFallback = placement ? (
    <div
      role="toolbar"
      aria-label={t`Formatting`}
      className={
        placement === 'top'
          ? 'mb-1 flex min-h-7 shrink-0 items-center justify-between gap-2 border-b border-stone-200/80 pb-1'
          : 'mt-1 flex min-h-7 shrink-0 items-center justify-between gap-2'
      }
    >
      <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {toolbarStart}
        {toolbarStart && formatting ? (
          <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-stone-200" />
        ) : null}
        <span aria-hidden className="h-7 shrink-0" />
      </div>
      {toolbarEnd ? (
        <div className="ms-auto flex shrink-0 items-center gap-1.5">{toolbarEnd}</div>
      ) : null}
    </div>
  ) : null;

  const fallback = (
    <div
      data-disabled={disabled ? 'true' : undefined}
      className={`flex min-w-0 flex-col ${className ?? ''}`}
    >
      {placement === 'top' ? toolbarFallback : null}
      <div
        dir="auto"
        aria-label={ariaLabel}
        style={{ minHeight: minRowsToMinHeight(minRows, variant) }}
        className={`${maxHeightClass} min-w-0 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed ${fieldVariantClass(variant)} ${
          disabled ? 'text-stone-500' : value ? 'text-stone-900' : 'text-stone-500'
        }`}
      >
        {value || <span className="fairuz-field-hint">{placeholder}</span>}
      </div>
      {placement === 'bottom' ? toolbarFallback : null}
    </div>
  );

  return (
    <Suspense fallback={fallback}>
      <LazyRichFieldEditor {...props} />
    </Suspense>
  );
}
