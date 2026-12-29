import type { MentionRef } from '@fairuz/contracts';
import { useLingui } from '@lingui/react/macro';
import { toChat } from '../../state/to-chat.ts';
import { Button, type ButtonProps } from '../ui/button.tsx';
import { AddToChatIcon } from '../ui/icons.tsx';
import { MenuItem } from '../ui/menu.tsx';

/** What it is called, wherever something can go to a chat. */
export function useToChatName(): string {
  const { t } = useLingui();
  return t({
    message: 'Add to chat',
    comment: 'Puts something in the message box of the chat that is open. It sends nothing',
  });
}

/**
 * The same button on everything that can go to a chat, in a header right before its `⋯`. Its words are
 * in the tooltip: only a bar whose other buttons have words has them too. `title` is in their place, for
 * when only a part goes there.
 */
export function ToChatButton({
  title,
  hasWords = false,
  ...props
}: Omit<ButtonProps, 'variant' | 'icon'> & { hasWords?: boolean }) {
  const name = useToChatName();
  return (
    <Button
      {...props}
      variant="ghost"
      icon={<AddToChatIcon size={16} />}
      aria-label={hasWords ? undefined : (title ?? name)}
      title={hasWords ? title : (title ?? name)}
    >
      {hasWords ? name : null}
    </Button>
  );
}

/** The same in the menu of something in the project, which goes in by its name. */
export function ToChatRow({ item, title }: { item: MentionRef; title: string }) {
  const name = useToChatName();
  return (
    <MenuItem onClick={() => toChat({ kind: 'item', ref: item, label: title })}>
      <AddToChatIcon size={16} />
      {name}
    </MenuItem>
  );
}
