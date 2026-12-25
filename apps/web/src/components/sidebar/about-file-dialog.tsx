import { aboutFile, FILE_ABOUT_MAX_CHARS, type Resource } from '@fairuz/contracts';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { useSetAboutFileMutation } from '../../state/use-workbench-data.ts';
import { AboutDialog, AboutField } from './about-dialog.tsx';

/** What the tutor knows about a file in every chat, whoever wrote it. */
export function AboutFileDialog({ file, onClose }: { file: Resource; onClose: () => void }) {
  const { t } = useLingui();
  const [opened] = useState(aboutFile(file));
  const [about, setAbout] = useState(opened);
  const { mutate, isPending, error } = useSetAboutFileMutation();
  return (
    <AboutDialog
      title={t`About this file`}
      description={<bdi>{file.title}</bdi>}
      error={error}
      isSaving={isPending}
      onSave={() => {
        // Saved, it is theirs, and the tutor changes none of it anymore: not for having looked.
        if (about.trim() === opened) onClose();
        else mutate({ resourceId: file.id, about: about.trim() }, { onSuccess: onClose });
      }}
      onClose={onClose}
    >
      <AboutField
        autoFocus
        label={t`What Fairuz should know about it`}
        placeholder={t({
          message: 'How it’s organized, what’s missing, how its pages are numbered…',
          comment: 'Placeholder: what a learner can tell the tutor about one of their files',
        })}
        rows={4}
        value={about}
        maxLength={FILE_ABOUT_MAX_CHARS}
        onChange={setAbout}
      />
    </AboutDialog>
  );
}
