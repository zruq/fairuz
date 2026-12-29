import { useLingui } from '@lingui/react/macro';
import { directionOfText } from '../../lib/text-direction.ts';
import { writtenLine } from '../../lib/written-line.ts';
import { useCropImageUrlBuilder } from '../../state/use-workbench-data.ts';
import { MathLabel } from '../chat/tokens/math-label.tsx';
import type { HighlightThing } from './things.ts';

/** What was highlighted: its words, or the picture of an area. */
export function Passage({ thing, isWhole = false }: { thing: HighlightThing; isWhole?: boolean }) {
  const { t } = useLingui();
  const urlOf = useCropImageUrlBuilder();
  const { crop, title } = thing;
  const picture = crop.captureKind === 'crop' ? urlOf(crop) : null;
  if (picture) {
    return (
      <span className="ov-area">
        <img src={picture} alt={title || t`Selected area`} loading="lazy" draggable={false} />
      </span>
    );
  }
  return (
    // By the same letters as the row it is in, or the two could go different ways.
    <span dir={directionOfText(title)} className="ov-passage" data-whole={isWhole || undefined}>
      {crop.written ? (
        <MathLabel text={writtenLine(crop.written)} />
      ) : (
        title || (crop.spot.in === 'text' ? t`A picture` : t`Selected area`)
      )}
    </span>
  );
}
