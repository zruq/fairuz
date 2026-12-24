import { useLingui } from '@lingui/react/macro';
import { isMentionKind } from '@fairuz/contracts';
import {
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
  mergeAttributes,
} from '@tiptap/react';
import { MENTION_KIND_LABELS } from '../../../lib/labels.ts';
import { clickedLink, pressLink, pressStarts } from '../../../lib/text-link.ts';
import { useNoteEditorCallbacks } from './note-editor-context.tsx';
import { withLinks } from './with-links.ts';
import { ComposerToken, useInMessageBox } from '../../chat/tokens/with-preview.tsx';

function ResourceMentionView({ node, selected, deleteNode }: ReactNodeViewProps) {
  const { t } = useLingui();
  const inMessageBox = useInMessageBox();
  const { onOpenMention } = useNoteEditorCallbacks();
  const kind = isMentionKind(node.attrs.kind) ? node.attrs.kind : null;
  const kindLabel = kind ? t(MENTION_KIND_LABELS[kind]) : null;
  const label =
    typeof node.attrs.label === 'string' && node.attrs.label.trim()
      ? node.attrs.label.trim()
      : (kindLabel ?? t({ message: 'Item', context: 'mention with no name' }));
  const id: unknown = node.attrs.id;
  if (inMessageBox && kind && typeof id === 'string') {
    return (
      <NodeViewWrapper as="span" data-drag-handle className="cursor-default">
        <ComposerToken
          itemRef={{ kind, id }}
          label={label}
          selected={selected}
          onRemove={deleteNode}
        />
      </NodeViewWrapper>
    );
  }
  const title = kindLabel
    ? t({
        message: `${kindLabel}: ${label}`,
        comment: 'Mention chip tooltip: the kind of item, then its name, e.g. “PDF: Calculus”',
      })
    : label;
  if (onOpenMention && kind && typeof id === 'string') {
    return (
      <NodeViewWrapper as="span" data-words="">
        <span
          role="link"
          tabIndex={0}
          dir="auto"
          title={title}
          data-kind={kind}
          data-selected={selected || undefined}
          onKeyDown={pressLink}
          onMouseDown={pressStarts}
          onClick={(event) => {
            if (clickedLink(event)) onOpenMention({ kind, id });
          }}
          className="fairuz-link"
        >
          {label}
        </span>
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper
      as="span"
      data-words=""
      dir="auto"
      title={title}
      data-kind={kind ?? undefined}
      data-selected={selected || undefined}
      className="data-selected:bg-chosen-wide"
    >
      {label}
    </NodeViewWrapper>
  );
}

/**
 * An `@` mention of a project item (PDF, note, saved item or item of a plugin), a link in a note and a
 * token with a preview in a message: an inline atom that
 * serializes to `[label](fairuz-ref:<kind>/<id>)` (see `mentions.ts` in contracts).
 */
export const ResourceMention = Node.create({
  name: 'resourceMention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      kind: { default: null },
      id: { default: null },
      label: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-resource-mention]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-resource-mention': 'true' })];
  },

  renderText({ node }) {
    return typeof node.attrs.label === 'string' ? node.attrs.label : '';
  },

  addNodeView() {
    return withLinks(ReactNodeViewRenderer(ResourceMentionView, { as: 'span' }));
  },
});
