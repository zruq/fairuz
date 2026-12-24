import { citedPassage } from '@fairuz/contracts';
import { useLingui } from '@lingui/react/macro';
import {
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
  mergeAttributes,
} from '@tiptap/react';
import { usePageNames } from '../../../lib/page-names.ts';
import { renderCitedPlace } from '../../../lib/rich-text.ts';
import { clickedLink, pressLink, pressStarts } from '../../../lib/text-link.ts';
import { useReaderFocus } from '../../../state/reader-focus.ts';
import { useNoteEditorCallbacks } from './note-editor-context.tsx';
import { withLinks } from './with-links.ts';

function PdfCitationView({ node, selected }: ReactNodeViewProps) {
  const { t } = useLingui();
  const { onJumpToPage, defaultResourceId } = useNoteEditorCallbacks();
  const pageNum = typeof node.attrs.pageNum === 'number' ? node.attrs.pageNum : 1;
  const resourceId =
    typeof node.attrs.resourceId === 'string' && node.attrs.resourceId
      ? node.attrs.resourceId
      : (defaultResourceId ?? null);
  const cropId =
    typeof node.attrs.cropId === 'string' && node.attrs.cropId ? node.attrs.cropId : null;
  const passage = typeof node.attrs.passage === 'string' ? node.attrs.passage : '';
  const pages = usePageNames();
  const page = pages.name(resourceId, pageNum);
  const label = typeof node.attrs.label === 'string' ? node.attrs.label.trim() : '';
  const words = label ? (
    <span dangerouslySetInnerHTML={{ __html: renderCitedPlace(label, page) }} />
  ) : (
    <bdi className="whitespace-nowrap">
      {t({ message: `p. ${page}`, comment: 'Page citation chip in a note' })}
    </bdi>
  );

  // A link the tutor wrote can name a PDF that is not in the project: nothing to open.
  if (resourceId && !pages.isPdf(resourceId)) {
    return (
      <NodeViewWrapper as="span" data-words="" className="inline">
        {words}
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper as="span" data-words="" className="inline">
      <span
        role="link"
        tabIndex={0}
        onKeyDown={pressLink}
        onMouseDown={pressStarts}
        onClick={(e) => {
          e.preventDefault();
          if (!onJumpToPage || !clickedLink(e)) return;
          onJumpToPage(pageNum, resourceId, cropId);
          if (resourceId && !cropId) {
            useReaderFocus.getState().showSource(resourceId, pageNum, citedPassage(passage));
          }
        }}
        title={t`Go to page ${page}`}
        data-selected={selected || undefined}
        className="fairuz-link"
      >
        {words}
      </span>
    </NodeViewWrapper>
  );
}

export const PdfCitation = Node.create({
  name: 'pdfCitation',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      resourceId: { default: null },
      pageNum: { default: 1 },
      cropId: { default: null },
      label: { default: null },
      passage: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-pdf-citation]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-pdf-citation': 'true' })];
  },

  addNodeView() {
    return withLinks(ReactNodeViewRenderer(PdfCitationView));
  },
});
