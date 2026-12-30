import { t as tNow } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { isItemOf, pictureInNote, type PluginItem, type PluginItemType } from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Plugin } from '@tiptap/pm/state';
import {
  mergeAttributes,
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from '@tiptap/react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { ItemEditor, type ItemEditorHandle } from '../../../plugins/items/item-editor.tsx';
import { inTurn } from '../../../lib/in-turn.ts';
import { itemLeases } from '../../../plugins/items/item-lease.ts';
import type { SaveStatus } from '../../../plugins/items/item-saver.ts';
import { discardWithTutorChange, TutorChangeButton } from '../../../plugins/items/tutor-change.tsx';
import { useCopyToSidebar } from '../../../plugins/items/use-item-actions.ts';
import type { ItemKind } from '../../../plugins/plugin.ts';
import { titleInNote } from '../../../plugins/plugins.ts';
import { useItemKinds, usePluginOffText } from '../../../plugins/use-plugins.ts';
import { itemSaveKey } from '../../../state/autosave.ts';
import { useItemsInNotes, usePluginItemsData } from '../../../state/plugin-items.ts';
import { useTabActions } from '../../../state/use-workbench-tabs.ts';
import { findTab, getProjectTabs, tabKey } from '../../../state/workbench-tabs.ts';
import { StartsAgain } from '../../contained.tsx';
import { Button } from '../../ui/button.tsx';
import { CollapseIcon, CopyIcon, ExpandIcon, PenIcon, TrashIcon } from '../../ui/icons.tsx';
import { opensAtOnce } from '../note-blocks.ts';
import { CaptionField } from './caption-field.tsx';
import { useNoteEditorCallbacks } from './note-editor-context.tsx';
import {
  breakoutWidth,
  clampItemHeight,
  DEFAULT_ITEM_HEIGHT,
  findDuplicateItems,
  endsEditing,
  fitsInNote,
  type ItemInDoc,
  isForItem,
  maxItemHeight,
  newItemId,
  openItems,
  type TargetLike,
} from './plugin-item-logic.ts';
import { decideItemSync } from './plugin-item-sync.ts';
import { HoldsNoPage } from '../../held-page.tsx';
import { Opening } from '../../ui/opening.tsx';

const RESIZE_KEY_STEP = 24;
/** The frame around the view has a border of 1 px on each side. */
const FRAME_BORDER = 2;

/**
 * The block for an item of any plugin in a note. Core has just this one, and it is always
 * there, whichever plugins are: Tiptap opens a note with a block it does not know as an empty note,
 * and the next change would save that over it. It shows the item's picture; the plugin's view loads
 * when the item is edited.
 */
export const PluginItemNode = Node.create({
  name: 'pluginItem',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      pluginId: textAttribute('pluginId', 'data-plugin'),
      kind: textAttribute('kind', 'data-kind'),
      itemId: textAttribute('itemId', 'data-item-id'),
      /** The item's picture, for what reads the note without its items, such as its Markdown. */
      drawingId: textAttribute('drawingId', 'data-drawing-id'),
      /** What it is called without a caption, for the same. */
      title: textAttribute('title', 'data-title'),
      caption: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-caption') ?? '',
        renderHTML: (attrs) => (attrs.caption ? { 'data-caption': String(attrs.caption) } : {}),
      },
      height: {
        default: DEFAULT_ITEM_HEIGHT,
        parseHTML: (el) => clampItemHeight(el.getAttribute('data-height')),
        renderHTML: (attrs) => {
          const height = clampItemHeight(attrs.height);
          return height !== DEFAULT_ITEM_HEIGHT ? { 'data-height': String(height) } : {};
        },
      },
      /** Until the server has made the copy; see `createDuplicatePlugin`. */
      copyOf: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-plugin-item]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['figure', mergeAttributes(HTMLAttributes, { 'data-plugin-item': 'true' })];
  },

  addProseMirrorPlugins() {
    return [createDuplicatePlugin()];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ItemBlock, {
      stopEvent: ({ event }) => isForItem(event.target as TargetLike | null),
      ignoreMutation: () => true,
    });
  },
});

