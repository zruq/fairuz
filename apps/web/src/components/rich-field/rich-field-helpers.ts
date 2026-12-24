import { citedTextInAddress } from '@fairuz/contracts';
import { shouldSubmitOnKeyDown, type KeyDownLike } from '../composer/composer-keys.ts';
import { extractImageFileFromDataTransfer } from '../composer/image-utils.ts';

export const DEFAULT_RICH_FIELD_MIN_ROWS = 2;
export const DEFAULT_RICH_FIELD_MAX_HEIGHT_CLASS = 'max-h-60';

export type RichFieldVariant = 'ui' | 'prose';

/** Line heights of `.fairuz-field-editor` (UI sans) and `.fairuz-field-prose` (reading serif). */
const FIELD_LINE_HEIGHT_EM: Record<RichFieldVariant, number> = { ui: 1.625, prose: 1.7 };

/** Class that sets the field's typeface: the reading serif for `prose`, none for the UI sans. */
export function fieldVariantClass(variant: RichFieldVariant): string {
  return variant === 'prose' ? 'fairuz-field-prose' : '';
}

/** Computes CSS `min-height` matching approximately `minRows` lines of field text. */
export function minRowsToMinHeight(
  minRows: number | undefined,
  variant: RichFieldVariant = 'ui',
): string {
  const raw = minRows ?? DEFAULT_RICH_FIELD_MIN_ROWS;
  const rows = Number.isFinite(raw) ? Math.max(1, raw) : DEFAULT_RICH_FIELD_MIN_ROWS;
  return `calc(${rows} * ${FIELD_LINE_HEIGHT_EM[variant]}em)`;
}

export type RichFieldKeyAction = 'submit' | 'cancel' | null;

export interface RichFieldKeyOptions {
  disabled?: boolean;
  linkEditing?: boolean;
  hasSubmit?: boolean;
  hasCancel?: boolean;
  /** Plain Enter sends too (chat), not only Ctrl/Cmd+Enter. */
  enterSubmits?: boolean;
}

/**
 * IME-safe key decision for `RichField`:
 * - Mod-Enter (Ctrl/Cmd+Enter) submits when enabled and not composing; with `enterSubmits`,
 *   plain Enter does too (Shift+Enter never does).
 * - Escape cancels when no bubble-menu link field is open and not composing.
 */
export function getRichFieldKeyAction(
  event: KeyDownLike & { altKey?: boolean },
  options: RichFieldKeyOptions,
): RichFieldKeyAction {
  if (event.isComposing === true || event.keyCode === 229) {
    return null;
  }
  if (
    options.hasSubmit &&
    !options.disabled &&
    !options.linkEditing &&
    shouldSubmitOnKeyDown(event, options.enterSubmits ?? false)
  ) {
    return 'submit';
  }
  if (
    options.hasCancel &&
    !options.linkEditing &&
    event.key === 'Escape' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey
  ) {
    return 'cancel';
  }
  return null;
}

/**
 * Extracts a pasted or dropped image file from clipboard/drag data.
 * For paste, prefers plain text when present (Office apps attach a PNG preview alongside text).
 */
export function extractRichFieldImage(
  dataTransfer: Pick<DataTransfer, 'items' | 'files' | 'getData'> | null | undefined,
  options: { preferText: boolean },
): File | null {
  if (!dataTransfer) return null;
  if (options.preferText && dataTransfer.getData('text/plain').trim().length > 0) {
    return null;
  }
  return extractImageFileFromDataTransfer(dataTransfer.items, dataTransfer.files);
}

/** Resolves `toolbar` prop (`boolean | 'top' | 'bottom'`) to its placement, or `null` when hidden. */
export function resolveToolbarPlacement(
  toolbar: boolean | 'top' | 'bottom' | undefined,
): 'top' | 'bottom' | null {
  if (!toolbar) return null;
  return toolbar === 'bottom' ? 'bottom' : 'top';
}

/** Returns true when an incoming controlled Markdown value differs from the last emitted value. */
export function isExternalMarkdownUpdate(nextValue: string, lastEmitted: string): boolean {
  return nextValue !== lastEmitted;
}

const MARKDOWN_BLOCK_LINE =
  /^\s{0,3}(?:[-*+]\s|\d{1,3}[.)]\s|#{1,6}\s|>\s?|```|~~~|\$\$|\|.*\|\s*$)/u;
const MARKDOWN_INLINE =
  /\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|\\\(|\\\[|(?:^|[^\\$\w])\$[^\s$][^$\n]*\$(?!\w)/u;

/**
 * Whether plain pasted text reads as Markdown (lists, headings, quotes, fences, tables, math,
 * bold, code or links), so the field can paste it formatted instead of as literal characters.
 */
export function looksLikeMarkdown(text: string): boolean {
  if (!text.trim()) return false;
  if (text.split('\n').some((line) => MARKDOWN_BLOCK_LINE.test(line))) return true;
  return MARKDOWN_INLINE.test(citedTextInAddress(text));
}
