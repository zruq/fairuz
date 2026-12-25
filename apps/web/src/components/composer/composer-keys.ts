export interface KeyDownLike {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export interface EditableTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

const CONTENT_EDITABLE_SELECTOR = '[contenteditable="true"], [contenteditable=""]';

/**
 * Returns true when an event target is inside a `contenteditable` editor (such as Tiptap /
 * ProseMirror). Safe to call in non-DOM test environments.
 */
export function isContentEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as EditableTargetLike;
  if (el.isContentEditable === true) return true;
  if (typeof el.closest === 'function') {
    return Boolean(el.closest(CONTENT_EDITABLE_SELECTOR));
  }
  return false;
}

/**
 * Returns true when an event target is a form control or `contenteditable` surface where
 * single-key shortcuts should not hijack typing.
 */
export function isTextInputTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as EditableTargetLike;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return true;
  return isContentEditableTarget(target);
}

/**
 * Resolves whether a paste/drop event originated inside `RichField`'s ProseMirror editor
 * (`.fairuz-field-editor`).
 */
export function isRichFieldEditorTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const candidate = target as {
    closest?: (selector: string) => unknown;
    parentElement?: { closest?: (selector: string) => unknown } | null;
  };
  if (typeof candidate.closest === 'function') {
    return Boolean(candidate.closest('.fairuz-field-editor'));
  }
  if (candidate.parentElement && typeof candidate.parentElement.closest === 'function') {
    return Boolean(candidate.parentElement.closest('.fairuz-field-editor'));
  }
  return false;
}

/**
 * Single-path routing guard for `SmartComposer`'s wrapper `onPaste`/`onDrop` handlers.
 * In `richText` mode, events already handled (`defaultPrevented`) or targeting the ProseMirror
 * editor itself are owned by `RichField` so images are never attached twice and Office-style
 * text+image pastes keep preferring text.
 */
export function shouldComposerHandleTransfer(options: {
  richText: boolean;
  defaultPrevented: boolean;
  target: unknown;
}): boolean {
  if (options.defaultPrevented) return false;
  if (options.richText && isRichFieldEditorTarget(options.target)) return false;
  return true;
}

/**
 * Pure IME-safe submit check shared across Chat (`submitOnEnter: true`) and
 * Assessments (`submitOnEnter: false`, requiring Ctrl/Cmd+Enter).
 */
export function shouldSubmitOnKeyDown(event: KeyDownLike, submitOnEnter: boolean): boolean {
  if (event.isComposing === true || event.keyCode === 229) {
    return false;
  }
  if (event.key !== 'Enter') {
    return false;
  }
  if (submitOnEnter) {
    return !event.shiftKey;
  }
  return event.ctrlKey || event.metaKey;
}
