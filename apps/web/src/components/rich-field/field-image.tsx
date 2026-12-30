import { NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from '@tiptap/react';
import { isSketch } from '@fairuz/contracts';
import { useContext } from 'react';
import { NoteImage, NoteImageView } from '../notes/extensions/note-image.tsx';
import { PictureView } from './picture-view.ts';

const textOf = (value: unknown) => (typeof value === 'string' && value) || null;

function FieldImageView(props: ReactNodeViewProps) {
  const view = useContext(PictureView);
  if (!view) return <NoteImageView {...props} />;
  const { attrs } = props.node;
  const sketchId = textOf(attrs.sketchId);
  return (
    <NodeViewWrapper contentEditable={false} className="field-picture">
      {view({
        drawingId: textOf(attrs.drawingId),
        sketchId,
        isSketch: isSketch(sketchId, textOf(attrs.alt)),
        isSelected: props.selected,
        remove: props.deleteNode,
      })}
    </NodeViewWrapper>
  );
}

const isIn = (target: EventTarget | Node | null, selector: string) =>
  Boolean(
    (target instanceof Element ? target : (target as Node)?.parentElement)?.closest(selector),
  );

/** A picture in the text of a field. In an answer it can be a sketch, which is drawn right there. */
export const FieldImage = NoteImage.extend({
  addAttributes() {
    return { ...this.parent?.(), sketchId: { default: null } };
  },
  addNodeView() {
    const make = ReactNodeViewRenderer(FieldImageView);
    return (props) => {
      const view = make(props);
      const stopEvent = view.stopEvent?.bind(view);
      const ignoreMutation = view.ignoreMutation?.bind(view);
      // A canvas has all the keys and presses there are on it, and so do the buttons on a picture. Tiptap
      // looks only at what was pressed itself, which can be the picture in a button.
      view.stopEvent = (event) =>
        isIn(event.target, '.answer-canvas, .answer-picture button') ||
        (stopEvent?.(event) ?? false);
      view.ignoreMutation = (mutation) =>
        isIn(mutation.target, '.answer-canvas') || (ignoreMutation?.(mutation) ?? false);
      return view;
    };
  },
});
