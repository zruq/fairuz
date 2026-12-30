import { useLingui } from '@lingui/react/macro';
import { ph } from '@lingui/core/macro';
import { markdownToPlainLine, type NotePage, type Thread } from '@fairuz/contracts';
import type { JSONContent } from '@tiptap/react';
import { chatDisplayTitle } from '../../lib/side-chat.ts';
import { findQuoted } from '../../lib/text-matches.ts';
import {
  useAppendNodesToNotePageMutation,
  useCreateNotePageMutation,
} from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { appendNodesToStoredNote } from '../notes/highlight-to-note.ts';
import { markdownToProseMirrorNodes } from '../notes/note-markdown.ts';

/** Named in `app.css`. */
const HIGHLIGHT = 'quoted';
const SHOWN_FOR_MS = 2_600;

/** Tints what a quote of this reply is from, for a moment. Where it is; null when it is gone. */
export function showQuoted(reply: Element, quote: string, place?: string): Range | null {
  const range = findQuoted(reply, quote, place);
  if (!range) return null;
  const highlight = new Highlight(range);
  CSS.highlights.set(HIGHLIGHT, highlight);
  // In a chat that was just opened, the text is drawn once more when the names of its pages are known.
  const redrawn = new MutationObserver(() => {
    if ([...highlight].some((shown) => !shown.collapsed)) return;
    const again = findQuoted(reply, quote, place);
    highlight.clear();
    if (again) highlight.add(again);
  });
  redrawn.observe(reply, { childList: true, subtree: true });
  window.setTimeout(() => {
    redrawn.disconnect();
    if (CSS.highlights.get(HIGHLIGHT) === highlight) CSS.highlights.delete(HIGHLIGHT);
  }, SHOWN_FOR_MS);
  return range;
}

/**
 * Copies words of a reply to a note page, or a plot in it, with the way back to their chat. A new page
 * opens; for one that is not on screen, it resolves with the page they are on now.
 */
export function useCopyFromChat(projectId: string | undefined) {
  const { t } = useLingui();
  const tabActions = useTabActions();
  const createNotePage = useCreateNotePageMutation();
  const appendToNotePage = useAppendNodesToNotePageMutation();

  async function add(
    chat: Thread,
    target: NotePage | null,
    nodesWith: (from: JSONContent) => JSONContent[],
  ): Promise<NotePage | null> {
    if (!projectId) return null;
    const name = chatDisplayTitle(chat);
    const from = { type: 'resourceMention', attrs: { kind: 'chat', id: chat.id, label: name } };
    const nodes = nodesWith({ type: 'paragraph', content: [from] });
    if (target) {
      const { notePage, insertedLive } = await appendToNotePage.mutateAsync({
        notePage: target,
        nodes,
        notice: t`Added to the note.`,
      });
      return insertedLive ? null : notePage;
    }
    const title = t({
      message: `Notes on ${ph({ title: name })}`,
      comment: 'Default title of a new note page; the title is the PDF or the chat it is made from',
    }).slice(0, 160);
    const stored = appendNodesToStoredNote(null, '', nodes);
    const created = await createNotePage.mutateAsync({ projectId, title, ...stored });
    tabActions.open({ kind: 'note', id: created.id }, { keep: true });
    return null;
  }

  return {
    copyQuote: (
      quote: string,
      chat: Thread,
      citedResourceId: string | null,
      target: NotePage | null,
    ) =>
      add(chat, target, (from) => {
        const words = markdownToProseMirrorNodes(quote, {
          defaultResourceId: citedResourceId ?? undefined,
        });
        return [{ type: 'blockquote', content: [...words, from] }];
      }),
    copyPlot: ({ drawingId, claim }: Plot, chat: Thread, target: NotePage | null) =>
      add(chat, target, (from) => {
        const words = markdownToPlainLine(claim);
        return [{ type: 'noteImage', attrs: { drawingId, alt: words, caption: words } }, from];
      }),
  };
}

/** A picture that Python drew for the learner, and what the tutor says it shows. */
export interface Plot {
  drawingId: string;
  claim: string;
}
