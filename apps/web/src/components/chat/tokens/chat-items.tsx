import { useLingui } from '@lingui/react/macro';
import {
  type Artifact,
  type AttachmentRef,
  type Crop,
  type MentionRef,
  type NotePage,
  type PluginItem,
  type PluginReport,
  quizAttachment,
  type QuizRef,
  type Resource,
  standsFor,
  type Thread,
  threadTitleFromText,
  type ThreadMessage,
} from '@fairuz/contracts';
import { createContext, type ReactNode, useContext, useMemo, useRef } from 'react';
import { usePageNames } from '../../../lib/page-names.ts';
import { usePluginItemsData } from '../../../state/plugin-items.ts';
import {
  useArtifactsData,
  useCropImageUrlBuilder,
  useDrawingImageUrlBuilder,
  useNotePagesData,
  useResourcesData,
  useThreadsData,
} from '../../../state/use-workbench-data.ts';

/** What a token in a message stands for. */
export type ItemRef = MentionRef | AttachmentRef;

/** The thing itself, as this chat knows it. */
export type ChatItem =
  | { kind: 'passage' | 'area'; crop: Crop; page: string; url: string | null }
  | { kind: 'image'; url: string | null }
  | { kind: 'quiz'; quiz: Extract<Artifact, { primitive: 'assessment' }>; ref: QuizRef }
  | { kind: 'pdf'; pdf: Resource }
  | { kind: 'plugin_item'; item: PluginItem; url: string | null }
  /** What a plugin says about one of its items. */
  /** Null for what a plugin said beside a passage of a file. */
  | { kind: 'report'; report: PluginReport; item: PluginItem | null }
  | { kind: 'note'; note: NotePage }
  | { kind: 'artifact'; artifact: Artifact }
  | { kind: 'chat'; chat: Thread }
  /** `isHere`: the reply it is from is in this chat. Else it can be from a note. */
  | { kind: 'quote'; text: string; isHere: boolean; note: NotePage | null }
  /** Deleted, or not loaded yet. */
  | { kind: 'unknown'; of: ItemRef['kind'] };

/** What a message goes out with that is only known from the message. */
export type SentWith = Pick<ThreadMessage, 'quizRef' | 'reports'> &
  /** Of one that was sent, and keeps the pictures of its passages. */
  Partial<Pick<ThreadMessage, 'id' | 'pictures' | 'workRef'>>;
export const NOTHING_SENT: SentWith = { quizRef: null, reports: [] };

interface ChatItems {
  resolve: (ref: ItemRef, sent: SentWith) => ChatItem;
  /** Opens it in the workbench; says so when it is gone. */
  open: (ref: ItemRef) => void;
}

const ChatItemsContext = createContext<ChatItems | null>(null);

export function isPassage(crop: Crop): boolean {
  return crop.captureKind !== 'crop' && Boolean(crop.extractedText.trim());
}