function textAttribute(key: string, name: string) {
  return {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute(name) || null,
    renderHTML: ({ [key]: value }: Record<string, unknown>) =>
      typeof value === 'string' && value ? { [name]: value } : {},
  };
}

interface DocLike {
  descendants: (
    visit: (
      node: { type: { name: string }; attrs: Record<string, unknown> },
      pos: number,
    ) => boolean | void,
  ) => void;
}

function itemsIn(doc: DocLike): ItemInDoc[] {
  const items: ItemInDoc[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'pluginItem') return;
    if (typeof node.attrs.itemId === 'string' && node.attrs.itemId) {
      items.push({ pos, itemId: node.attrs.itemId });
    }
    return false;
  });
  return items;
}

/**
 * Two blocks in one note never share an item: a copy that was pasted or dragged in becomes an item
 * of its own, in the same step of the undo history.
 */
export function createDuplicatePlugin(): Plugin {
  return new Plugin({
    appendTransaction(transactions, oldState, newState) {
      const slices = transactions
        .filter((tr) => tr.docChanged)
        .flatMap((tr) => tr.steps.map((step) => (step as { slice?: { content?: DocLike } }).slice));
      if (!slices.some((slice) => slice?.content && itemsIn(slice.content).length > 0)) return null;

      const duplicates = findDuplicateItems(itemsIn(oldState.doc), itemsIn(newState.doc), (pos) => {
        let current = pos;
        for (const tr of transactions) {
          const mapped = tr.mapping.mapResult(current);
          if (mapped.deleted) return { pos: mapped.pos, deleted: true };
          current = mapped.pos;
        }
        return { pos: current, deleted: false };
      });
      if (duplicates.length === 0) return null;

      const tr = newState.tr;
      for (const { pos, newId, copyOf } of duplicates) {
        const node = newState.doc.nodeAt(pos);
        if (node) tr.setNodeMarkup(pos, undefined, { ...node.attrs, itemId: newId, copyOf });
      }
      return tr;
    },
  });
}

