import { useLingui } from '@lingui/react/macro';
import type { Crop, PluginItem } from '@fairuz/contracts';
import { useEffect, useState } from 'react';
import { itemDisplayTitle } from '../../lib/default-titles.ts';
import { stripMarkdownForPreview } from '../../lib/note-text.ts';
import { iconOfItem, type ItemOnPage } from '../../state/items-about.ts';
import { ChatIcon, CommentIcon } from '../ui/icons.tsx';

/** Room each sign takes, in CSS pixels, so that those of close passages don't pile up. */
const SIGN_PX = 26;

/** The signs of a page or a part of a text, each beside its passage or right under the one before. */
export function inMarginFrom<Sign extends { y: number }>(
  height: number,
  signs: readonly Sign[],
): (Sign & { top: number })[] {
  let floor = 0;
  return signs
    .toSorted((a, b) => a.y - b.y)
    .map((sign) => {
      const top = Math.max(floor, sign.y * height - 4);
      floor = top + SIGN_PX;
      return { ...sign, top };
    });
}

/** Paper is light in both themes. */
function signLook(isOpen: boolean, onPaper: boolean): string {
  const opened = onPaper ? 'bg-[#017e99] text-white' : 'bg-chosen text-chosen-words';
  const closed = onPaper ? 'text-[#03667c] hover:bg-[#d9f0f2]' : 'text-indigo-700 hover:bg-tint';
  return `absolute right-[1%] inline-flex size-6 cursor-pointer items-center justify-center rounded-control ${isOpen ? opened : closed}`;
}

/** The same for an item of a plugin that is about the passage, such as an activity. */
export function ItemSign({
  about: { item, isShown },
  top,
  onPaper = true,
  onOpen,
}: {
  about: ItemOnPage;
  top: number;
  onPaper?: boolean;
  onOpen: (item: PluginItem) => void;
}) {
  const Icon = iconOfItem(item);
  const title = itemDisplayTitle(item);
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      aria-label={title}
      title={title}
      style={{ top }}
      className={signLook(isShown, onPaper)}
    >
      {Icon ? <Icon size={14} /> : null}
    </button>
  );
}

/** Says in the margin, as if pencilled in, that a passage beside it has a note or a chat. */
export function MarginSign({
  crop,
  note,
  top,
  isOpen,
  onPaper = true,
  onPoint,
  onOpenNote,
  onOpenChat,
}: {
  crop: Crop;
  /** Empty for a chat. */
  note: string;
  top: number;
  isOpen: boolean;
  /** Paper is light in both themes. */
  onPaper?: boolean;
  /** The passage while this is under the pointer or in focus, and then null. */
  onPoint: (cropId: string | null) => void;
  onOpenNote: (crop: Crop) => void;
  onOpenChat: (threadId: string) => void;
}) {
  const { t } = useLingui();
  const [isPointed, setIsPointed] = useState(false);
  // Also when its page goes from the screen meanwhile, of which no event tells.
  useEffect(() => {
    if (!isPointed) return;
    onPoint(crop.id);
    return () => onPoint(null);
  }, [isPointed, crop.id, onPoint]);
  return (
    <button
      type="button"
      onClick={() => {
        if (note) onOpenNote(crop);
        else if (crop.threadId) onOpenChat(crop.threadId);
      }}
      onPointerEnter={() => setIsPointed(true)}
      onPointerLeave={() => setIsPointed(false)}
      onFocus={() => setIsPointed(true)}
      onBlur={() => setIsPointed(false)}
      aria-label={note ? t`Open comment` : t`Open chat`}
      aria-description={crop.extractedText.slice(0, 80) || undefined}
      title={note ? stripMarkdownForPreview(note).slice(0, 200) : t`Open chat`}
      style={{ top }}
      className={signLook(isOpen, onPaper)}
    >
      {note ? <CommentIcon size={14} /> : <ChatIcon size={14} />}
    </button>
  );
}
