import type { AddFileProps } from 'fairuz/next';
import { webAddressIn } from '@fairuz/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { useQueryClient } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useWorkbenchDialogs } from '../../components/workbench-dialogs-context.tsx';
import { webItem } from '../../lib/file-intake.ts';
import { addItem, whyNotAdded } from '../../state/add-item.ts';
import { tellPlugin } from './saving.ts';

/** It stands under the name of a book, as one of the things to do with it. */
const LOOK =
  'cursor-pointer rounded-xs font-medium text-indigo-700 underline decoration-indigo-300 underline-offset-[3px] hover:decoration-indigo-600 aria-disabled:cursor-default aria-disabled:text-stone-600 aria-disabled:no-underline';

/** What came of adding one: its id, or why there is none. */
type Outcome = { id: string } | { why: string };

/**
 * What is on its way, by its project and address. The view that it was asked for in can be gone by
 * then, and there again, and there can be two buttons for one book.
 */
const useUnderWay = create<Readonly<Record<string, Promise<Outcome> | undefined>>>(() => ({}));

/** As it goes out, and only over `https:`: the learner did not write it. */
const cleanAddress = (address: string | undefined): string | null =>
  webAddressIn(address ?? '')?.replace(/^http:/, 'https:') ?? null;

/** Something to read that a plugin names, added by the learner as any other file. */
export function AddFile({ address: given, title = '', onAdded, className = '' }: AddFileProps) {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const address = cleanAddress(given);
  if (!projectId) return null;
  return address ? (
    <AddFromWeb
      key={address}
      {...{ projectId, address, title, onAdded }}
      className={`${LOOK} ${className}`}
    />
  ) : (
    <AddTheirs onAdded={onAdded} className={`${LOOK} ${className}`} />
  );
}

function AddTheirs({ onAdded, className }: Pick<AddFileProps, 'onAdded' | 'className'>) {
  const { openAddFiles } = useWorkbenchDialogs();
  return (
    <button
      type="button"
      className={className}
      onClick={() => openAddFiles(undefined, ({ id }) => onAdded(id))}
    >
      <Trans comment="Adds the learner’s own file of a recommended book">Add your copy</Trans>
    </button>
  );
}

function AddFromWeb({
  projectId,
  address,
  title,
  onAdded,
  className,
}: Required<AddFileProps> & { projectId: string }) {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const key = `${projectId} ${address}`;
  const going = useUnderWay((all) => all[key]);
  const [why, setWhy] = useState<string | null>(null);
  useEffect(() => {
    void going?.then((outcome) => setWhy('why' in outcome ? outcome.why : null));
  }, [going]);

  async function add() {
    if (going) return;
    setWhy(null);
    const work = addItem(queryClient, projectId, { ...webItem(address), title }).then(
      ({ id }): Outcome => ({ id }),
      (error: unknown): Outcome => ({ why: whyNotAdded(error) }),
    );
    useUnderWay.setState({ [key]: work });
    const outcome = await work;
    useUnderWay.setState({ [key]: undefined });
    if ('id' in outcome) tellPlugin(() => onAdded(outcome.id));
  }
  return (
    <>
      <button
        type="button"
        className={className}
        // Where it is from, before they press it.
        title={address}
        // Not `disabled`, which would take the keyboard off it.
        aria-disabled={going ? true : undefined}
        onClick={() => void add()}
      >
        {going ? t`Adding…` : t`Add to project`}
      </button>
      {why ? (
        <p role="alert" className="text-sm text-danger-words">
          {why}
        </p>
      ) : null}
    </>
  );
}
