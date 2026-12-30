import { useLingui } from '@lingui/react/macro';
import { Button } from '../../ui/button.tsx';
import { CloseIcon, PenIcon } from '../../ui/icons.tsx';
import './sketch.css';

/** What was drawn as the answer, on the card of its question. A click goes on with it. */
export function SketchPicture({
  src,
  disabled,
  onOpen,
  onRemove,
}: {
  src: string;
  disabled: boolean;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const { t } = useLingui();
  const goOn = t({ message: 'Go on drawing', comment: 'Opens the sketch in an answer again' });
  return (
    <div className="sketch-picture">
      <button type="button" disabled={disabled} title={goOn} onClick={onOpen}>
        <img src={src} alt={t`Your sketch`} />
      </button>
      {disabled ? null : (
        <div className="sketch-picture-tools">
          <Button
            variant="ghost"
            className="is-floating"
            icon={<PenIcon size={16} />}
            aria-label={goOn}
            title={goOn}
            onClick={onOpen}
          />
          <Button
            variant="ghost"
            className="is-floating"
            icon={<CloseIcon size={14} />}
            aria-label={t`Remove`}
            title={t`Remove`}
            onClick={onRemove}
          />
        </div>
      )}
    </div>
  );
}
