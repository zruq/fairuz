import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';
import { Button } from 'react-aria-components/Button';
import { GridList, GridListItem } from 'react-aria-components/GridList';
import { I18nProvider } from 'react-aria-components/I18nProvider';
import { DropIndicator, useDragAndDrop } from 'react-aria-components/useDragAndDrop';
import type { Picture } from '../../lib/file-intake.ts';
import { thumbnailOf } from '../../lib/pictures.ts';
import { CloseIcon, TurnIcon, WarningIcon } from '../ui/icons.tsx';
import { buttonLook } from '../ui/button.tsx';

/** React Aria's buttons, as buttons that float on the photo. */
const TILE_BUTTON = {
  ...buttonLook({ variant: 'ghost', alone: true }),
  className: 'fairuz-btn is-floating size-6',
};

interface PictureStripProps {
  pictures: Picture[];
  onChange: (change: (now: Picture[]) => Picture[]) => void;
  disabled: boolean;
}

/** The photos of one document in reading order: drag to reorder, turn, or remove. */
export function PictureStrip({ pictures, onChange, disabled }: PictureStripProps) {
  const { t, i18n } = useLingui();
  const { dragAndDropHooks } = useDragAndDrop({
    isDisabled: disabled || pictures.length < 2,
    getItems: (keys) => [...keys].map((key) => ({ 'fairuz/photo': String(key) })),
    onReorder: ({ keys, target }) => {
      onChange((now) => {
        const moved = now.filter((picture) => keys.has(picture.id));
        const rest = now.filter((picture) => !keys.has(picture.id));
        const at = rest.findIndex((picture) => picture.id === target.key);
        if (at === -1) return now;
        return rest.toSpliced(target.dropPosition === 'after' ? at + 1 : at, 0, ...moved);
      });
    },
    renderDropIndicator: (target) => (
      <DropIndicator
        target={target}
        className="relative -mx-1 h-23 w-0 before:absolute before:inset-y-0 before:-start-px before:w-0.5 before:rounded-full data-drop-target:before:bg-nuqta"
      />
    ),
  });

  return (
    <I18nProvider locale={i18n.locale}>
      <GridList
        aria-label={t`Photos in reading order`}
        layout="grid"
        items={pictures}
        dependencies={[pictures, disabled, i18n.locale]}
        dragAndDropHooks={dragAndDropHooks}
        className="flex max-h-72 flex-wrap gap-2 overflow-y-auto p-0.5"
      >
        {(picture) => {
          const number = pictures.indexOf(picture) + 1;
          return (
            <GridListItem
              id={picture.id}
              textValue={t({ message: `Photo ${number}`, comment: 'number is its place in order' })}
              className={
                'group relative size-23 cursor-grab overflow-hidden rounded-control bg-stone-200/70 data-dragging:opacity-40'
              }
            >
              <Thumbnail picture={picture} />
              {/* The number is also what the keyboard moves a photo by. */}
              <Button
                slot="drag"
                aria-label={t({
                  message: `Move photo ${number}`,
                  comment: 'number is its place in order',
                })}
                className={
                  'absolute start-1 bottom-1 min-w-5 rounded bg-sheet/90 px-1 text-center text-2xs font-medium text-tint-words tabular-nums'
                }
              >
                {number}
              </Button>
              <div className="absolute end-1 top-1 flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-data-focus-visible:opacity-100 group-data-hovered:opacity-100">
                <Button
                  isDisabled={disabled}
                  aria-label={t`Turn photo ${ph({ number })}`}
                  onPress={() =>
                    onChange((now) =>
                      now.map((other) =>
                        other.id === picture.id
                          ? { ...other, turns: (other.turns + 1) % 4 }
                          : other,
                      ),
                    )
                  }
                  {...TILE_BUTTON}
                >
                  <TurnIcon size={13} />
                </Button>
                <Button
                  isDisabled={disabled}
                  aria-label={t`Remove photo ${ph({ number })}`}
                  onPress={() => onChange((now) => now.filter((other) => other.id !== picture.id))}
                  {...TILE_BUTTON}
                >
                  <CloseIcon size={13} />
                </Button>
              </div>
            </GridListItem>
          );
        }}
      </GridList>
    </I18nProvider>
  );
}

function Thumbnail({ picture }: { picture: Picture }) {
  const { t } = useLingui();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let shown = true;
    thumbnailOf(picture.file).then(
      (made) => shown && setUrl(made),
      () => shown && setFailed(true),
    );
    return () => {
      shown = false;
    };
  }, [picture.file]);

  if (failed) {
    return (
      <span
        title={t`This photo can’t be opened.`}
        className="absolute inset-0 grid place-items-center text-amber-700"
      >
        <WarningIcon size={18} aria-hidden={false} aria-label={t`This photo can’t be opened.`} />
      </span>
    );
  }
  if (!url) return <span className="absolute inset-0 bg-stone-300/50" />;
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      className="absolute inset-0 size-full object-contain transition-transform motion-reduce:transition-none"
      style={{ transform: `rotate(${picture.turns * 90}deg)` }}
    />
  );
}