/** Gives the tokens in a chat's messages and message box what they stand for. */
export function ChatItemsProvider({
  projectId,
  crops,
  hasMessage,
  onOpen,
  children,
}: {
  projectId: string | undefined;
  crops: readonly Crop[];
  /** Whether a message is in this chat. */
  hasMessage?: (messageId: string) => boolean;
  onOpen: (ref: ItemRef, crop: Crop | null) => void;
  children: ReactNode;
}) {
  const { resources } = useResourcesData(projectId);
  const { items } = usePluginItemsData(projectId);
  const { notePages } = useNotePagesData(projectId);
  const { artifacts } = useArtifactsData(projectId);
  const { threads } = useThreadsData(projectId);
  const cropUrl = useCropImageUrlBuilder();
  const drawingUrl = useDrawingImageUrlBuilder();
  const pages = usePageNames();
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  const resolve = useMemo<ChatItems['resolve']>(() => {
    const byId = <T extends { id: string }>(list: readonly T[]) =>
      new Map(list.map((item) => [item.id, item]));
    const crop = byId(crops);
    const pdf = byId(resources);
    const pluginItem = byId(items);
    const note = byId(notePages);
    const artifact = byId(artifacts);
    const chat = byId(threads);
    return (ref, { quizRef, reports, id: messageId, pictures }) => {
      const unknown: ChatItem = { kind: 'unknown', of: ref.kind };
      switch (ref.kind) {
        case 'capture': {
          const known = crop.get(ref.id);
          if (!known) return unknown;
          const sentAs = pictures?.[ref.id];
          const found = sentAs === undefined ? known : { ...known, imagePath: sentAs };
          return {
            kind: isPassage(found) ? 'passage' : 'area',
            crop: found,
            page: pages.name(found.resourceId, found.pageNum),
            url: cropUrl(found, sentAs ? messageId : undefined),
          };
        }
        case 'drawing':
          return { kind: 'image', url: drawingUrl(ref.id) };
        case 'quote':
          return ref.text
            ? {
                kind: 'quote',
                text: ref.text,
                isHere: hasMessage?.(ref.id) ?? false,
                note: note.get(ref.id) ?? null,
              }
            : unknown;
        case 'quiz': {
          const quiz = artifact.get(ref.id);
          return quiz?.primitive === 'assessment' &&
            quizRef &&
            standsFor(ref, quizAttachment(quizRef))
            ? { kind: 'quiz', quiz, ref: quizRef }
            : unknown;
        }
        case 'report': {
          const report = reports.find(({ id }) => id === ref.id);
          if (!report) return unknown;
          const item = (report.itemId && pluginItem.get(report.itemId)) || null;
          return item || report.itemId === null ? { kind: 'report', report, item } : unknown;
        }
        case 'pdf': {
          const found = pdf.get(ref.id);
          return found ? { kind: 'pdf', pdf: found } : unknown;
        }
        case 'plugin_item': {
          const found = pluginItem.get(ref.id);
          if (!found) return unknown;
          const { imageDrawingId } = found;
          return {
            kind: 'plugin_item',
            item: found,
            url: imageDrawingId ? drawingUrl(imageDrawingId) : null,
          };
        }
        case 'note': {
          const found = note.get(ref.id);
          return found ? { kind: 'note', note: found } : unknown;
        }
        case 'artifact': {
          const found = artifact.get(ref.id);
          return found ? { kind: 'artifact', artifact: found } : unknown;
        }
        case 'chat': {
          const found = chat.get(ref.id);
          return found ? { kind: 'chat', chat: found } : unknown;
        }
      }
    };
  }, [
    crops,
    resources,
    items,
    notePages,
    artifacts,
    threads,
    cropUrl,
    drawingUrl,
    pages,
    hasMessage,
  ]);

  const value = useMemo<ChatItems>(
    () => ({
      resolve,
      open: (ref) =>
        onOpenRef.current(
          ref,
          ref.kind === 'capture' ? (crops.find((crop) => crop.id === ref.id) ?? null) : null,
        ),
    }),
    [resolve, crops],
  );
  return <ChatItemsContext.Provider value={value}>{children}</ChatItemsContext.Provider>;
}

/** Null outside a chat, where nothing is previewed. */
export function useChatItems(): ChatItems | null {
  return useContext(ChatItemsContext);
}

/** What a click on it opens. */
export const opens = (item: ChatItem, ref: ItemRef): ItemRef =>
  item.kind === 'report' && item.item ? { kind: 'plugin_item', id: item.item.id } : ref;

/** What a report is called: how it starts. */
export function reportName({ text }: PluginReport): string {
  const [line = ''] = text.split('\n');
  return threadTitleFromText(line) || line;
}

/** What an attachment is called in the text of a message: "p. 10", "Sketch". */
export function useAttachmentNames() {
  const { t } = useLingui();
  const pages = usePageNames();
  return useMemo(
    () => ({
      capture: (crop: Crop) => {
        const page = pages.name(crop.resourceId, crop.pageNum);
        return t({ message: `p. ${page}`, comment: 'Short page reference after a quoted passage' });
      },
      image: (kind?: 'ink' | 'attachment') =>
        kind === 'ink'
          ? t({ message: 'Sketch', context: 'attachment' })
          : t({ message: 'Image', context: 'attachment' }),
      /** One that is a formula only. */
      quote: () => t({ message: 'Quote', context: 'attachment' }),
    }),
    [t, pages],
  );
}
