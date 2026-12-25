import { Trans } from '@lingui/react/macro';
import type { Artifact } from '@fairuz/contracts';
import type { ReactNode } from 'react';
import { useUpdateMistakeMutation } from '../../../state/use-workbench-data.ts';
import { useTabActions } from '../../../state/use-workbench-tabs.ts';
import { ChatIcon, CheckIcon, RetryIcon } from '../../ui/icons.tsx';
import { MenuItem } from '../../ui/menu.tsx';
import { ArtifactMenu } from '../artifact-menu.tsx';
import { useMistakeOf } from './use-mistake.ts';

/** What can be done with a mistake, on its page. */
export function MistakeMenu({ artifact, children }: { artifact: Artifact; children?: ReactNode }) {
  const mistake = useMistakeOf(artifact);
  const update = useUpdateMistakeMutation();
  const { open } = useTabActions();
  return (
    <ArtifactMenu artifact={artifact}>
      {mistake?.threadId ? (
        <MenuItem onClick={() => open({ kind: 'chat', id: mistake.threadId! })}>
          <ChatIcon size={14} />
          <Trans>Go to the chat it came up in</Trans>
        </MenuItem>
      ) : null}
      {children}
      {mistake ? (
        <MenuItem
          disabled={update.isPending}
          onClick={() =>
            update.mutate({
              projectId: artifact.projectId,
              mistakeId: mistake.id,
              resolved: !mistake.resolved,
            })
          }
        >
          {mistake.resolved ? <RetryIcon size={14} /> : <CheckIcon size={14} />}
          {mistake.resolved ? (
            <Trans comment="Puts a mistake back on the list">Take it up again</Trans>
          ) : (
            <Trans comment="Puts a mistake away that the learner no longer makes">
              I know this now
            </Trans>
          )}
        </MenuItem>
      ) : null}
    </ArtifactMenu>
  );
}
