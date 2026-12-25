import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  type AboutChange,
  aboutChangesOf,
  aboutFile,
  type MessageStep,
  type Resource,
} from '@fairuz/contracts';
import { useId, useState } from 'react';
import { isolate } from '../../lib/isolate.ts';
import { useSetAboutFileMutation } from '../../state/use-workbench-data.ts';
import { ChangedText } from '../changed-text.tsx';
import { AboutFileDialog } from '../sidebar/about-file-dialog.tsx';
import { ChevronDownIcon } from '../ui/icons.tsx';

/** More than these are folded: setting a project up can note something about every file of it. */
const MOST_OPEN = 2;

/**
 * What a reply noted about files, each with a way to take it back, in the flow of a
 * `TUTOR_REPLY`. One is gone once somebody changed it again.
 */
export function AboutFileRows({
  steps,
  resources,
}: {
  steps: readonly MessageStep[];
  resources: readonly Resource[];
}) {
  const { t } = useLingui();
  const [isOpen, setOpen] = useState(false);
  const listId = useId();
  const noted = aboutChangesOf(steps).flatMap((change) => {
    const file = resources.find(({ id }) => id === change.resourceId);
    return file ? [{ file, change }] : [];
  });
  if (noted.length === 0) return null;
  const isFolded = noted.length > MOST_OPEN;
  const count = noted.filter(({ file, change }) => file.aboutNoted === change.to).length;
  return (
    <>
      {isFolded && count > 0 ? (
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={listId}
          onClick={() => setOpen(!isOpen)}
          className="flex cursor-pointer items-center gap-1 rounded-xs text-xs text-stone-600 hover:text-stone-950"
        >
          {t({
            message: plural(count, {
              one: 'Updated what Fairuz knows about # file',
              other: 'Updated what Fairuz knows about # files',
            }),
          })}
          <ChevronDownIcon size={12} className={isOpen ? 'rotate-180' : ''} />
        </button>
      ) : null}
      <div id={listId} hidden={isFolded && !isOpen} className="space-y-2">
        {noted.map((one) => (
          <AboutFileRow key={one.file.id} {...one} />
        ))}
      </div>
    </>
  );
}

function AboutFileRow({ file, change }: { file: Resource; change: AboutChange }) {
  const { mutate } = useSetAboutFileMutation();
  /** Taken back here, so it can be put there again here. */
  const [undone, setUndone] = useState<{ before: string; after: string } | null>(null);
  const [open, setOpen] = useState(false);
  const title = isolate(file.title);
  const now = aboutFile(file);
  const isThere = undone ? now === undone.after : file.aboutNoted === change.to;
  return (
    <>
      {isThere || now === undone?.before ? (
        <div className="text-xs text-stone-600">
          <p role="status">
            {isThere ? (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="cursor-pointer rounded-xs text-start underline decoration-stone-300 decoration-dotted underline-offset-2 hover:text-stone-950 hover:decoration-stone-500"
              >
                <Trans comment="{title} is the name of a file">
                  Updated what Fairuz knows about “{ph({ title })}”
                </Trans>
              </button>
            ) : (
              <Trans comment="After Undo; {title} is the name of a file">
                What Fairuz knows about “{ph({ title })}” is as it was.
              </Trans>
            )}{' '}
            <button
              type="button"
              onClick={() => {
                // Before the change is heard of, or the row would be gone for a moment, with the focus.
                const both = undone ?? {
                  before: aboutFile({ ...file, aboutNoted: change.from }),
                  after: now,
                };
                setUndone(both);
                mutate({ resourceId: file.id, about: isThere ? both.before : both.after });
              }}
              className="ms-1 cursor-pointer rounded-xs font-medium text-indigo-700 hover:underline"
            >
              <Trans>Undo</Trans>
            </button>
          </p>
          {isThere ? <ChangedText {...change} /> : null}
        </div>
      ) : null}
      {/* Also without the row: somebody can be writing in it when another reply changes the text. */}
      {open ? <AboutFileDialog file={file} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
