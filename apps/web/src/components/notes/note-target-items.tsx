import { Trans } from '@lingui/react/macro';
import type { NotePage } from '@fairuz/contracts';
import { NoteIcon, PlusIcon } from '../ui/icons.tsx';
import { MenuGroup, MenuGroupLabel, MenuItem } from '../ui/menu.tsx';
import type { NoteTarget } from './use-note-targets.ts';

/** The part of a menu that copies something to a note page. */
export function NoteTargetItems({
  targets,
  onCopy,
}: {
  targets: readonly NoteTarget[];
  /** `null` for a new page. */
  onCopy: (page: NotePage | null) => void;
}) {
  return (
    <MenuGroup>
      <MenuGroupLabel>
        <Trans comment="Heading of a list of note pages to copy something to">
          Copy to a note page
        </Trans>
      </MenuGroupLabel>
      {targets.map(({ page, onScreen }) => (
        <MenuItem key={page.id} onClick={() => onCopy(page)}>
          <NoteIcon size={14} />
          <span className="min-w-0 flex-1 truncate" dir="auto">
            {page.title}
          </span>
          {onScreen ? (
            <span className="shrink-0 text-2xs text-stone-600">
              <Trans context="note page is open in a tab">Open</Trans>
            </span>
          ) : null}
        </MenuItem>
      ))}
      <MenuItem onClick={() => onCopy(null)}>
        <PlusIcon size={14} />
        <Trans>New note…</Trans>
      </MenuItem>
    </MenuGroup>
  );
}
