import { Trans } from '@lingui/react/macro';
import { type MessageStep, type Project, purposeChangeOf } from '@fairuz/contracts';
import { useState } from 'react';
import { useUpdateProjectMutation } from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { ChangedText } from '../changed-text.tsx';

/**
 * What a reply changed about what the project is for, with a way to take it back, in the
 * flow of a `TUTOR_REPLY`. The row is gone once somebody changed it again: there is more to undo then.
 */
export function PurposeRow({
  project,
  steps,
}: {
  project: Project;
  steps: readonly MessageStep[];
}) {
  const { mutate } = useUpdateProjectMutation();
  /** Taken back here, so it can be put there again here. */
  const [undone, setUndone] = useState(false);
  const { openPage } = useTabActions();
  const change = purposeChangeOf(steps);
  if (!change) return null;
  const { from, to } = change;
  const isThere = project.purpose === to;
  if (!isThere && !(undone && project.purpose === from)) return null;
  return (
    <div className="text-xs text-stone-600">
      <p role="status">
        {isThere ? (
          <button
            type="button"
            onClick={() => openPage('about')}
            className="cursor-pointer rounded-xs underline decoration-stone-300 decoration-dotted underline-offset-2 hover:text-stone-950 hover:decoration-stone-500"
          >
            <Trans>Updated what this project is for</Trans>
          </button>
        ) : (
          <Trans comment="After Undo: what is written about the purpose of a project">
            What this project is for is as it was.
          </Trans>
        )}{' '}
        <button
          type="button"
          onClick={() => {
            // Before the change is heard of, or the row would be gone for a moment, with the focus.
            // Being disabled while it is saved would lose that too, and a second press does no harm.
            setUndone(true);
            mutate({ projectId: project.id, purpose: isThere ? from : to });
          }}
          className="ms-1 cursor-pointer rounded-xs font-medium text-indigo-700 hover:underline"
        >
          <Trans>Undo</Trans>
        </button>
      </p>
      {isThere ? <ChangedText from={from} to={to} /> : null}
    </div>
  );
}
