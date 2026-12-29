import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { comparePlaced, type Crop, type GuidedReading, isRead } from '@fairuz/contracts';
import { isolate } from '../../lib/isolate.ts';
import { useLayoutPreferences } from '../../state/layout-preferences.ts';
import { useChangeMarksMutation, useResourceCropsData } from '../../state/use-workbench-data.ts';
import '../chat/replies.css';
import { usePages } from '../../lib/pages-text.ts';
import { StepDots } from '../guide/step-parts.tsx';
import { Button } from '../ui/button.tsx';
import { MarksIcon } from '../ui/icons.tsx';
import { useReadingActions, useReadingOfChat, useReadingWork } from './use-guided-reading.ts';

/** In the head of its chat while the bar above the page is hidden: where they are, and a way back. */
export function ShowReading({ threadId }: { threadId: string | undefined }) {
  const { t } = useLingui();
  const reading = useReadingOfChat(threadId);
  const isShown = useLayoutPreferences((s) => s.planGuide);
  const show = useLayoutPreferences((s) => s.setPlanGuide);
  if (isShown || !reading || isRead(reading)) return null;
  const { at, parts } = reading;
  return (
    <Button
      variant="ghost"
      title={t({ message: 'Show the parts above the page', comment: 'Of what is read together' })}
      onClick={() => show(true)}
    >
      <span className="flex items-center gap-1">
        {/* More than these are no picture of anything. */}
        {parts.length <= 8 ? <StepDots count={parts.length} at={at} /> : null}
        <span className="whitespace-nowrap">
          {t({
            message: `Part ${ph({ part: at + 1 })} of ${ph({ total: parts.length })}`,
            comment: 'Of what is read together',
          })}
        </span>
      </span>
    </Button>
  );
}

/** Over the message box: the way on while the bar above the page is hidden. */
export function ReadingWayOn({ threadId }: { threadId: string | undefined }) {
  const { t } = useLingui();
  const actions = useReadingActions();
  const work = useReadingWork(actions);
  const isShown = useLayoutPreferences((s) => s.planGuide);
  if (isShown || !work?.go || work.reading.threadId !== threadId) return null;
  const { go, way, reading } = work;
  return (
    <div className="mx-auto flex w-full max-w-[39.5rem] justify-end px-3 pt-2 pb-1">
      <Button disabled={go.disabled} focusableWhenDisabled onClick={go.run} className="min-w-0">
        <span className="truncate">
          {way === 'start' && reading.next
            ? t({
                message: `Start: ${ph({ title: isolate(reading.next.title) })}`,
                comment: 'Begins to read the next chapter together',
              })
            : go.label}
        </span>
      </Button>
    </div>
  );
}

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