function findScrollPane(el: HTMLElement | null): HTMLElement | null {
  for (let node = el?.parentElement ?? null; node; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/** The width of the block while it is edited in place, and what that leaves for the view. */
function measure(block: HTMLElement | null): { block: number; view: number } {
  if (!block) return { block: 0, view: 0 };
  const column = block.parentElement?.getBoundingClientRect().width ?? 0;
  const pane = findScrollPane(block)?.clientWidth ?? column;
  const width = breakoutWidth(column, pane);
  const style = window.getComputedStyle(block);
  const around = [
    style.paddingLeft,
    style.paddingRight,
    style.borderLeftWidth,
    style.borderRightWidth,
  ].reduce((sum, value) => sum + (Number.parseFloat(value) || 0), FRAME_BORDER);
  return { block: width, view: width - around };
}

const textOf = (value: unknown) => (typeof value === 'string' && value.trim()) || null;

type SetAttributes = (
  patch: Record<string, unknown>,
  options?: {
    undoable?: boolean;
    /** Only while the block is still for this item. */
    ofItem?: string;
  },
) => void;

function ItemBlock({ editor, getPos, node, deleteNode, selected }: ReactNodeViewProps) {
  const { t } = useLingui();
  const { projectId, resolveDrawingUrl } = useNoteEditorCallbacks();
  const { attrs } = node;
  const type: PluginItemType = {
    pluginId: textOf(attrs.pluginId) ?? '',
    kind: textOf(attrs.kind) ?? '',
  };
  const itemId = textOf(attrs.itemId);
  const drawingId = textOf(attrs.drawingId);
  const caption = typeof attrs.caption === 'string' ? attrs.caption : '';
  const height = clampItemHeight(attrs.height);

  const { items, isReady } = usePluginItemsData(projectId);
  const item = items.find(({ id }) => id === itemId) ?? null;
  const kinds = useItemKinds();
  const offText = usePluginOffText();
  /** Null when its plugin is off, or is not there. */
  const kind = kinds.find((k) => isItemOf(k, type) && k.is.inNote)?.is ?? null;

  const blockRef = useRef<HTMLElement | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [breakout, setBreakout] = useState<number | null>(null);

  const setAttributes = useCallback<SetAttributes>(
    (patch, { undoable = false, ofItem } = {}) => {
      const pos = editor.isDestroyed ? undefined : getPos();
      const current = pos === undefined ? null : editor.state.doc.nodeAt(pos);
      if (pos === undefined || current?.type.name !== 'pluginItem') return;
      if (ofItem && current.attrs.itemId !== ofItem) return;
      const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, ...patch });
      editor.view.dispatch(undoable ? tr : tr.setMeta('addToHistory', false));
    },
    [editor, getPos],
  );

  const syncError = useItemOfNote({
    type,
    itemId,
    copyOf: textOf(attrs.copyOf),
    caption,
    item,
    isListReady: isReady,
    setAttributes,
  });

  const shownId = pictureInNote(item, drawingId);
  useEffect(() => {
    if (shownId !== drawingId && !isEditing) setAttributes({ drawingId: shownId });
  }, [shownId, drawingId, isEditing, setAttributes]);

  // Its plugin can be turned off while it is edited, by the button of a view that stopped.
  useEffect(() => {
    if (kind || !isEditing) return;
    setIsEditing(false);
    setBreakout(null);
  }, [kind, isEditing]);

  // Only when it was just inserted from a menu, never after undo or when the note opens.
  useEffect(() => {
    if (!itemId || !opensAtOnce(itemId)) return;
    setIsEditing(true);
    requestAnimationFrame(() => blockRef.current?.scrollIntoView({ block: 'nearest' }));
  }, [itemId]);

  return (
    <NodeViewWrapper
      ref={blockRef}
      as="figure"
      dir="ltr"
      contentEditable={false}
      draggable={!isEditing}
      data-item-editing={isEditing ? 'true' : undefined}
      style={isEditing && breakout ? centred(breakout) : undefined}
      className={`group relative my-3 rounded-lg border bg-white p-2 ${
        !isEditing && selected ? 'border-nuqta ring-1 ring-nuqta' : 'border-stone-200'
      }`}
    >
      <StartsAgain resetKey={isEditing}>
        {isEditing && kind ? (
          <OpenBlock
            // Its id can still change, when it has to become a copy.
            key={itemId}
            item={item}
            kind={kind}
            caption={caption}
            height={height}
            editor={editor}
            blockRef={blockRef}
            syncError={syncError}
            onBreakout={setBreakout}
            onHeight={(next) => setAttributes({ height: next }, { undoable: true })}
            onClose={() => {
              setIsEditing(false);
              setBreakout(null);
            }}
            onRemove={deleteNode}
          />
        ) : (
          <ClosedBlock
            item={item}
            kind={kind}
            name={kind?.inNote ? t(kind.inNote.label) : ''}
            offText={offText(type)}
            caption={caption}
            url={shownId ? resolveDrawingUrl(shownId) : null}
            height={height}
            onEdit={() => setIsEditing(true)}
            onRemove={deleteNode}
          />
        )}
      </StartsAgain>
      <Caption
        item={item}
        type={type}
        caption={caption}
        onChange={(next) => setAttributes({ caption: next }, { undoable: true })}
      />
    </NodeViewWrapper>
  );
}

/** Both margins: in a right-to-left note the browser would ignore the left one alone. */
function centred(width: number) {
  const margin = `calc(50% - ${width / 2}px)`;
  return { width, marginLeft: margin, marginRight: margin };
}

