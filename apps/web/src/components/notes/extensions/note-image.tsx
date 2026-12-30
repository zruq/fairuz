import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
  mergeAttributes,
} from '@tiptap/react';
import { PAPER } from '../../chat/tokens/cutting.tsx';
import { TrashIcon } from '../../ui/icons.tsx';
import { usePageNames } from '../../../lib/page-names.ts';
import { CaptionField } from './caption-field.tsx';
import { useNoteEditorCallbacks } from './note-editor-context.tsx';
import { Button } from '../../ui/button.tsx';

export function NoteImageView({
  node,
  updateAttributes,
  deleteNode,
  selected,
}: ReactNodeViewProps) {
  const { t } = useLingui();
  const { resolveDrawingUrl, resolveCropUrl, onJumpToPage, defaultResourceId } =
    useNoteEditorCallbacks();
  const pages = usePageNames();
  const drawingId =
    typeof node.attrs.drawingId === 'string' && node.attrs.drawingId ? node.attrs.drawingId : null;
  const cropId =
    typeof node.attrs.cropId === 'string' && node.attrs.cropId ? node.attrs.cropId : null;
  const alt =
    typeof node.attrs.alt === 'string'
      ? node.attrs.alt
      : t({ message: 'image', context: 'alt text' });
  const caption = typeof node.attrs.caption === 'string' ? node.attrs.caption : '';
  const resourceId =
    typeof node.attrs.resourceId === 'string' && node.attrs.resourceId
      ? node.attrs.resourceId
      : null;
  const pageNum = typeof node.attrs.pageNum === 'number' ? node.attrs.pageNum : null;

  const src = drawingId ? resolveDrawingUrl(drawingId) : cropId ? resolveCropUrl(cropId) : null;

  return (
    <NodeViewWrapper
      as="figure"
      contentEditable={false}
      className={`group relative my-3 overflow-hidden rounded-lg border bg-white p-2 ${
        selected ? 'border-nuqta ring-1 ring-nuqta' : 'border-stone-200'
      }`}
    >
      <Button
        variant="ghost"
        icon={<TrashIcon size={12} />}
        onClick={deleteNode}
        aria-label={t`Remove image`}
        title={t`Remove image`}
        className="is-floating absolute end-2 top-2 size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      />

      {src ? (
        <img
          src={src}
          alt={alt}
          className={`${PAPER} mx-auto max-h-96 max-w-full rounded object-contain`}
        />
      ) : (
        <div className="flex h-24 items-center justify-center rounded bg-stone-50 text-xs text-stone-500">
          <Trans>Image unavailable</Trans>
        </div>
      )}

      <figcaption className="mt-1.5 flex items-center gap-2">
        <CaptionField
          value={caption}
          label={t`Image caption`}
          onChange={(next) => updateAttributes({ caption: next })}
        />
        {pageNum !== null ? (
          <button
            type="button"
            onClick={() => onJumpToPage?.(pageNum, resourceId, cropId)}
            className="fairuz-citation-btn shrink-0"
          >
            {t({
              message: `p. ${ph({ page: pages.name(resourceId ?? defaultResourceId, pageNum) })}`,
              comment: 'Page citation chip in a note',
            })}
          </button>
        ) : null}
      </figcaption>
    </NodeViewWrapper>
  );
}

/**
 * Stores only durable `drawingId` / `cropId` identifiers in ProseMirror JSON — authenticated
 * localhost image URLs are resolved live at render time.
 */
export const NoteImage = Node.create({
  name: 'noteImage',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      drawingId: { default: null },
      cropId: { default: null },
      alt: { default: 'image' },
      caption: { default: '' },
      resourceId: { default: null },
      pageNum: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-note-image]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['figure', mergeAttributes(HTMLAttributes, { 'data-note-image': 'true' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(NoteImageView);
  },
});
