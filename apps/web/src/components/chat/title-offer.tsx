import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type MessageStep, type Resource, titlesSuggested } from '@fairuz/contracts';
import { useState } from 'react';
import { isolate } from '../../lib/isolate.ts';
import { useRenameResourceMutation } from '../../state/use-workbench-data.ts';
import { Button } from '../ui/button.tsx';
import { CheckIcon } from '../ui/icons.tsx';
import { FileNames } from './setup-card.tsx';
import './setup-card.css';

/**
 * Better titles that a reply suggests for files, open to change, in the flow of a
 * `TUTOR_REPLY`. Only a click here renames one. They are on offer while the reply `isLast`: writing
 * on is an answer too. A file whose title the learner chose, here or elsewhere, is left alone.
 */
export function TitleOffer({
  steps,
  resources,
  isLast,
}: {
  steps: readonly MessageStep[];
  resources: readonly Resource[];
  isLast: boolean;
}) {
  const { t } = useLingui();
  const { mutateAsync } = useRenameResourceMutation();
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>({});
  /** The titles that these had before, once they were renamed here. */
  const [renamed, setRenamed] = useState<ReadonlyArray<{ id: string; before: string }>>([]);
  const suggested = titlesSuggested(steps);
  if (!isLast || suggested.length === 0) return null;

  const rename = (titles: ReadonlyArray<{ id: string; title: string }>) =>
    Promise.all(titles.map(({ id, title }) => mutateAsync({ resourceId: id, title })));

  const count = renamed.length;
  if (count > 0) {
    const title = isolate(resources.find(({ id }) => id === renamed[0]!.id)?.title ?? '');
    return (
      <p role="status" className="flex items-center gap-2 text-xs text-stone-600">
        <CheckIcon size={13} className="shrink-0 text-correct-words" />
        <span>
          {count === 1 ? (
            <Trans comment="After a click that gave a file another name, {title}">
              Renamed to “{ph({ title })}”
            </Trans>
          ) : (
            t({
              message: plural(count, { one: 'Renamed # file', other: 'Renamed # files' }),
            })
          )}
        </span>
        <button
          type="button"
          onClick={() => {
            setRenamed([]);
            void rename(renamed.map(({ id, before }) => ({ id, title: before }))).catch(() =>
              setRenamed(renamed),
            );
          }}
          className="cursor-pointer rounded-xs font-medium text-indigo-700 hover:underline"
        >
          <Trans>Undo</Trans>
        </button>
      </p>
    );
  }

  const open = suggested.flatMap(({ resourceId, title }) => {
    const file = resources.find(({ id }) => id === resourceId);
    if (!file || file.titleIsOwn || file.title === title) return [];
    return [{ file, title: draft[resourceId] ?? title }];
  });
  if (open.length === 0) return null;
  const many = open.length;
  const accept = () => {
    // One that was emptied keeps the title it has.
    const titles = open.map(({ file, title }) => ({
      id: file.id,
      title: title.trim() || file.title,
    }));
    setRenamed(open.map(({ file }) => ({ id: file.id, before: file.title })));
    void rename(titles).catch(() => setRenamed([]));
  };
  /** The titles they have are then the learner's choice, so none is suggested again. */
  const keep = () => void rename(open.map(({ file }) => ({ id: file.id, title: file.title })));
  return (
    <div className="space-y-2 pt-1">
      <div className="setup-label">
        <div className="setup-lines">
          <FileNames
            files={open}
            disabled={false}
            onChange={(id, title) => setDraft({ ...draft, [id]: title })}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-0.5">
        <Button variant="secondary" onClick={accept}>
          {t({
            message: plural(many, { one: 'Use this name', other: 'Use these names' }),
            comment: 'Button under better names that Fairuz suggests for files',
          })}
        </Button>
        <Button variant="ghost" onClick={keep}>
          <Trans>No, thanks</Trans>
        </Button>
      </div>
    </div>
  );
}