/** Makes sure that the item is there and is this note's own. Returns what went wrong. */
function useItemOfNote({
  type: { pluginId, kind },
  itemId,
  copyOf,
  caption,
  item,
  isListReady,
  setAttributes,
}: {
  type: PluginItemType;
  itemId: string | null;
  copyOf: string | null;
  caption: string;
  item: PluginItem | null;
  isListReady: boolean;
  setAttributes: SetAttributes;
}): string | null {
  const { projectId, notePageId = null, ensureNotePageId } = useNoteEditorCallbacks();
  const server = useItemsInNotes();
  const [error, setError] = useState<string | null>(null);
  const captionRef = useRef(caption);
  captionRef.current = caption;
  const ensureRef = useRef(ensureNotePageId);
  ensureRef.current = ensureNotePageId;

  useEffect(() => {
    if (!projectId || !pluginId || !kind) return;
    const sync = decideItemSync({ itemId, copyOf, notePageId, item, isListReady });
    if (sync.do === 'name') {
      setAttributes({ itemId: newItemId() });
      return;
    }
    if (sync.do === 'nothing') {
      setError(null);
      return;
    }
    let isGone = false;
    const { id } = sync;
    inTurn(itemSaveKey(id), async () => {
      // Something changed while it waited, and this ran again for that.
      if (isGone) return;
      const noteId = notePageId ?? (await ensureRef.current?.()) ?? null;
      if (!noteId) return;
      const title = titleInNote({ pluginId, kind }, captionRef.current);
      if (sync.do === 'claim') {
        const claimed = await server.claim({ itemId: id, notePageId: noteId, title });
        if (claimed.cloned) setAttributes({ itemId: claimed.item.id }, { ofItem: id });
        return;
      }
      const made = { id, pluginId, kind, projectId, notePageId: noteId, title };
      const item = await server.create(sync.copyOf ? { ...made, copyOf: sync.copyOf } : made);
      // Pasted from another project, it is a copy with an ID of its own.
      if (sync.copyOf || item.id !== id) {
        setAttributes({ itemId: item.id, copyOf: null }, { ofItem: id });
      }
    }).then(
      () => isGone || setError(null),
      (err: unknown) =>
        isGone || setError(err instanceof Error ? err.message : tNow`Could not open this.`),
    );
    return () => {
      isGone = true;
    };
  }, [
    projectId,
    notePageId,
    pluginId,
    kind,
    itemId,
    copyOf,
    item,
    isListReady,
    server,
    setAttributes,
  ]);
  return error;
}

