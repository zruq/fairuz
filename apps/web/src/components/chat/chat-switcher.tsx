import { Popover } from '@base-ui/react/popover';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Thread } from '@fairuz/contracts';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { filterChats, moveSwitcherIndex } from '../../lib/chat-switcher.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { chatDisplayTitle } from '../../lib/side-chat.ts';
import { ChevronDownIcon, ComposeIcon, PinIcon, SideChatIcon } from '../ui/icons.tsx';

/**
 * The chat name in the pane header, opening a searchable list of the project's chats. Typing
 * filters; ↑/↓ (and PageUp/PageDown, Home/End) move through the chats and "New chat" while the
 * caret stays in the search field; Enter opens the highlighted one; Escape closes.
 */
export function ChatSwitcher({
  chats,
  currentId,
  label,
  pinned,
  isQuiet,
  disabled,
  onSelect,
  onNewChat,
  onRename,
}: {
  /** Chats to offer (already filtered to the ones that belong in lists). */
  chats: readonly Thread[];
  currentId: string | undefined;
  /** What the header shows: the chat's name, "New chat" or "Tutor". */
  label: ReactNode;
  pinned: boolean;
  /** They are in another chat, which is in a tab. */
  isQuiet: boolean;
  disabled: boolean;
  onSelect: (thread: Thread) => void;
  onNewChat: () => void;
  /** Double-click on the name renames the chat. */
  onRename?: () => void;
}) {
  const { t } = useLingui();
  const pages = usePageNames();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const matches = useMemo(() => filterChats(chats, query), [chats, query]);
  // The rows the keys walk: every matching chat, then "New chat".
  const rowCount = matches.length + 1;
  const newChatIndex = matches.length;
  const optionId = (index: number) => `${listId}-option-${index}`;

  // Opening starts on the chat on screen; typing starts on the best match.
  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const current = filterChats(chats, '').findIndex((t) => t.id === currentId);
    setActiveIndex(current >= 0 ? current : 0);
    // Only when the popup opens: later list updates must not move the highlight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`#${CSS.escape(optionId(activeIndex))}`)
      ?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, open]);

  const choose = (index: number) => {
    setOpen(false);
    if (index === newChatIndex) onNewChat();
    else {
      const thread = matches[index];
      if (thread) onSelect(thread);
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        disabled={disabled}
        onDoubleClick={onRename}
        title={onRename ? t`Switch chat (double-click to rename)` : t`Switch chat`}
        className="flex max-w-full cursor-pointer items-center gap-1 rounded-control px-1.5 py-1 text-start text-sm font-semibold text-stone-900 hover:bg-tint hover:text-tint-words disabled:cursor-default disabled:text-off-words data-popup-open:bg-tint"
      >
        {pinned ? <PinIcon size={12} className="shrink-0 text-tool" /> : null}
        <span className={`truncate ${isQuiet ? 'font-normal text-stone-500' : ''}`} dir="auto">
          {label}
        </span>
        <ChevronDownIcon size={12} className="shrink-0 text-tool" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-50 outline-none"
        >
          <Popover.Popup
            initialFocus={inputRef}
            className="w-[min(18rem,calc(100vw-1rem))] origin-(--transform-origin) fairuz-sheet fairuz-menu transition-[scale,opacity] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none"
          >
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={optionId(activeIndex)}
              aria-autocomplete="list"
              aria-label={t`Search chats`}
              placeholder={t`Search chats…`}
              dir="auto"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  choose(Math.min(activeIndex, rowCount - 1));
                  return;
                }
                const next = moveSwitcherIndex(e.key, activeIndex, rowCount, query === '');
                if (next === null) return;
                e.preventDefault();
                setActiveIndex(next);
              }}
              className="fairuz-field mb-1.5 w-full px-2.75"
            />
            <div
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={t`Chats`}
              className="max-h-80 overflow-y-auto overscroll-contain"
            >
              {matches.length === 0 ? (
                <p className="px-2 py-2 text-center text-xs text-stone-500">
                  <Trans>No matching chats</Trans>
                </p>
              ) : (
                matches.map((thread, index) => (
                  <SwitcherRow
                    key={thread.id}
                    id={optionId(index)}
                    active={index === activeIndex}
                    current={thread.id === currentId}
                    onHover={() => setActiveIndex(index)}
                    onPick={() => choose(index)}
                  >
                    {thread.pinned ? (
                      <PinIcon
                        size={12}
                        role="img"
                        aria-hidden={false}
                        aria-label={t({
                          message: 'Pinned:',
                          comment: 'Read by screen readers before a pinned chat’s name',
                        })}
                      />
                    ) : null}
                    {thread.parentMessageId ? (
                      <SideChatIcon
                        size={12}
                        role="img"
                        aria-hidden={false}
                        aria-label={t({
                          message: 'Side chat:',
                          comment: 'Read by screen readers before a side chat’s name',
                        })}
                      />
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <bdi className="fairuz-title-line">{chatDisplayTitle(thread)}</bdi>
                    </span>
                    {thread.scope === 'anchor' && thread.pageNum ? (
                      <span className="fairuz-citation-btn shrink-0">
                        {t({
                          message: `p. ${ph({ page: pages.name(thread.resourceId, thread.pageNum) })}`,
                          comment: 'Short page reference: the PDF page a chat is about',
                        })}
                      </span>
                    ) : null}
                  </SwitcherRow>
                ))
              )}
              <div className="mt-1.75 border-t border-stone-200 pt-1.75">
                <SwitcherRow
                  id={optionId(newChatIndex)}
                  active={activeIndex === newChatIndex}
                  current={false}
                  onHover={() => setActiveIndex(newChatIndex)}
                  onPick={() => choose(newChatIndex)}
                >
                  <ComposeIcon size={16} />
                  <span className="font-medium">
                    <Trans>New chat</Trans>
                  </span>
                </SwitcherRow>
              </div>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function SwitcherRow({
  id,
  active,
  current,
  onHover,
  onPick,
  children,
}: {
  id: string;
  active: boolean;
  current: boolean;
  onHover: () => void;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      aria-current={current ? 'true' : undefined}
      // Keep focus (and the caret) in the search field.
      onMouseDown={(e) => e.preventDefault()}
      onMouseMove={() => {
        if (!active) onHover();
      }}
      onClick={onPick}
      data-highlighted={active || undefined}
      className="fairuz-row"
    >
      {children}
    </div>
  );
}
