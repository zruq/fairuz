import { Trans, useLingui } from '@lingui/react/macro';
import type { Thread } from '@fairuz/contracts';
import { chatDisplayTitle } from '../../lib/side-chat.ts';
import { useDeleteThreadMutation } from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { tabKey } from '../../state/workbench-tabs.ts';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';

export function DeleteChatDialog({
  thread,
  onOpenChange,
  onDeleted,
}: {
  thread: Thread | null;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (thread: Thread) => void;
}) {
  const { t } = useLingui();
  const deleteThread = useDeleteThreadMutation();
  const tabActions = useTabActions();
  const isStreaming = useWorkbenchStore((s) =>
    thread ? Boolean(s.streamingTurns[thread.id]) : false,
  );

  if (!thread) return null;
  const title = chatDisplayTitle(thread);

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open && !deleteThread.isPending) {
          onOpenChange(false);
        }
      }}
    >
      <DialogContent
        title={t`Delete “${title}”?`}
        description={
          isStreaming
            ? t`Stops the active reply and permanently deletes these messages. Highlights, notes, saved work, and side chats are kept.`
            : t`Permanently deletes these messages. Highlights, notes, saved work, and side chats are kept.`
        }
      >
        <DialogFooter>
          <DialogClose
            render={
              <Button variant="ghost" disabled={deleteThread.isPending}>
                <Trans>Cancel</Trans>
              </Button>
            }
          />
          <Button
            variant="danger"
            busy={deleteThread.isPending}
            disabled={deleteThread.isPending}
            onClick={() => {
              deleteThread.mutate(thread, {
                onSuccess: () => {
                  tabActions.close(tabKey({ kind: 'chat', id: thread.id }), { forget: true });
                  onOpenChange(false);
                  onDeleted?.(thread);
                },
              });
            }}
          >
            {deleteThread.isPending ? <Trans>Deleting…</Trans> : <Trans>Delete chat</Trans>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
