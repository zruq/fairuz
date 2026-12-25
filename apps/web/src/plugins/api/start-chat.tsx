import type { Item } from 'fairuz';
import type { StartChatProps } from 'fairuz/next';
import { AIDS_TO_START, mentionLink } from '@fairuz/contracts';
import { useNewChat } from '../../components/chat/use-new-chat.ts';
import { useIsSecondClick } from '../../lib/double-click.ts';
import type { Plugin } from '../plugin.ts';
import { Button } from './parts.tsx';

/** What a plugin has the learner start: only a click on a button of ours sends anything. */

/** The study aid that a plugin names: its own go by their name alone, and before one of ours. */
function skillOf({ id, aids = {} }: Plugin, aid: string): string {
  if (Object.hasOwn(aids, aid)) return `${id}/${aid}`;
  if ((AIDS_TO_START as readonly string[]).includes(aid)) return aid;
  const known = [...Object.keys(aids), ...AIDS_TO_START].join(', ');
  throw new Error(`There is no aid “${aid}”. There are: ${known}.`);
}

export function StartChat({
  plugin,
  projectId,
  message,
  aid,
  ...props
}: StartChatProps & { plugin: Plugin }) {
  const { busy, start } = useNewChat();
  const isSecondClick = useIsSecondClick();
  const skillId = aid === undefined ? undefined : skillOf(plugin, aid);
  return (
    <Button
      {...props}
      busy={busy}
      onClick={() => {
        // Each click is for one chat: they use up what the learner pays for.
        if (!isSecondClick() && !busy) start(message, { projectId, skillId });
      }}
    />
  );
}

export const mentionOf = ({ id, title }: Pick<Item, 'id' | 'title'>): string =>
  mentionLink({ kind: 'plugin_item', id }, title);
