import { Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { fieldOver } from '../../lib/field-words.ts';

/**
 * Puts the caret right after a place in an editor, to go on writing there. After a formula or a
 * diagram it stands in the text behind it: what is typed on something selected would replace it.
 */
export function focusAfter(view: EditorView, place: Range | null): void {
  if (place && view.dom.contains(place.endContainer)) {
    const caption = fieldOver(place.endContainer);
    if (caption) {
      caption.focus({ preventScroll: true });
      caption.setSelectionRange(place.endOffset, place.endOffset);
      return;
    }
    const { doc, tr } = view.state;
    const at = doc.resolve(view.posAtDOM(place.endContainer, place.endOffset, 1));
    const selection = at.parent.inlineContent
      ? TextSelection.create(doc, at.pos)
      : (Selection.findFrom(at, 1, true) ?? Selection.findFrom(at, -1, true));
    if (selection) view.dispatch(tr.setSelection(selection));
  }
  view.focus();
}
