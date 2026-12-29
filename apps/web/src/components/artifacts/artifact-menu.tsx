import type { MessageDescriptor } from '@lingui/core';
import { msg, ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Artifact } from '@fairuz/contracts';
import { type ReactNode, useState } from 'react';
import {
  PRIMITIVE_DELETE_LABELS,
  PRIMITIVE_DELETE_MENU_LABELS,
  PRIMITIVE_OPTIONS_LABELS,
} from '../../lib/labels.ts';
import {
  useDeleteArtifactMutation,
  useQuizRunData,
  useUpdateArtifactMutation,
} from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { tabKey } from '../../state/workbench-tabs.ts';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';
import { MoreIcon, PinIcon, TrashIcon } from '../ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuSeparator, MenuTrigger } from '../ui/menu.tsx';

/** What deleting each kind of saved work takes with it. */
const DELETE_DESCRIPTIONS = {
  assessment: msg`Permanently deletes this quiz. Related chats and logged mistakes are kept.`,
  mistake: msg`Deletes its page and what you wrote there. The chat it came up in is kept.`,
} satisfies Record<Artifact['primitive'], MessageDescriptor>;

const isMistake = ({ primitive }: Artifact) => primitive === 'mistake';

/**
 * The options for one piece of saved work (pin to the sidebar, delete), at the end of its own top
 * row. Its row in the sidebar has more (`sidebar/rows.tsx`).
 */
export function ArtifactMenu({
  artifact,
  children,
}: {
  artifact: Artifact;
  /** What else can be done with it, before the rest. */
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const updateArtifact = useUpdateArtifactMutation();
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <>
      <MenuRoot>
        <MenuTrigger
          aria-label={t({
            message: `Options for ${ph({ title: artifact.title })}`,
            comment: 'The title of a saved quiz',
          })}
          title={t(PRIMITIVE_OPTIONS_LABELS[artifact.primitive])}
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-control text-stone-500 hover:bg-tint hover:text-tint-words data-popup-open:bg-tint data-popup-open:text-tint-words"
        >
          <MoreIcon size={16} />
        </MenuTrigger>
        <MenuPopup>
          {children ? (
            <>
              {children}
              <MenuSeparator />
            </>
          ) : null}
          {isMistake(artifact) ? null : (
            <>
              <MenuItem
                disabled={updateArtifact.isPending}
                onClick={() =>
                  updateArtifact.mutate({ artifactId: artifact.id, pinned: !artifact.pinned })
                }
              >
                <PinIcon size={14} />
                {artifact.pinned ? (
                  <Trans>Unpin from sidebar</Trans>
                ) : (
                  <Trans>Pin to sidebar</Trans>
                )}
              </MenuItem>
              <MenuSeparator />
            </>
          )}
          <MenuItem onClick={() => setConfirmDelete(true)} danger>
            <TrashIcon size={14} />
            {t(PRIMITIVE_DELETE_MENU_LABELS[artifact.primitive])}
          </MenuItem>
        </MenuPopup>
      </MenuRoot>
      {confirmDelete ? (
        <DeleteArtifactDialog artifact={artifact} onOpenChange={setConfirmDelete} />
      ) : null}
    </>
  );
}

/** Asks before saved work is deleted for good, and closes its tab after. */
export function DeleteArtifactDialog({
  artifact,
  onOpenChange,
}: {
  artifact: Artifact;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLingui();
  const deleteArtifact = useDeleteArtifactMutation();
  const quiz = artifact.primitive === 'assessment' ? artifact : null;
  const { result } = useQuizRunData(quiz?.projectId, quiz?.id);
  const [withAnswers, setWithAnswers] = useState(false);
  // What was not handed in or checked is no answer yet, and goes with the quiz.
  const hasAnswers =
    result?.run?.status === 'submitted' ||
    (result?.history.length ?? 0) > 0 ||
    Object.values(result?.run?.answers ?? {}).some((answer) => answer.checked);
  const tabActions = useTabActions();

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open && !deleteArtifact.isPending) onOpenChange(false);
      }}
    >
      <DialogContent
        title={
          isMistake(artifact)
            ? t({
                message: `Take “${ph({ title: artifact.title })}” off your list?`,
                comment: 'The title is what a mistake is about',
              })
            : t({
                message: `Delete “${ph({ title: artifact.title })}”?`,
                comment: 'The title of a saved quiz',
              })
        }
        description={t(DELETE_DESCRIPTIONS[artifact.primitive])}
      >
        {hasAnswers ? (
          <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-stone-700">
            <input
              type="checkbox"
              checked={withAnswers}
              disabled={deleteArtifact.isPending}
              onChange={(e) => setWithAnswers(e.target.checked)}
              className="fairuz-checkbox"
            />
            <Trans comment="In the dialog that deletes a quiz; they are kept otherwise">
              Delete my answers too
            </Trans>
          </label>
        ) : null}
        {deleteArtifact.error ? (
          <p className="text-xs text-red-700" role="alert">
            {deleteArtifact.error instanceof Error
              ? deleteArtifact.error.message
              : t`Could not delete item. Try again.`}
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose
            render={
              <Button variant="ghost" disabled={deleteArtifact.isPending}>
                <Trans>Cancel</Trans>
              </Button>
            }
          />
          <Button
            variant="danger"
            disabled={deleteArtifact.isPending}
            onClick={() => {
              deleteArtifact.mutate(
                { artifactId: artifact.id, projectId: artifact.projectId, withAnswers },
                {
                  onSuccess: () => {
                    tabActions.close(tabKey({ kind: 'artifact', id: artifact.id }), {
                      forget: true,
                    });
                    onOpenChange(false);
                  },
                },
              );
            }}
          >
            {deleteArtifact.isPending
              ? t`Deleting…`
              : t(PRIMITIVE_DELETE_LABELS[artifact.primitive])}
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
