import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { DeleteDialog } from '../delete-with-contents.tsx';

/** Asks before a new project is given up with what the learner has said in it. */
export function GiveUpDialog({
  name,
  onConfirm,
  onClose,
}: {
  /** As the learner knows it: what Fairuz proposes, or what it was called at first. */
  name: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  return (
    <DeleteDialog
      title={t({ message: `Delete “${ph({ title: name })}”?`, comment: 'The name of a project' })}
      description={[
        t`What you told Fairuz goes with it.`,
        t`Your original files on this computer are kept.`,
      ]}
      isReady
      isPending={false}
      error={null}
      confirm={<Trans>Delete project</Trans>}
      keep={<Trans>Go back</Trans>}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