/** Its picture, and what can be done with it. */
function ClosedBlock({
  item,
  kind,
  name,
  offText,
  caption,
  url,
  height,
  onEdit,
  onRemove,
}: {
  item: PluginItem | null;
  kind: ItemKind | null;
  name: string;
  /** Why it can't be edited, where there is no picture to look at instead. */
  offText: string | null;
  caption: string;
  url: string | null;
  height: number;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { t } = useLingui();
  const { open } = useTabActions();
  const copyToSidebar = useCopyToSidebar();
  const isInTab = useIsEditedElsewhere(item?.id ?? null);
  const picture = url ? (
    <img
      src={url}
      alt={caption || name}
      style={{ maxHeight: `min(${height}px, 28rem)` }}
      className="mx-auto max-w-full rounded object-contain dark:[filter:invert(93%)_hue-rotate(180deg)]"
    />
  ) : null;

  return (
    <>
      <div className="absolute end-2 top-2 z-10 flex items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        {kind ? (
          <Button
            variant="ghost"
            icon={<PenIcon size={11} />}
            onClick={onEdit}
            className="is-floating h-6.5 px-2.5 text-xs"
          >
            <Trans>Edit</Trans>
          </Button>
        ) : null}
        {kind && item ? (
          <>
            <Button
              variant="ghost"
              icon={<ExpandIcon size={12} />}
              onClick={() => open({ kind: 'plugin_item', id: item.id }, { keep: true })}
              aria-label={t({ message: 'Open in a tab', context: 'action' })}
              title={t({ message: 'Open in a tab', context: 'action' })}
              className="is-floating size-6.5"
            />
            <Button
              variant="ghost"
              icon={<CopyIcon size={12} />}
              onClick={() => copyToSidebar.copy(named(item, caption)).catch(() => undefined)}
              aria-label={t`Copy to the sidebar`}
              title={t`Copy to the sidebar`}
              className="is-floating size-6.5"
            />
          </>
        ) : null}
        <Button
          variant="ghost"
          icon={<TrashIcon size={12} />}
          onClick={onRemove}
          aria-label={t`Remove`}
          title={t`Remove`}
          className="is-floating size-6.5"
        />
      </div>

      {kind ? (
        <button
          type="button"
          onClick={onEdit}
          title={t`Click to edit`}
          className={
            picture
              ? 'block w-full cursor-pointer overflow-hidden rounded bg-white dark:bg-[#121212]'
              : 'flex h-28 w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl bg-stone-50 text-xs text-stone-600 transition-colors hover:bg-tint hover:text-tint-words'
          }
        >
          {picture ?? (
            <>
              <kind.icon size={16} />
              <span>{t`Click to edit`}</span>
            </>
          )}
        </button>
      ) : (
        (picture ?? (
          <div className="grid h-28 place-items-center rounded-xl bg-stone-50 px-4 text-center text-xs text-stone-600">
            <span dir="auto">{offText}</span>
          </div>
        ))
      )}

      {isInTab ? (
        <div className="mt-1.5 me-1.5 inline-flex items-center rounded-control bg-amber-50 px-2 py-0.5 text-2xs font-medium text-amber-900">
          <Trans>Being edited in a tab</Trans>
        </div>
      ) : null}
      {item && kind ? (
        <TutorChangeButton item={item} className="mt-1 -ms-1 h-6.5 px-2 text-xs" />
      ) : null}
      {picture && item?.imageStale ? (
        <p className="mt-1 text-2xs text-stone-500">
          <Trans>Preview may be out of date</Trans>
        </p>
      ) : null}
    </>
  );
}

/** An item with what its caption says now: the server gets it when the field is left. */
const named = (item: PluginItem, caption: string): PluginItem =>
  caption.trim() ? { ...item, title: titleInNote(item, caption) } : item;

function useIsEditedElsewhere(itemId: string | null): boolean {
  const [isEdited, setIsEdited] = useState(false);
  useEffect(() => {
    if (!itemId) return;
    setIsEdited(itemLeases.holderOf(itemId) !== null);
    return itemLeases.subscribe((changed, holder) => {
      if (changed === itemId) setIsEdited(holder !== null);
    });
  }, [itemId]);
  return isEdited;
}

function hasTab(projectId: string | undefined, itemId: string | undefined): boolean {
  const tabs = projectId ? getProjectTabs(projectId) : undefined;
  if (!tabs || !itemId) return false;
  return findTab(tabs, tabKey({ kind: 'plugin_item', id: itemId })) !== null;
}

