import { Trans } from '@lingui/react/macro';
import type { Drew, MessageStep } from '@fairuz/contracts';
import { usePageNames } from '../../lib/page-names.ts';
import { useTutorDrawings } from '../../state/tutor-drawings.ts';
import { usePagesText } from '../../lib/pages-text.ts';
import { PenIcon } from '../ui/icons.tsx';
import { ROW_LINK } from './marked-rows.tsx';

/** What a reply drew, each drawing once. */
export const drawnIn = (steps: readonly MessageStep[]): Drew[] => [
  ...new Map(steps.flatMap(({ drew }) => (drew ? [[drew.drawingId, drew] as const] : []))).values(),
];

/** What the tutor drew on a page in a reply, a row for each drawing. */
export function DrawnRows({
  steps,
  onShow,
}: {
  steps: readonly MessageStep[];
  onShow: (drew: Drew) => void;
}) {
  return drawnIn(steps).map((drew) => (
    <DrawnRow key={drew.drawingId} drew={drew} onShow={() => onShow(drew)} />
  ));
}

function DrawnRow({ drew, onShow }: { drew: Drew; onShow: () => void }) {
  const { resourceId, pageNum, drawingId } = drew;
  const pages = usePageNames();
  const pagesText = usePagesText();
  const { drawings, change } = useTutorDrawings(resourceId);
  const drawing = drawings.find(({ id }) => id === drawingId);
  // Its file is gone, the reply was stopped before it was there, or a later one drew it anew.
  if (!drawing || drawing.state === 'replaced') return null;

  if (drawing.state === 'removed') {
    return (
      <p role="status" className="flex items-baseline gap-2 text-xs text-stone-500">
        <Trans comment="Something that the tutor had drawn on a page">Drawing removed</Trans>
        <button
          type="button"
          onClick={() => {
            void change([drawingId], 'kept').then(onShow, () => {});
          }}
          className={ROW_LINK}
        >
          <Trans>Undo</Trans>
        </button>
      </p>
    );
  }
  const isKept = drawing.state === 'kept';
  return (
    // With nothing above it but the tutor's sign, that stands where the icon would.
    <div className="relative py-1.5 nth-2:pt-0 nth-2:[&>span]:hidden">
      <span className="chat-reply-line absolute -start-(--chat-margin) top-1.5 flex h-5 w-4 items-center justify-center text-nuqta">
        <PenIcon size={15} />
      </span>
      <p className="font-semibold text-stone-950">
        <Trans comment="Under a reply of the tutor that drew something on a page of a file">
          Drawn on the page
        </Trans>
      </p>
      <p className="mt-0.5 flex items-baseline gap-x-2.5 text-xs">
        <button type="button" onClick={onShow} className={ROW_LINK}>
          <Trans context="a drawing on a page">Show</Trans>
        </button>
        <span className="shrink-0 text-stone-500 tabular-nums">
          {pagesText({ resourceId, from: pageNum, to: pageNum }, (page) =>
            pages.name(resourceId, page),
          )}
        </span>
        <button
          type="button"
          onClick={() => void change([drawingId], isKept ? 'removed' : 'kept').catch(() => {})}
          className="ms-auto cursor-pointer rounded-xs text-stone-600 hover:text-stone-950 hover:underline"
        >
          {isKept ? (
            <Trans>Remove</Trans>
          ) : (
            <Trans comment="Button: a drawing of the tutor, which else goes away by itself, stays on the page">
              Keep
            </Trans>
          )}
        </button>
      </p>
    </div>
  );
}
