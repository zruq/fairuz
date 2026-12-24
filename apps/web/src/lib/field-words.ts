/**
 * What is written in a field can't be tinted, so the words of a caption stand under it once more,
 * unseen and at the same places (`CaptionField`). They are read and tinted like all other text.
 */
export function fieldOver(words: Node): HTMLInputElement | null {
  const field = words.parentElement?.closest('[data-under-field]')?.nextElementSibling;
  return field instanceof HTMLInputElement ? field : null;
}

/** What is selected in such a field, in the words under it. */
export function selectedInField(field: Element | null): Range | null {
  if (!(field instanceof HTMLInputElement)) return null;
  const under = field.previousElementSibling;
  const words = under?.matches('[data-under-field]') ? under.firstChild : null;
  if (!(words instanceof Text)) return null;
  const range = document.createRange();
  range.setStart(words, field.selectionStart ?? 0);
  range.setEnd(words, field.selectionEnd ?? 0);
  return range;
}
