import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { PluginItem } from '@fairuz/contracts';
import { Button } from '../../components/ui/button.tsx';
import {
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogRoot,
} from '../../components/ui/dialog.tsx';
import { itemDisplayTitle } from '../../lib/default-titles.ts';
import { useDeletePluginItemMutation } from '../../state/plugin-items.ts';
import { useNotesGoingWith } from '../../state/margin-notes.ts';

/** Asks before an item of a plugin is deleted for good, with its notes in the margins. */
export function DeleteItemDialog({
  item,
  onClose,
  onDeleted,
}: {
  item: PluginItem;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t } = useLingui();
  const deleteItem = useDeletePluginItemMutation();
  const notesGoing = useNotesGoingWith(item);
  // It says at once what goes.
  if (notesGoing === null) return null;
  return (
    <DialogRoot open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={t({
          message: `Delete “${ph({ title: itemDisplayTitle(item) })}”?`,
          comment: 'Confirmation dialog title',
        })}
        description={
          notesGoing > 0
            ? t({
                message: plural(
                  { count: notesGoing },
                  {
                    one: 'Its comment in the margin of a page goes too. This can’t be undone.',
                    other: 'Its # comments in the margins go too. This can’t be undone.',
                  },
                ),
                comment: 'Before something is deleted that has comments in the margins of files',
              })
            : t`This can’t be undone.`
        }
      >
        <DialogFooter>
          <DialogClose
            render={
              <Button variant="ghost">
                <Trans>Cancel</Trans>
              </Button>
            }
          />
          <Button
            variant="danger"
            busy={deleteItem.isPending}
            disabled={deleteItem.isPending}
            onClick={() =>
              deleteItem.mutate(item, {
                onSuccess: () => {
                  onClose();
                  onDeleted();
                },
              })
            }
          >
            <Trans>Delete</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
