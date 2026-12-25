import type { PluginItem, PluginItemType } from '@fairuz/contracts';
import { useNewChat } from '../../components/chat/use-new-chat.ts';
import { i18n } from '../../i18n/i18n.ts';
import { useIsSecondClick } from '../../lib/double-click.ts';
import {
  useCopyPluginItemMutation,
  useCreatePluginItemMutation,
} from '../../state/plugin-items.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { itemKind } from '../plugins.ts';
import type { ItemSaver } from './item-saver.ts';

/** Makes an item and opens it in a tab, or asks the tutor for one in a new chat. */
export function useNewItem(projectId: string | undefined) {
  const { open } = useTabActions();
  const createItem = useCreatePluginItemMutation();
  const newChat = useNewChat();
  const isSecondClick = useIsSecondClick();
  return {
    isCreating: createItem.isPending || newChat.busy,
    create: async ({ pluginId, kind }: PluginItemType) => {
      const is = itemKind({ pluginId, kind });
      if (!projectId || !is) return;
      if (isSecondClick()) return;
      if (is.askForNew) {
        const { message, skillId } = is.askForNew;
        newChat.start(i18n._(message), { projectId, skillId });
        return;
      }
      const title = is.defaultTitle;
      const input = { pluginId, kind, projectId, title, numbered: true };
      const item = await createItem.mutateAsync(input).catch(() => null);
      if (item) open({ kind: 'plugin_item', id: item.id }, { keep: true });
    },
  };
}

/** Copies an item in a note into the sidebar, and opens the copy in a tab. */
export function useCopyToSidebar() {
  const { open } = useTabActions();
  const copyItem = useCopyPluginItemMutation();
  return {
    isPending: copyItem.isPending,
    /** Rejects when it could not be copied. `saver` has it open, with changes maybe. */
    copy: async (item: PluginItem, saver?: ItemSaver) => {
      const kind = itemKind(item);
      if (!kind) return;
      await saver?.save();
      // The name it had only because nothing said what it shows means nothing in the sidebar.
      const hasOwnName = item.title !== kind.inNote?.defaultTitle;
      const copy = await copyItem.mutateAsync({
        itemId: item.id,
        title: hasOwnName ? item.title : kind.defaultTitle,
        numbered: !hasOwnName,
      });
      open({ kind: 'plugin_item', id: copy.id }, { keep: true });
    },
  };
}
