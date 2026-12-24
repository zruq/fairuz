import { ContextMenu } from '@base-ui/react/context-menu';
import type { ReactElement, ReactNode } from 'react';
import { Button } from './button.tsx';
import { MoreIcon, RenameIcon, TrashIcon } from './icons.tsx';
import {
  ContextMenuPopup,
  MenuItem,
  MenuPopup,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from './menu.tsx';

interface ItemMenuProps {
  /** Null while the server can't be reached. */
  onRename: (() => void) | null;
  onDelete: (() => void) | null;
  renameLabel: ReactNode;
  deleteLabel: ReactNode;
  /** Where the focus goes when the menu closes; the name field after Rename. */
  finalFocus: () => HTMLElement | true;
}

function Items({ onRename, onDelete, renameLabel, deleteLabel }: ItemMenuProps) {
  return (
    <>
      <MenuItem disabled={!onRename} onClick={() => onRename?.()}>
        <RenameIcon size={14} />
        {renameLabel}
      </MenuItem>
      <MenuSeparator />
      <MenuItem disabled={!onDelete} onClick={() => onDelete?.()} danger>
        <TrashIcon size={14} />
        {deleteLabel}
      </MenuItem>
    </>
  );
}

/** Behind ⋯: change the name of something in a list, or delete it. */
export function ItemMenu({
  label,
  className,
  ...menu
}: ItemMenuProps & { label: string; className: string }) {
  return (
    <MenuRoot>
      <MenuTrigger
        aria-label={label}
        render={<Button variant="ghost" icon={<MoreIcon size={13} />} className={className} />}
      />
      <MenuPopup finalFocus={menu.finalFocus}>
        <Items {...menu} />
      </MenuPopup>
    </MenuRoot>
  );
}

/** The same menu on a right click anywhere on `row`. */
export function ItemContextMenu({
  row,
  children,
  ...menu
}: ItemMenuProps & { row: ReactElement; children: ReactNode }) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={row}>{children}</ContextMenu.Trigger>
      <ContextMenuPopup finalFocus={menu.finalFocus}>
        <Items {...menu} />
      </ContextMenuPopup>
    </ContextMenu.Root>
  );
}
