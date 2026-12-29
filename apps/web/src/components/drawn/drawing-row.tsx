import { Trans, useLingui } from '@lingui/react/macro';
import { ph } from '@lingui/core/macro';
import { type TutorDrawing, wordsOfDrawing } from '@fairuz/contracts';
import { directionOfText } from '../../lib/text-direction.ts';
import { useTutorDrawingUrlBuilder } from '../../state/use-workbench-data.ts';
import { NuqtaIcon } from '../ui/icons.tsx';

/** What the tutor drew on a page and is still there, in the list of highlights. */
export function TutorDrawingRow({
  drawing,
  onOpen,
  onRemove,
}: {
  drawing: TutorDrawing;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const { t } = useLingui();
  const srcOf = useTutorDrawingUrlBuilder();
  const { id, papers, createdAt } = drawing;
  const src = papers.length > 0 ? srcOf(id, createdAt) : null;
  const words = wordsOfDrawing(drawing).join(' · ');
  return (
    <div className="group flex items-start gap-2.5 px-3 py-2 hover:bg-stone-50">
      <button
        type="button"
        dir={directionOfText(words)}
        onClick={onOpen}
        className="flex min-w-0 flex-1 cursor-pointer items-stretch gap-2.5 rounded-xs text-start"
      >
        <span title={t`Drawn by Fairuz`} className="w-[3px] shrink-0 pt-1.5">
          <NuqtaIcon size={9} className="-ms-[3px] text-nuqta" />
        </span>
        <span className="min-w-0 flex-1">
          {src ? (
            <img
              src={src}
              alt=""
              loading="lazy"
              className="mb-1.5 block max-h-32 max-w-full rounded-xs bg-white ring-1 ring-stone-300"
            />
          ) : null}
          <span dir="auto" className="line-clamp-2 text-sm leading-snug text-stone-800">
            {words || (
              <Trans comment="In the list of highlights: something that the tutor drew on a page">
                Drawing
              </Trans>
            )}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={
          words
            ? t({
                message: `Remove drawing: ${ph({ words })}`,
                comment: 'Takes something that the tutor drew off a page; the words are from it',
              })
            : t`Remove drawing`
        }
        className="shrink-0 cursor-pointer rounded-xs text-xs text-stone-600 opacity-0 group-hover:opacity-100 hover:text-stone-950 hover:underline focus-visible:opacity-100"
      >
        <Trans>Remove</Trans>
      </button>
    </div>
  );
}
