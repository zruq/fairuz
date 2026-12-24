import { isAttachmentKind } from '@fairuz/contracts';
import {
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
  mergeAttributes,
} from '@tiptap/react';
import { ComposerToken } from '../../chat/tokens/with-preview.tsx';

const labelOf = (label: unknown) => (typeof label === 'string' ? label.trim() : '');

function AttachmentView({ node, selected, deleteNode }: ReactNodeViewProps) {
  const { kind, id, itemId, text } = node.attrs;
  const label = labelOf(node.attrs.label);
  return (
    <NodeViewWrapper as="span" data-drag-handle className="cursor-default">
      {isAttachmentKind(kind) && typeof id === 'string' ? (
        <ComposerToken
          itemRef={{
            kind,
            id,
            itemId: typeof itemId === 'string' ? itemId : undefined,
            text: typeof text === 'string' ? text : undefined,
          }}
          label={label}
          selected={selected}
          onRemove={deleteNode}
        />
      ) : (
        label
      )}
    </NodeViewWrapper>
  );
}

/**
 * What goes along with a message, where it is meant in the sentence: an inline atom that
 * serializes to `[label](fairuz-attachment:<kind>/<id>)` (see `mentions.ts` in contracts).
 */
export const Attachment = Node.create({
  name: 'attachment',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      kind: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-attachment'),
        renderHTML: ({ kind }) => ({ 'data-attachment': kind }),
      },
      id: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-attachment-id'),
        renderHTML: ({ id }) => ({ 'data-attachment-id': id }),
      },
      // The question, of a quiz.
      itemId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-attachment-item'),
        renderHTML: ({ itemId }) => (itemId ? { 'data-attachment-item': itemId } : {}),
      },
      // The words, of a quote.
      text: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-attachment-text'),
        renderHTML: ({ text }) => (text ? { 'data-attachment-text': text } : {}),
      },
      label: { default: null, parseHTML: (el) => el.textContent, renderHTML: () => ({}) },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-attachment]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), labelOf(node.attrs.label)];
  },

  renderText({ node }) {
    return labelOf(node.attrs.label);
  },

  addNodeView() {
    return ReactNodeViewRenderer(AttachmentView, { as: 'span' });
  },
});
