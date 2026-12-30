import { Dialog } from '@base-ui/react/dialog';
import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { PAPER } from '../chat/tokens/cutting.tsx';
import { Button } from './button.tsx';
import { CloseIcon, ExpandIcon } from './icons.tsx';

export interface ShownPicture {
  src: string;
  /** What is to be seen on it. */
  words: string;
}

/** Larger than this many times its own size there is nothing more to see. */
const MOST_TIMES = 2;

/** A picture as large as the window has room for. Escape, the button and a click beside it close it. */
export function LargerPicture({
  picture,
  onClose,
}: {
  picture: ShownPicture | null;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [size, setSize] = useState<{ src: string; width: number; height: number } | null>(null);
  const known = picture && size?.src === picture.src ? size : null;
  return (
    <Dialog.Root open={picture !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim" />
        <Dialog.Popup
          className="fixed inset-0 z-40 m-auto size-fit outline-none"
          // What it lies over hears the keys as well, such as a question where a letter picks a choice.
          onKeyDown={(event) => event.key !== 'Escape' && event.stopPropagation()}
        >
          <Dialog.Title className="sr-only">{picture?.words}</Dialog.Title>
          {picture ? (
            <img
              src={picture.src}
              alt=""
              onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) =>
                setSize({ src: picture.src, width, height })
              }
              className={`${PAPER} max-h-[calc(100vh-4rem)] max-w-[calc(100vw-2rem)] rounded-xl`}
              style={
                known
                  ? {
                      aspectRatio: `${known.width} / ${known.height}`,
                      width: `min(${known.width * MOST_TIMES}px, calc(100vw - 2rem), calc((100vh - 4rem) * ${known.width / known.height}))`,
                    }
                  : { visibility: 'hidden' }
              }
            />
          ) : null}
          <Button
            icon={<CloseIcon size={12} />}
            onClick={onClose}
            aria-label={t({ message: 'Close', context: 'close a dialog' })}
            title={t({ message: 'Close', context: 'close a dialog' })}
            className="is-floating absolute end-2 top-2 size-7"
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Opens a picture larger, from beside it: what is inside of a choice is no button of its own. */
export function LargerButton({
  picture,
  className = '',
}: {
  picture: ShownPicture;
  className?: string;
}) {
  const { t } = useLingui();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        icon={<ExpandIcon size={13} />}
        onClick={() => setIsOpen(true)}
        aria-label={t({
          message: `See larger: ${ph({ words: picture.words })}`,
          comment: 'Button at a picture. {words}: what is on the picture',
        })}
        title={t`See it larger`}
        className={`size-7 shrink-0 ${className}`}
      />
      <LargerPicture picture={isOpen ? picture : null} onClose={() => setIsOpen(false)} />
    </>
  );
}
