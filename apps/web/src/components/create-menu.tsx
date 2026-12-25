import { Trans, useLingui } from '@lingui/react/macro';
import type { ReactNode } from 'react';
import { useNewItem } from '../plugins/items/use-item-actions.ts';
import { useItemKinds } from '../plugins/use-plugins.ts';
import { useCreateNotePageMutation } from '../state/use-workbench-data.ts';
import { useTabActions } from '../state/use-workbench-tabs.ts';
import { ChatIcon, FileIcon, NoteIcon } from './ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuSeparator } from './ui/menu.tsx';
import { useWorkbenchDialogs } from './workbench-dialogs-context.tsx';

/** Things to start in a project. */
function useCreateActions(projectId: string | undefined) {
  const { t } = useLingui();
  const actions = useTabActions();
  const newItem = useNewItem(projectId);
  const kinds = useItemKinds();
  const createNotePage = useCreateNotePageMutation();
  const { openAddFiles } = useWorkbenchDialogs();
  const busy = newItem.isCreating || createNotePage.isPending;

  return {
    busy,
    newChat: actions.newChat,
    addFiles: () => openAddFiles(),
    /** One for each kind of item of the plugins that are on. */
    newItems: kinds.map(({ pluginId, kind, is }) => ({
      key: `${pluginId}/${kind}`,
      label: t(is.create),
      Icon: is.icon,
      run: () => void newItem.create({ pluginId, kind }),
    })),
    async newNotes() {
      if (!projectId) return;
      const created = await createNotePage.mutateAsync({ projectId });
      actions.open({ kind: 'note', id: created.id }, { keep: true });
    },
  };
}

/** The menu of what can be started, behind the trigger that is given. */
export function CreateMenu({
  projectId,
  trigger,
}: {
  projectId: string | undefined;
  /** A `MenuTrigger`. */
  trigger: ReactNode;
}) {
  const create = useCreateActions(projectId);
  return (
    <MenuRoot>
      {trigger}
      <MenuPopup>
        <MenuItem onClick={create.newChat}>
          <ChatIcon size={14} />
          <Trans>New chat</Trans>
        </MenuItem>
        <MenuItem disabled={create.busy} onClick={() => void create.newNotes()}>
          <NoteIcon size={14} />
          <Trans>New note</Trans>
        </MenuItem>
        {create.newItems.map(({ key, label, Icon, run }) => (
          <MenuItem key={key} disabled={create.busy} onClick={run}>
            <Icon size={14} />
            {label}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onClick={create.addFiles}>
          <FileIcon size={14} />
          <Trans>Add files…</Trans>
        </MenuItem>
      </MenuPopup>
    </MenuRoot>
  );
}