/** The item while it is edited: in place where there is room for it, else over the whole window. */
function OpenBlock({
  item,
  kind,
  caption,
  height,
  editor,
  blockRef,
  syncError,
  onBreakout,
  onHeight,
  onClose,
  onRemove,
}: {
  item: PluginItem | null;
  kind: ItemKind;
  caption: string;
  height: number;
  editor: object;
  blockRef: { current: HTMLElement | null };
  syncError: string | null;
  /** The width of the block, or null while it covers the window. */
  onBreakout: (width: number | null) => void;
  onHeight: (height: number) => void;
  onClose: () => void;
  onRemove: () => void;
}) {
  const {
    projectId,
    noteTitle = '',
    notePageId,
    alwaysExpandItems = false,
  } = useNoteEditorCallbacks();
  const { open } = useTabActions();
  const copyToSidebar = useCopyToSidebar();
  const queryClient = useQueryClient();
  const id = useId();
  const editorRef = useRef<ItemEditorHandle | null>(null);
  const [status, setStatus] = useState<SaveStatus>({ isSaving: false, error: null });
  const [isClosing, setIsClosing] = useState(false);
  const isClosingRef = useRef(false);
  const { minWidth } = kind.inNote!;
  const hasRoom = useCallback(
    () => !alwaysExpandItems && fitsInNote(measure(blockRef.current).view, minWidth),
    [alwaysExpandItems, blockRef, minWidth],
  );
  /** Stays so when there is room again, or it would go back and forth while the pane is resized. */
  const [mustExpand, setMustExpand] = useState(() => !hasRoom());
  const [wantsExpanded, setWantsExpanded] = useState(false);
  const isExpanded = mustExpand || wantsExpanded;
  const [draftHeight, setDraftHeight] = useState(height);
  const error = status.error ?? syncError;
  const itemId = item?.id;
  /** It is the note's own by now, and not one that is about to be copied. */
  const isReady = item !== null && (notePageId == null || item.notePageId === notePageId);

  /** Runs one way of closing at a time, and stays open when it fails: the bar says why. */
  async function closing(run: (open: ItemEditorHandle | null) => Promise<void>) {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    setIsClosing(true);
    try {
      await run(editorRef.current);
    } catch {
      // It could not be saved.
    } finally {
      isClosingRef.current = false;
      setIsClosing(false);
    }
  }

  /** An empty one goes away, unless a tab has it: what is drawn there needs its place in the note. */
  const finish = ({ isForTab = false } = {}) =>
    closing(async (opened) => {
      const isKept = isForTab || hasTab(projectId, itemId);
      const saver = opened?.saver;
      await saver?.settled();
      if (saver?.isEmpty && !isKept) {
        // Nor when what the tutor drew can be put back into it, also after the view's own undo.
        if (saver.tutorChange) await saver.save();
        if (saver.tutorChange !== 'out') {
          onRemove();
          return;
        }
      }
      await saver?.saveAll();
      if (draftHeight !== height) onHeight(draftHeight);
      onClose();
    });

  const discard = () =>
    closing(async (opened) => {
      await opened?.saver.settled();
      if (opened?.saver.wasChanged) {
        const { saver } = opened;
        saver.forgetUnreadable();
        const start = opened.start();
        const canPutBack =
          saver.wasChangedByTutor || (start === null && saver.tutorChange === 'out');
        if (item && canPutBack) {
          await discardWithTutorChange(queryClient, item, saver, start);
        } else if (start === null) {
          onRemove();
          return;
        } else await saver.replace(start);
        await saver.saveAll();
      }
      onClose();
    });

  const finishRef = useRef(finish);
  finishRef.current = finish;

  // It is edited here from now on, and nowhere else.
  useEffect(() => {
    const done = () => finishRef.current();
    openItems.open(editor, { id, finish: done });
    const release = itemId
      ? itemLeases.acquire(itemId, { id, label: noteTitle, release: () => void done() })
      : null;
    return () => {
      release?.();
      openItems.close(editor, id);
    };
    // The name of the note does not matter any more once the item is open.
  }, [editor, id, itemId]);

  // It follows the width of the pane.
  useEffect(() => {
    const pane = findScrollPane(blockRef.current);
    const follow = () => {
      if (!hasRoom()) setMustExpand(true);
      onBreakout(isExpanded ? null : measure(blockRef.current).block);
    };
    follow();
    if (!pane) return;
    const observer = new ResizeObserver(follow);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [blockRef, hasRoom, isExpanded, onBreakout]);

  // It has the keys as soon as it opens. The note would put what is typed in place of the block.
  const openRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const { activeElement } = document;
    const isInNote = activeElement?.contains(openRef.current) ?? true;
    if (isInNote) openRef.current?.focus({ preventScroll: true });
  }, []);

  // A click anywhere else in the app ends it.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as globalThis.Node;
      if (endsEditing(target, blockRef.current)) void finishRef.current();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [blockRef]);

  /** Back into the note, or closes where there is no room for that. */
  function collapse() {
    if (mustExpand || !hasRoom()) void finish();
    else setWantsExpanded(false);
  }

  /**
   * The browser types, cuts and pastes where the selection is, not where the focus is. While the
   * block itself is selected in the note, a key pressed in the item would replace the block.
   */
  function leaveSelection(e: { currentTarget: HTMLElement }) {
    const selection = window.getSelection();
    if (selection?.anchorNode && !e.currentTarget.contains(selection.anchorNode)) {
      selection.removeAllRanges();
    }
  }

  function handleKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
    leaveSelection(e);
    // What lies over the window closes itself, such as a question about the item.
    if (!e.currentTarget.contains(e.target as globalThis.Node)) return;
    if (e.key !== 'Escape' || isClosing || editorRef.current?.usesEscape()) return;
    e.preventDefault();
    e.stopPropagation();
    if (isExpanded) collapse();
    else void finish();
  }

  const controls = item ? (
    <Controls
      item={item}
      isBusy={isClosing}
      isExpanded={isExpanded}
      canCollapse={!mustExpand}
      onDiscard={() => void discard()}
      onOpenTab={() => {
        void finish({ isForTab: true }).then(() =>
          open({ kind: 'plugin_item', id: item.id }, { keep: true }),
        );
      }}
      onCopy={() => {
        const saver = editorRef.current?.saver;
        copyToSidebar.copy(named(item, caption), saver).catch(() => undefined);
      }}
      onToggleExpanded={() => (isExpanded ? collapse() : setWantsExpanded(true))}
      onDone={() => void finish()}
    />
  ) : null;

  return (
    <div
      ref={openRef}
      tabIndex={-1}
      onFocusCapture={leaveSelection}
      onKeyDownCapture={handleKeyDown}
      className="relative outline-none"
    >
      {/* Holds the place in the note, and is always there: the view must not start again. */}
      <div
        aria-hidden
        style={isExpanded ? { height: draftHeight } : undefined}
        className={isExpanded ? 'w-full' : 'hidden'}
      />
      {isExpanded ? (
        <div
          aria-hidden
          onClick={collapse}
          className="fixed inset-x-0 bottom-0 top-12 z-[60] bg-scrim"
        />
      ) : null}
      <div
        className={
          isExpanded
            ? 'fixed inset-x-4 bottom-4 top-[calc(3rem+0.75rem)] z-[61] flex flex-col fairuz-sheet is-dialog overflow-hidden sm:inset-x-6 sm:bottom-6'
            : 'relative flex flex-col overflow-hidden rounded-xl border border-stone-200 bg-white'
        }
      >
        {error ? (
          <p
            role="alert"
            className="shrink-0 truncate border-b border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-800"
          >
            {error}
          </p>
        ) : null}
        <div
          className={isExpanded ? 'min-h-0 flex-1' : 'shrink-0'}
          style={isExpanded ? undefined : { height: draftHeight }}
        >
          {/* The note is there to read before all that is in it. */}
          <HoldsNoPage>
            {item && isReady ? (
              <ItemEditor
                ref={editorRef}
                item={item}
                kind={kind}
                opening={id}
                place="note"
                onStatus={setStatus}
                controls={controls}
                expanded={isExpanded}
              />
            ) : (
              <p className="flex h-full items-center justify-center text-xs text-stone-500">
                <Opening />
              </p>
            )}
          </HoldsNoPage>
        </div>
      </div>
      {isExpanded ? null : <ResizeHandle height={draftHeight} onChange={setDraftHeight} />}
    </div>
  );
}

