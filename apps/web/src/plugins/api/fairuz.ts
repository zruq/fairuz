import type * as api from 'fairuz';
import { foldForFind, type PluginItem } from '@fairuz/contracts';
import { useMemo } from 'react';
import { TextLink } from '../../components/ui/text-link.tsx';
import { useThemeStore } from '../../lib/theme.ts';
import { useProjectsData } from '../../state/use-workbench-data.ts';
import { getProjectTabs, keepTab, tabKey, useWorkbenchTabs } from '../../state/workbench-tabs.ts';
import { pluginAddress } from '../added/plugin-address.ts';
import { changeItemOfLearner } from '../items/change-item.ts';
import { itemForPlugin } from '../items/item-content.ts';
import { changeOwnDataOfLearner, getOwnData, useOwnData } from '../items/own-data.ts';
import type { ItemChange, ItemData } from '../plugin.ts';
import { startedPlugin } from './started-plugin.ts';
import { checkPassages, getFiles, useContents, useFiles } from './files.ts';
import { closePage, openFile, openItem, openPage, openProject } from './going.ts';
import {
  getItems,
  getItemsWithData,
  getItemWithData,
  useItems,
  useItemsWithData,
} from './items.ts';
import { PageLink, pageLinkMarkdown } from './page-link.tsx';
import { Button, Dialog, Icon, Menu, Select, Tabs, TextField } from './parts.tsx';
import { Markdown } from './markdown.tsx';
import { savedFor } from './saving.ts';
import { theApp } from './the-app.ts';
import { getWords, nameKeys, useWords } from './words.ts';

function useProjects(): readonly api.Project[] {
  const { projects } = useProjectsData();
  return useMemo(() => projects.map(({ id, name }) => ({ id, name })), [projects]);
}

/** What they changed is not only open in passing any more, as with `onChange` of a view. */
function keepOpen({ id, projectId }: PluginItem): void {
  if (!projectId || !getProjectTabs(projectId)) return;
  const key = tabKey({ kind: 'plugin_item', id });
  useWorkbenchTabs.getState().update(projectId, (tabs) => keepTab(tabs, key));
}

/**
 * All that the code of one plugin gets with `import { … } from 'fairuz'`. `plugins/fairuz.d.ts`
 * says what each of these does, and has the types of what is saved: core takes a plugin's word for
 * them, which is why they are only named here.
 */
export function fairuzFor(pluginId: string): typeof api {
  const plugin = () => startedPlugin(pluginId);
  return {
    definePlugin: (code) => code,

    useProjects,
    useFiles,
    getFiles,
    useContents,
    useItems: (filter) => useItems(plugin(), filter),
    useItemsWithData: <Data extends object = ItemData>(filter?: api.ItemFilter) =>
      useItemsWithData(plugin(), filter) as readonly api.ItemWithData<Data>[],
    getItems: async (filter) => getItems(plugin(), filter),
    getItemsWithData: async <Data extends object = ItemData>(filter?: api.ItemFilter) =>
      (await getItemsWithData(plugin(), filter)) as readonly api.ItemWithData<Data>[],
    getItemWithData: async <Data extends object = ItemData>(itemId: string) =>
      (await getItemWithData(plugin(), itemId)) as api.ItemWithData<Data> | null,
    changeItem: (target, change) =>
      savedFor(pluginId, async () => {
        const { queryClient } = theApp();
        const item = await changeItemOfLearner(queryClient, plugin(), target, change as ItemChange);
        keepOpen(item);
        return itemForPlugin(item);
      }),

    useOwnData: <Data extends object = ItemData>() =>
      useOwnData(plugin()) as Data | null | undefined,
    getOwnData: async <Data extends object = ItemData>() =>
      (await getOwnData(plugin())) as Data | null,
    changeOwnData: (change) =>
      savedFor(pluginId, async () =>
        changeOwnDataOfLearner(theApp().queryClient, plugin(), change as ItemChange),
      ),

    openItem,
    openFile,
    checkPassages,
    openProject,
    openPage: () => openPage(pluginId),
    closePage,
    fileUrl: (file) => pluginAddress(pluginId, file),

    useTheme: () => useThemeStore((s) => s.resolved),
    useWords,
    getWords,
    foldText: foldForFind,
    nameKeys,

    Button,
    TextField,
    Dialog,
    Menu,
    Tabs,
    Select,
    Markdown,
    TextLink,
    PageLink,
    pageLinkMarkdown,
    Icon,
  };
}
