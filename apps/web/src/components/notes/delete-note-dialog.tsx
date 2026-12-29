import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { NotePage } from '@fairuz/contracts';
import { useDeleteNotePageMutation } from '../../state/use-workbench-data.ts';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';

/** Asks before a note is deleted for good. */
export function DeleteNoteDialog({
  note,
  isOpenElsewhere,
  onClose,
  onDeleted,
}: {
  note: NotePage;
  /** Another editor has it, maybe with words that are not saved. */
  isOpenElsewhere?: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t } = useLingui();
  const deleteNotePage = useDeleteNotePageMutation({ isOpenElsewhere });
  return (
    <DialogRoot open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={t({
          message: `Delete “${ph({ noteTitle: note.title })}”?`,
          comment: 'Confirmation dialog title',
        })}
        description={
          note.anchor
            ? t`This comment will be permanently deleted.`
            : t`This note will be permanently deleted.`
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
            disabled={deleteNotePage.isPending}
            onClick={() =>
              deleteNotePage.mutate(note, {
                onSuccess: () => {
                  onClose();
                  onDeleted();
                },
              })
            }
          >
            {note.anchor ? <Trans>Delete comment</Trans> : <Trans>Delete note</Trans>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