/** What can be done with an open item. Its view finds the place for them. */
function Controls({
  item,
  isBusy,
  isExpanded,
  canCollapse,
  onDiscard,
  onOpenTab,
  onCopy,
  onToggleExpanded,
  onDone,
}: {
  item: PluginItem;
  isBusy: boolean;
  isExpanded: boolean;
  canCollapse: boolean;
  onDiscard: () => void;
  onOpenTab: () => void;
  onCopy: () => void;
  onToggleExpanded: () => void;
  onDone: () => void;
}) {
  const { t } = useLingui();
  return (
    <div className="pointer-events-auto flex items-center gap-1 whitespace-nowrap fairuz-sheet p-1">
      <TutorChangeButton item={item} wordsClassName={null} />
      <Button variant="ghost" disabled={isBusy} onClick={onDiscard}>
        <Trans context="sketch edits">Discard</Trans>
      </Button>
      <Button variant="ghost" disabled={isBusy} onClick={onOpenTab}>
        <Trans context="action">Open in a tab</Trans>
      </Button>
      <Button
        variant="ghost"
        icon={<CopyIcon size={12} />}
        disabled={isBusy}
        onClick={onCopy}
        title={t`Copy to the sidebar`}
        aria-label={t`Copy to the sidebar`}
      />
      {!isExpanded || canCollapse ? (
        <Button
          variant="ghost"
          icon={isExpanded ? <CollapseIcon size={12} /> : <ExpandIcon size={12} />}
          disabled={isBusy}
          onClick={onToggleExpanded}
        >
          {isExpanded
            ? t({ message: 'Collapse', context: 'sketch' })
            : t({ message: 'Expand', context: 'sketch' })}
        </Button>
      ) : null}
      <Button variant="primary" busy={isBusy} disabled={isBusy} onClick={onDone}>
        {isBusy ? t`Saving…` : t({ message: 'Done', context: 'finish editing' })}
      </Button>
    </div>
  );
}

