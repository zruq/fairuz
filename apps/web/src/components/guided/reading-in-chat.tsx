import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { comparePlaced, type Crop, type GuidedReading } from '@fairuz/contracts';
import { useChangeMarksMutation, useResourceCropsData } from '../../state/use-workbench-data.ts';
import '../chat/replies.css';
import { usePages } from '../../lib/pages-text.ts';
import { MarksIcon } from '../ui/icons.tsx';

const LINK =
  'cursor-pointer rounded-xs font-medium text-indigo-700 underline decoration-indigo-300 underline-offset-[3px] hover:decoration-indigo-600';

/**
 * Under the reply that closes a reading, in the flow of a `TUTOR_REPLY`: the notes that stay on the
 * pages, and what the learner may want to say, until something was said.
 */
export function ReadingEnd({
  reading,
  isLast,
  disabled,
  onShow,
  onSend,
}: {
  reading: GuidedReading;
  isLast: boolean;
  disabled: boolean;
  onShow: (note: Crop) => void;
  onSend: (message: string) => void;
}) {
  return (
    <div className="space-y-3 pt-1.5">
      <NotesRow
        projectId={reading.projectId}
        resourceId={reading.resourceId}
        noteIds={reading.parts.flatMap(({ noteIds }) => noteIds)}
        onShow={onShow}
      />
      {isLast && reading.offers.length > 0 ? (
        <div className="chat-replies text-sm">
          {reading.offers.map((offer) => (
            <button
              key={offer}
              type="button"
              disabled={disabled}
              onClick={() => onSend(offer)}
              className="chat-bubble chat-reply"
            >
              <span dir="auto" className="min-w-0">
                {offer}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function NotesRow({
  projectId,
  resourceId,
  noteIds,
  onShow,
}: {
  projectId: string;
  resourceId: string;
  noteIds: readonly string[];
  onShow: (note: Crop) => void;
}) {
  const { t } = useLingui();
  const pagesText = usePages();
  const { crops } = useResourceCropsData(projectId, resourceId);
  const { mutate, isPending } = useChangeMarksMutation();
  const left = new Set(noteIds);
  const notes = crops
    .filter((crop) => left.has(crop.id) && crop.byTutor && crop.marginNote)
    .sort(comparePlaced);
  const [first] = notes;
  if (!first) return null;
  return (
    <div className="relative">
      <span className="chat-reply-line absolute -start-(--chat-margin) top-0 flex h-5 w-4 items-center justify-center text-nuqta">
        <MarksIcon size={16} />
      </span>
      <p className="text-sm font-semibold text-stone-950">
        {t({
          message: plural(
            { count: notes.length },
            { one: '# comment in the margin', other: '# comments in the margin' },
          ),
          comment: 'What the tutor left on the pages of what was read together',
        })}
      </p>
      <p className="mt-0.5 flex items-baseline gap-x-2.5 text-xs">
        <button type="button" onClick={() => onShow(first)} className={LINK}>
          <Trans context="passages marked in a file">Show</Trans>
        </button>
        <span className="text-stone-500 tabular-nums">
          {pagesText({ resourceId, from: first.pageNum, to: notes.at(-1)!.pageNum })}
        </span>
        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            mutate({ projectId, resourceId, cropIds: notes.map(({ id }) => id), to: 'removed' })
          }
          className="ms-auto cursor-pointer rounded-xs text-stone-600 hover:text-stone-950 hover:underline"
        >
          <Trans>Remove</Trans>
        </button>
      </p>
    </div>
  );
}
