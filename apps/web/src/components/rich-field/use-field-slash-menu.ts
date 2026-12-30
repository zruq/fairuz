import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import type { Editor } from '@tiptap/react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  blockCommands,
  BLOCK_GROUPS,
  type BlockActionContext,
  type BlockCommand,
} from '../notes/note-blocks.ts';
import { buttonRect, caretRectAt, useTrackedCaret } from '../notes/note-slash-menu.tsx';
import { i18n } from '../../i18n/i18n.ts';
import { PaperclipIcon, PenIcon } from '../ui/icons.tsx';

// NOTE: `apps/web/src/components/notes/note-editor.tsx` (and `note-blocks.ts`) has the same "/"
// trigger, ranking, and keyboard logic. Once both can be edited together, share this hook/helpers.

/** Text before the caret that opens the "/" menu: a slash at a block start or after a space. */
export const FIELD_SLASH_TRIGGER = /(?:^|\s)\/([\p{L}\p{N} ]{0,24})$/u;

/** Text before the caret that opens the "@" mention menu (names may hold spaces and dots). */
export const FIELD_MENTION_TRIGGER = /(?:^|\s)@([\p{L}\p{M}\p{N}\p{Pd} ._:,'’()]{0,40})$/u;

/** Core note block ids offered inside compact fields (short answers and highlight comments). */
export const FIELD_BLOCK_IDS = [
  'text',
  'bullet',
  'numbered',
  'quote',
  'code',
  'equation',
  'inline-equation',
] as const;

export interface SlashTriggerMatch {
  query: string;
  /** Offset within `textBefore` where the `/` character sits. */
  offset: number;
}

/**
 * Matches a menu trigger (`/` by default, or `@` with `FIELD_MENTION_TRIGGER`) at the end of
 * `textBefore`, or null if none applies.
 */
export function matchSlashTrigger(
  textBefore: string,
  trigger: RegExp = FIELD_SLASH_TRIGGER,
): SlashTriggerMatch | null {
  const match = trigger.exec(textBefore);
  if (!match) return null;
  // The match starts with the trigger character, or with the space before it.
  const offset = match.index + (/^\s/u.test(match[0]) ? 1 : 0);
  return {
    query: (match[1] ?? '').toLocaleLowerCase(),
    offset,
  };
}

/**
 * Lowercases and drops combining marks, so "resume" finds "Résumé" and an unvowelled Arabic
 * query finds a vowelled title.
 */
export function foldForSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').toLocaleLowerCase();
}

/**
 * Filters and ranks slash commands matching `query` (best first):
 * label prefix, word prefix in label, keyword/id prefix, then label substring.
 */
export function filterSlashCommands(
  commands: readonly BlockCommand[],
  query: string,
): BlockCommand[] {
  const q = foldForSearch(query.trim());
  if (!q) return commands.filter((c) => !c.isFoundByName);
  const rank = (c: BlockCommand): number => {
    const label = foldForSearch(c.label);
    if (label.startsWith(q)) return 0;
    if (label.split(/\s+/).some((w) => w.startsWith(q))) return 1;
    if (
      foldForSearch(`${c.keywords} ${c.id}`)
        .split(/\s+/)
        .some((w) => w.startsWith(q))
    ) {
      return 2;
    }
    if (label.includes(q)) return 3;
    return -1;
  };
  return commands
    .map((c) => ({ c, r: rank(c) }))
    .filter((x) => x.r >= 0)
    .sort((x, y) => x.r - y.r)
    .map((x) => x.c);
}

const MAX_MENTION_RESULTS = 8;
const MENTIONS_PER_GROUP_UNFILTERED = 3;

/**
 * What the "@" menu shows: a bare "@" offers a few of each kind (so every kind is visible),
 * a typed name the best matches overall.
 */
export function limitMentionResults(matches: BlockCommand[], query: string): BlockCommand[] {
  if (query.trim()) return matches.slice(0, MAX_MENTION_RESULTS);
  const perGroup = new Map<string, number>();
  return matches.filter((c) => {
    const seen = perGroup.get(c.group) ?? 0;
    perGroup.set(c.group, seen + 1);
    return seen < MENTIONS_PER_GROUP_UNFILTERED;
  });
}

export interface FieldSlashExtras {
  onSketch?: () => void;
  onPickImage?: () => void;
}

/**
 * Builds the compact field command list by reusing matching entries from `blockCommands()`
 * (keeping labels, icons, hints, groups, and shortcuts identical to note pages) and appending
 * host-provided Sketch / Image extras only when their callbacks are supplied.
 */
export function buildFieldSlashCommands(extras: FieldSlashExtras): BlockCommand[] {
  const byId = new Map(blockCommands([]).map((c) => [c.id, c]));
  const blocks: BlockCommand[] = [];
  for (const id of FIELD_BLOCK_IDS) {
    const entry = byId.get(id);
    if (entry) blocks.push(entry);
  }
  if (extras.onSketch) {
    const onSketch = extras.onSketch;
    blocks.push({
      id: 'sketch',
      label: i18n._(msg({ message: 'Sketch', context: 'note block' })),
      hint: i18n._(msg`Draw a sketch or diagram`),
      group: 'Math and diagrams',
      keywords: 'draw drawing excalidraw whiteboard pen hand figure graph',
      icon: PenIcon,
      run: () => onSketch(),
    });
  }
  if (extras.onPickImage) {
    const onPickImage = extras.onPickImage;
    blocks.push({
      id: 'image',
      label: i18n._(msg({ message: 'Image', context: 'note block' })),
      hint: i18n._(msg`Attach a photo or image`),
      group: 'Insert',
      keywords: 'picture photo screenshot figure upload attach',
      icon: PaperclipIcon,
      run: () => onPickImage(),
    });
  }
  // The menu shows its sections in `BLOCK_GROUPS` order; keep the list in that order too, so the
  // arrow keys walk the entries in the order they appear.
  const groupRank = (c: BlockCommand) => (BLOCK_GROUPS as readonly string[]).indexOf(c.group);
  return blocks.sort((a, b) => groupRank(a) - groupRank(b));
}

export type SlashMenuKeyAction = 'next' | 'prev' | 'pick' | 'close' | 'submit' | 'ignore' | null;

export interface SlashMenuKeyInput {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * Key handling while the "/" menu is open (IME-safe):
 * - ArrowDown / ArrowUp move selection.
 * - Plain Enter / Tab pick the highlighted command.
 * - Escape closes the menu without triggering RichField's `onCancel`.
 * - Ctrl/Cmd+Enter closes the menu and submits when `hasSubmit && !disabled` (otherwise ignored
 *   so it never accidentally runs a slash command).
 */
export function getSlashMenuKeyAction(
  event: SlashMenuKeyInput,
  options: { hasSubmit?: boolean; disabled?: boolean },
): SlashMenuKeyAction {
  if (event.isComposing === true || event.keyCode === 229) return null;
  const mod = Boolean(event.ctrlKey || event.metaKey);

  if (event.key === 'ArrowDown' && !mod && !event.altKey) return 'next';
  if (event.key === 'ArrowUp' && !mod && !event.altKey) return 'prev';
  if (event.key === 'Tab' && !mod && !event.altKey) return 'pick';
  if (event.key === 'Enter') {
    if (mod && !event.shiftKey && !event.altKey) {
      return options.hasSubmit && !options.disabled ? 'submit' : 'ignore';
    }
    if (!mod && !event.shiftKey && !event.altKey) return 'pick';
    return null;
  }
  if (event.key === 'Escape' && !mod && !event.shiftKey && !event.altKey) return 'close';
  return null;
}

interface SlashState {
  query: string;
  from: number;
  to: number;
  /** The `+` that opened it. What they look for is typed into the menu then, and not into the text. */
  button?: HTMLElement;
}

export interface UseFieldSlashMenuOptions {
  editor: Editor | null;
  enabled: boolean;
  disabled: boolean;
  onSketch?: () => void;
  onPickImage?: () => void;
  onSubmit?: () => void;
  /** Text pattern that opens the menu (default: `/`). */
  trigger?: RegExp;
  /** The menu's full list, replacing the built-in blocks (chat, and `@` mentions). */
  commands?: readonly BlockCommand[];
  /** Trims the matches to what the menu shows (keys only reach the visible entries). */
  limitResults?: (matches: BlockCommand[], query: string) => BlockCommand[];
}

export function useFieldSlashMenu({
  editor,
  enabled,
  disabled,
  onSketch,
  onPickImage,
  onSubmit,
  trigger = FIELD_SLASH_TRIGGER,
  commands: commandsOverride,
  limitResults,
}: UseFieldSlashMenuOptions) {
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  // Rebuilds the translated block labels when the UI language changes.
  const { i18n: activeI18n } = useLingui();
  const locale = activeI18n.locale;

  const slashRef = useRef(slash);
  slashRef.current = slash;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const onSketchRef = useRef(onSketch);
  onSketchRef.current = onSketch;
  const onPickImageRef = useRef(onPickImage);
  onPickImageRef.current = onPickImage;
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;

  const hasSketch = Boolean(onSketch);
  const hasPickImage = Boolean(onPickImage);

  const commands = useMemo(
    () =>
      commandsOverride
        ? [...commandsOverride]
        : buildFieldSlashCommands({
            onSketch: hasSketch ? () => onSketchRef.current?.() : undefined,
            onPickImage: hasPickImage ? () => onPickImageRef.current?.() : undefined,
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `locale` re-translates the labels
    [commandsOverride, hasSketch, hasPickImage, locale],
  );
  const triggerRef = useRef(trigger);
  triggerRef.current = trigger;

  const matchingSlash = useMemo(() => {
    if (!slash || !enabled || disabled) return [];
    const matches = filterSlashCommands(commands, slash.query);
    return limitResults ? limitResults(matches, slash.query) : matches;
  }, [commands, slash, enabled, disabled, limitResults]);
  const isSearch = Boolean(slash?.button);
  const slashOpen = Boolean(
    editor && enabled && !disabled && slash && (isSearch || matchingSlash.length > 0),
  );
  const slashOpenRef = useRef(slashOpen);
  slashOpenRef.current = slashOpen;

  const clearSlash = useCallback(() => {
    if (slashRef.current) setSlash(null);
  }, []);

  /** The text has lost the focus: to the search of the menu, or for good. */
  const leaveText = useCallback(() => {
    if (slashRef.current && !slashRef.current.button) setSlash(null);
  }, []);

  /** Back to the text, for those who came from there to the search. */
  const closeSlash = useCallback(() => {
    const wasSearch = Boolean(slashRef.current?.button);
    setSlash(null);
    if (wasSearch && editor && !editor.isDestroyed) editor.commands.focus();
  }, [editor]);

  /** Opens or closes the "/" menu from the text before the caret. */
  const syncSlash = useCallback((instance: Editor) => {
    if (!enabledRef.current || disabledRef.current || instance.isDestroyed) {
      if (slashRef.current) setSlash(null);
      return;
    }
    if (slashRef.current?.button && !instance.isFocused) return;
    const { $from, empty } = instance.state.selection;
    const parent = $from.parent;
    if (!empty || !parent.isTextblock || parent.type.name === 'codeBlock') {
      if (slashRef.current) setSlash(null);
      return;
    }
    const textBefore = parent.textBetween(0, $from.parentOffset, '\n', '\uFFFC');
    const match = matchSlashTrigger(textBefore, triggerRef.current);
    if (!match) {
      if (slashRef.current) setSlash(null);
      return;
    }
    const next: SlashState = {
      query: match.query,
      from: $from.start() + match.offset,
      to: $from.pos,
    };
    const prev = slashRef.current;
    if (prev?.query !== next.query || prev.from !== next.from) setSlashIndex(0);
    setSlash(next);
  }, []);

  /** Opens the menu at a button, with a search. What they pick goes to where the caret is. */
  const openFrom = useCallback(
    (button: HTMLElement) => {
      if (!editor || editor.isDestroyed || disabledRef.current) return;
      const { to } = editor.state.selection;
      setSlashIndex(0);
      setSlash({ query: '', from: to, to, button });
    },
    [editor],
  );

  const search = useCallback((query: string) => {
    setSlashIndex(0);
    setSlash((now) => now && { ...now, query });
  }, []);

  useEffect(() => {
    if (!enabled || disabled) setSlash(null);
  }, [enabled, disabled]);

  const slashFrom = slash?.from ?? null;
  const slashButton = slash?.button ?? null;
  const getSlashCaret = useMemo(() => {
    if (!editor || slashFrom === null || !slashOpen) return null;
    return () => (slashButton ? buttonRect(slashButton) : caretRectAt(editor, slashFrom));
  }, [editor, slashFrom, slashButton, slashOpen]);
  const slashCaret = useTrackedCaret(getSlashCaret);

  const runSlashCommand = useCallback(
    (item: BlockCommand) => {
      const range = slashRef.current;
      if (!editor || editor.isDestroyed || !range) return;
      // Delete the typed "/query" first so both block commands and host extras (Sketch / Image)
      // leave clean Markdown behind.
      editor.chain().focus().deleteRange({ from: range.from, to: range.to }).run();
      setSlash(null);
      const ctx: BlockActionContext = {
        openCitation: () => {},
        pickImage: () => onPickImageRef.current?.(),
      };
      item.run(editor, ctx);
    },
    [editor],
  );

  const handleKeyDownCapture = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!slashOpen) return;
      const action = getSlashMenuKeyAction(
        {
          key: e.key,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          isComposing: e.nativeEvent.isComposing,
          keyCode: e.keyCode,
        },
        { hasSubmit: Boolean(onSubmitRef.current), disabled: disabledRef.current },
      );
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      if (action === 'close') {
        closeSlash();
      } else if (matchingSlash.length === 0) {
        // They look for something that there is not. Nothing is picked, and nothing is sent.
      } else if (action === 'next') {
        setSlashIndex((i) => (i + 1) % matchingSlash.length);
      } else if (action === 'prev') {
        setSlashIndex((i) => (i - 1 + matchingSlash.length) % matchingSlash.length);
      } else if (action === 'pick') {
        const picked = matchingSlash[Math.min(slashIndex, matchingSlash.length - 1)];
        if (picked) runSlashCommand(picked);
      } else if (action === 'submit') {
        setSlash(null);
        onSubmitRef.current?.();
      }
    },
    [slashOpen, matchingSlash, slashIndex, runSlashCommand, closeSlash],
  );

  return {
    slash,
    slashOpen,
    slashOpenRef,
    slashCaret,
    matchingSlash,
    activeIndex: Math.min(slashIndex, Math.max(0, matchingSlash.length - 1)),
    setActiveIndex: setSlashIndex,
    syncSlash,
    openFrom,
    /** Null while what they look for is typed into the text. */
    search: isSearch ? { change: search, leave: clearSlash } : null,
    clearSlash,
    leaveText,
    closeSlash,
    runSlashCommand,
    handleKeyDownCapture,
  };
}