function ResizeHandle({
  height,
  onChange,
}: {
  height: number;
  onChange: (height: number) => void;
}) {
  const { t } = useLingui();
  const drag = useRef<{ y: number; height: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const resize = (next: number) =>
    onChange(clampItemHeight(next, maxItemHeight(window.innerHeight)));

  function end(e: ReactPointerEvent<HTMLDivElement>) {
    drag.current = null;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="horizontal"
      aria-label={t`Height`}
      aria-valuenow={height}
      title={t`Drag to resize`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, height };
        setIsDragging(true);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        e.preventDefault();
        resize(drag.current.height + (e.clientY - drag.current.y));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation();
        resize(height + (e.key === 'ArrowDown' ? RESIZE_KEY_STEP : -RESIZE_KEY_STEP));
      }}
      className="relative mt-1 flex h-3 w-full cursor-ns-resize touch-none items-center justify-center rounded-lg transition-colors hover:bg-tint"
    >
      <span className="h-1 w-12 rounded-full bg-stone-300 transition-colors group-hover:bg-stone-400" />
      {isDragging ? (
        <span className="pointer-events-none absolute end-1 fairuz-tip px-1.5 py-0.5 text-2xs tabular-nums">
          {height}px
        </span>
      ) : null}
    </div>
  );
}

/** The caption is what the item is called in tabs and by the tutor. */
function Caption({
  item,
  type,
  caption,
  onChange,
}: {
  item: PluginItem | null;
  type: PluginItemType;
  caption: string;
  onChange: (caption: string) => void;
}) {
  const { t } = useLingui();
  const server = useItemsInNotes();
  return (
    <figcaption data-item-caption className="mt-1.5 flex items-center gap-2">
      <CaptionField
        value={caption}
        label={t({ message: 'Caption', comment: 'Text under a drawing in a note' })}
        onChange={onChange}
        onBlur={() => {
          const title = titleInNote(type, caption);
          if (item && item.title !== title) {
            server.update({ itemId: item.id, title }).catch(() => undefined);
          }
        }}
      />
    </figcaption>
  );
}
