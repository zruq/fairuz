import { t as tNow } from '@lingui/core/macro';
import { type Crop, type Resource, serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import type { JSONContent } from '@tiptap/react';
import { storedNoteDoc } from './note-document.ts';
import { markdownToProseMirrorNodes } from './note-markdown.ts';

export interface HighlightToNoteInput {
  crop: Crop;
  /** Optional ProseMirror block nodes copied from the highlight's attached note page. */
  noteNodes?: JSONContent[];
  resource: Pick<Resource, 'id' | 'title'>;
  /** When the project has more than one PDF, include a short PDF title on the citation chip. */
  includeResourceTitle?: boolean;
}

function shortResourceTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed.length <= 28) return trimmed;
  return `${trimmed.slice(0, 27).trimEnd()}…`;
}

/**
 * Extracts block nodes from a stored note page detail (`content_json` if valid, otherwise its
 * derived Markdown parsed into ProseMirror nodes), dropping a lone empty starter paragraph.
 */
export function extractNoteNodes(
  detail: { content: string | null; markdown: string },
  defaultResourceId?: string,
): JSONContent[] {
  if (detail.content) {
    try {
      const parsed: unknown = JSON.parse(detail.content);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed) &&
        (parsed as Record<string, unknown>).type === 'doc' &&
        Array.isArray((parsed as Record<string, unknown>).content)
      ) {
        const blocks = (parsed as { content: JSONContent[] }).content;
        if (blocks.length === 1 && isEmptyParagraph(blocks[0])) return [];
        return blocks;
      }
    } catch {
      // Fall through to Markdown parsing.
    }
  }
  const md = detail.markdown.trim();
  if (!md) return [];
  return markdownToProseMirrorNodes(md, { defaultResourceId });
}

/**
 * Converts a PDF highlight or area crop (plus optional copied note blocks) into rich ProseMirror
 * blocks that preserve clickable `cropId`/`resourceId`/`pageNum` links back to the source page.
 */
export function buildHighlightNoteNodes({
  crop,
  noteNodes,
  resource,
  includeResourceTitle = false,
}: HighlightToNoteInput): JSONContent[] {
  const nodes: JSONContent[] = [];
  const extracted = crop.extractedText.trim();
  const citationLabel = includeResourceTitle
    ? `${shortResourceTitle(resource.title)}, p. ${crop.pageNum}`
    : `p. ${crop.pageNum}`;
  const citationNode: JSONContent = {
    type: 'pdfCitation',
    attrs: {
      resourceId: resource.id,
      pageNum: crop.pageNum,
      cropId: crop.id,
      label: citationLabel,
    },
  };

  const preferImage = crop.captureKind === 'crop' && Boolean(crop.imagePath);

  if (preferImage) {
    nodes.push({
      type: 'noteImage',
      attrs: {
        drawingId: null,
        cropId: crop.id,
        alt: extracted ? extracted.slice(0, 80) : `${resource.title}, p. ${crop.pageNum}`,
        caption: extracted ? extracted.slice(0, 240) : '',
        resourceId: resource.id,
        pageNum: crop.pageNum,
      },
    });
  } else if (crop.written) {
    nodes.push({
      type: 'blockquote',
      content: [
        ...markdownToProseMirrorNodes(crop.written, { defaultResourceId: resource.id }),
        { type: 'paragraph', content: [citationNode] },
      ],
    });
  } else if (extracted) {
    nodes.push({
      type: 'blockquote',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `${extracted} ` }, citationNode],
        },
      ],
    });
  } else if (crop.imagePath) {
    nodes.push({
      type: 'noteImage',
      attrs: {
        drawingId: null,
        cropId: crop.id,
        alt: `${resource.title}, p. ${crop.pageNum}`,
        caption: '',
        resourceId: resource.id,
        pageNum: crop.pageNum,
      },
    });
  } else {
    nodes.push({
      type: 'paragraph',
      content: [citationNode],
    });
  }

  if (noteNodes && noteNodes.length > 0) {
    nodes.push(...noteNodes);
  }

  return nodes;
}

function isEmptyParagraph(node: JSONContent | undefined): boolean {
  if (!node || node.type !== 'paragraph') return false;
  if (!node.content || node.content.length === 0) return true;
  return node.content.every(
    (child) => child.type === 'text' && (!child.text || child.text.trim().length === 0),
  );
}

/**
 * Parses an existing stored note page and appends `nodes`, returning serialized ProseMirror JSON
 * and derived Markdown ready for `notePages.update` or `notePages.create`.
 */
export function appendNodesToStoredNote(
  existingContent: string | null,
  existingMarkdown: string,
  nodes: JSONContent[],
): { content: string; markdown: string } {
  const doc = storedNoteDoc(existingContent, existingMarkdown);
  if (!doc) throw new Error(tNow`This note can’t be read, so nothing was added to it.`);

  const prevBlocks = Array.isArray(doc.content) ? [...doc.content] : [];
  // Don't leave a stray empty starter paragraph above the first inserted highlight.
  const baseBlocks = prevBlocks.length === 1 && isEmptyParagraph(prevBlocks[0]) ? [] : prevBlocks;
  const nextDoc: JSONContent = {
    type: 'doc',
    content: [...baseBlocks, ...nodes],
  };

  return {
    content: JSON.stringify(nextDoc),
    markdown: serializeProseMirrorToMarkdown(nextDoc),
  };
}
