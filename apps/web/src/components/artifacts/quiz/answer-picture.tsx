import { useLingui } from '@lingui/react/macro';
import { type PictureInAnswer, withPicturesAs } from '@fairuz/contracts';
import { directionOfText } from '../../../lib/text-direction.ts';
import { Button } from '../../ui/button.tsx';
import { CloseIcon, PenIcon } from '../../ui/icons.tsx';
import './answer-picture.css';

/** A picture in the text of an answer: a sketch, or a photo that they added. */
export function AnswerPicture({
  picture: { drawingId, isSketch },
  urlOf,
  answer,
  isSelected = false,
  onOpen,
  onRemove,
}: {
  picture: PictureInAnswer;
  /** Null while there is no connection to the server. */
  urlOf: ((drawingId: string) => string | null) | undefined;
  /** All of its text: the picture stands on the side where that begins. */
  answer: string;
  isSelected?: boolean;
  /** Goes on with a sketch, also with a click on it. */
  onOpen?: () => void;
  onRemove?: () => void;
}) {
  const { t } = useLingui();
  const goOn = t({ message: 'Go on drawing', comment: 'Opens the sketch in an answer again' });
  const name = isSketch ? t`Your sketch` : t({ message: 'Image', context: 'attachment' });
  const src = drawingId ? (urlOf?.(drawingId) ?? null) : null;
  // A sketch is as large as it was drawn: its picture is made for a sharp screen.
  const sharp = src && isSketch ? `${src} 2x` : undefined;
  // In the dark it is as on the canvas, and as in a note. A photo stays as it is.
  const look = isSketch ? 'dark:[filter:invert(93%)_hue-rotate(180deg)]' : undefined;
  const image = src ? (
    <img src={src} srcSet={sharp} alt={name} className={look} />
  ) : (
    <span>{name}</span>
  );
  return (
    <div
      className="answer-picture"
      data-selected={isSelected || undefined}
      dir={directionOfText(withPicturesAs(answer, () => ' '))}
    >
      {onOpen ? (
        <button type="button" title={goOn} onClick={onOpen}>
          {image}
        </button>
      ) : (
        image
      )}
      {onOpen || onRemove ? (
        <div className="answer-picture-tools">
          {onOpen ? (
            <Button
              variant="ghost"
              className="is-floating"
              icon={<PenIcon size={16} />}
              aria-label={goOn}
              title={goOn}
              onClick={onOpen}
            />
          ) : null}
          {onRemove ? (
            <Button
              variant="ghost"
              className="is-floating"
              icon={<CloseIcon size={14} />}
              aria-label={t`Remove`}
              title={t`Remove`}
              onClick={onRemove}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
