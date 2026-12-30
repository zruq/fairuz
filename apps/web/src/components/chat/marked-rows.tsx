import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { comparePlaced, type Crop, type MessageStep } from '@fairuz/contracts';
import { useState } from 'react';
import { usePageNames } from '../../lib/page-names.ts';
import { useChangeMarksMutation, useResourceCropsData } from '../../state/use-workbench-data.ts';
import { usePagesText } from '../../lib/pages-text.ts';
import { MarksIcon } from '../ui/icons.tsx';
import { marksOf } from './marks-of-reply.ts';

export const ROW_LINK =
  'cursor-pointer rounded-xs font-medium text-indigo-700 underline decoration-indigo-300 underline-offset-[3px] hover:decoration-indigo-600';

/** What the tutor marked or commented on in a reply, a row for each file, in the flow of a `TUTOR_REPLY`. */
export function MarkedRows({
  projectId,
  steps,
  titleOf,
  onShow,
}: {
  projectId: string;
  steps: readonly MessageStep[];
  titleOf: (resourceId: string) => string | undefined;
  onShow: (mark: Crop) => void;
}) {
  const rows = marksOf(steps);
  const isOneFile = new Set(rows.map(({ resourceId }) => resourceId)).size < 2;
  return rows.map(({ resourceId, cropIds, areComments }) => (
    <MarkedRow
      key={`${areComments} ${resourceId}`}
      projectId={projectId}
      resourceId={resourceId}
      cropIds={cropIds}
      areComments={areComments}
      title={isOneFile ? undefined : titleOf(resourceId)}
      onShow={onShow}
    />
  ));
}

function MarkedRow({
  projectId,
  resourceId,
  cropIds,
  areComments,
  title,
  onShow,
}: {
  projectId: string;
  resourceId: string;
  cropIds: readonly string[];
  areComments: boolean;
  title: string | undefined;
  onShow: (mark: Crop) => void;
}) {
  const { t } = useLingui();
  const pages = usePageNames();
  const pagesText = usePagesText();
  const { crops, isReady } = useResourceCropsData(projectId, resourceId);
  const { mutate, isPending } = useChangeMarksMutation();
  /** Taken off here, so they can be put back here. */
  const [removed, setRemoved] = useState<readonly string[]>([]);
  if (!isReady) return null;

  const made = new Set(cropIds);
  // Those the learner made their own are highlights now, and no longer the reply's to take off.
  const marks = crops.filter((crop) => made.has(crop.id) && crop.byTutor).sort(comparePlaced);
  const [first] = marks;
  const change = (ids: readonly string[], to: 'removed' | 'mark') =>
    mutate(
      { projectId, resourceId, cropIds: ids, to },
      {
        onSuccess: (left) =>
          setRemoved(
            to === 'removed'
              ? ids.filter((id) => !left.some((crop) => crop.id === id && !crop.onlyAsked))
              : [],
          ),
      },
    );

  if (!first) {
    return removed.length > 0 ? (
      <p role="status" className="flex items-baseline gap-2 text-xs text-stone-500">
        {areComments
          ? t({
              message: plural(
                { count: removed.length },
                { one: '# comment removed', other: '# comments removed' },
              ),
              comment: 'Those that the tutor had written on passages of a file',
            })
          : t({
              message: plural(
                { count: removed.length },
                { one: '# mark removed', other: '# marks removed' },
              ),
              comment: 'Passages that the tutor had marked in a file',
            })}
        <button
          type="button"
          disabled={isPending}
          onClick={() => change(removed, 'mark')}
          className={ROW_LINK}
        >
          <Trans>Undo</Trans>
        </button>
      </p>
    ) : null;
  }
  const lastPage = (marks.at(-1) ?? first).pageNum;
  return (
    // With nothing above it but the tutor's sign, that stands where the icon would.
    <div className="relative py-1.5 nth-2:pt-0 nth-2:[&>span]:hidden">
      <span className="chat-reply-line absolute -start-(--chat-margin) top-1.5 flex h-5 w-4 items-center justify-center text-nuqta">
        <MarksIcon size={16} />
      </span>
      <p className="font-semibold text-stone-950">
        {areComments
          ? t({
              message: plural({ count: marks.length }, { one: '# comment', other: '# comments' }),
              comment: 'Under a reply of the tutor: how many passages of a file it commented on',
            })
          : t({
              message: plural(
                { count: marks.length },
                { one: '# passage marked', other: '# passages marked' },
              ),
              comment: 'Under a reply of the tutor: how many passages it marked in a file',
            })}
      </p>
      <p className="mt-0.5 flex items-baseline gap-x-2.5 text-xs">
        <button type="button" onClick={() => onShow(first)} className={ROW_LINK}>
          <Trans context="passages marked in a file">Show</Trans>
        </button>
        <span className="shrink-0 text-stone-500 tabular-nums">
          {pagesText({ resourceId, from: first.pageNum, to: lastPage }, (page) =>
            page === lastPage ? pages.name(resourceId, page) : pages.short(resourceId, page),
          )}
        </span>
        {title ? (
          <bdi className="min-w-0 truncate text-stone-500" title={title}>
            {title}
          </bdi>
        ) : null}
        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            change(
              marks.map(({ id }) => id),
              'removed',
            )
          }
          className="ms-auto cursor-pointer rounded-xs text-stone-600 hover:text-stone-950 hover:underline"
        >
          <Trans>Remove</Trans>
        </button>
      </p>
    </div>
  );
}
