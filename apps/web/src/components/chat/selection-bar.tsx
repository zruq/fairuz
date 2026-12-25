import { Trans, useLingui } from '@lingui/react/macro';
import type { NotePage } from '@fairuz/contracts';
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { selectedWords } from '../../lib/words-on-screen.ts';
import { PassageActionButton } from '../../plugins/passage-actions.tsx';
import { usePassageButtons } from '../../plugins/use-plugins.ts';
import { openWordsView, passageOfWords, useWordsView } from '../../plugins/words-view.ts';
import { NoteTargetItems } from '../notes/note-target-items.tsx';
import type { NoteTarget } from '../notes/use-note-targets.ts';
import { Button } from '../ui/button.tsx';
import { CheckIcon, CopyIcon, MoreIcon, QuoteIcon, SideChatIcon } from '../ui/icons.tsx';
import { fitBar, TIGHT } from '../ui/fit-bar.ts';
import { MenuPopup, MenuRoot, MenuTrigger } from '../ui/menu.tsx';
import { MARGIN, placeSelectionBar, type ReplySelection } from './use-reply-selection.ts';

/** What can be done with words of a reply: like the bar of a passage in a file. */
export function SelectionBar({
  projectId,
  selection,
  chat,
  box,
  busy,
  noteTargets,
  onQuote,
  onSideChat,
  onCopyToNote,
}: {
  projectId: string;
  selection: ReplySelection;
  /** The part of the chat it is placed in. */
  chat: RefObject<HTMLElement | null>;
  /** What stands over the end of the chat, which the bar keeps off. */
  box: RefObject<HTMLElement | null>;
  busy: boolean;
  noteTargets: readonly NoteTarget[];
  onQuote: () => void;
  onSideChat: () => void;
  /** `null` for a new page. */
  onCopyToNote: (page: NotePage | null) => void;
}) {
  const { t } = useLingui();
  const bar = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const pluginButtons = usePassageButtons().filter(({ alsoIn }) => alsoIn.includes('replies'));
  /** It is in the place of the bar, until it is closed. */
  const hasView = useWordsView((s) => s.opened !== null);

  // Again whenever the selection is read again: it moves with the text.
  useLayoutEffect(() => {
    const own = bar.current;
    const around = chat.current?.getBoundingClientRect();
    const words = window.getSelection();
    if (!own || !around) return;
    fitBar(own, around.width - MARGIN * 2);
    if (!words?.rangeCount) return;
    const bottom = box.current?.getBoundingClientRect().top ?? around.bottom;
    const at = placeSelectionBar(
      [...words.getRangeAt(0).getClientRects()],
      { left: around.left, right: around.right, top: around.top, bottom },
      { width: own.offsetWidth, height: own.offsetHeight },
    );
    setPlace(at && { left: at.left - around.left, top: at.top - around.top });
  }, [selection, chat, box, hasView, pluginButtons.length]);

  useEffect(() => {
    if (!isCopied) return;
    const timer = window.setTimeout(() => setIsCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [isCopied]);
  useEffect(() => setIsCopied(false), [selection.text]);

  if (hasView) return null;
  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label={t({ message: 'Selection', context: 'PDF selection toolbar' })}
      // The words stay selected while it is used. (Stopping the pointer would keep the menu shut.)
      onMouseDown={(e) => e.preventDefault()}
      style={place ?? { visibility: 'hidden' }}
      className={`fairuz-sheet absolute z-30 flex w-max items-center gap-0.5 p-1 ${TIGHT}`}
    >
      <Button variant="ghost" icon={<QuoteIcon size={14} />} onClick={onQuote}>
        <Trans context="verb" comment="Puts the selected words of a reply in the message box">
          Quote
        </Trans>
      </Button>
      <Button
        variant="ghost"
        icon={<SideChatIcon size={14} />}
        aria-disabled={busy || undefined}
        onClick={() => !busy && onSideChat()}
      >
        <Trans>Ask in side chat</Trans>
      </Button>
      <span className="mx-0.5 h-4 w-px bg-tint-over" aria-hidden />
      <Button
        variant="ghost"
        icon={isCopied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
        aria-label={isCopied ? t`Copied` : t`Copy`}
        title={isCopied ? t`Copied` : t`Copy`}
        onClick={() => {
          void navigator.clipboard.writeText(selection.text).then(() => setIsCopied(true));
        }}
      />
      {pluginButtons.map((button) => (
        <PassageActionButton
          key={`${button.pluginId}/${button.name}`}
          button={button}
          passageOf={() => {
            const words = selectedWords();
            return words && passageOfWords(words, projectId);
          }}
          onOpen={(view) => {
            const { x, y, width } = bar.current!.getBoundingClientRect();
            openWordsView(view, { x, y, width });
          }}
        />
      ))}
      <MenuRoot>
        <MenuTrigger
          aria-label={t`More actions`}
          title={t`More actions`}
          render={<Button variant="ghost" icon={<MoreIcon size={14} />} />}
        />
        <MenuPopup align="end" className="max-h-80 max-w-64 overflow-y-auto">
          <NoteTargetItems targets={noteTargets} onCopy={onCopyToNote} />
        </MenuPopup>
      </MenuRoot>
    </div>
  );
}
