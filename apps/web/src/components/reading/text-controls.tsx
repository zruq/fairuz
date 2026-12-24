import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { TextSettings } from '@fairuz/contracts';
import { useFormatters } from '../../i18n/format.ts';
import { TEXT_SIZES, USUAL_TEXT } from '../../lib/text-style.ts';
import { useReadingPreferences } from '../../state/reading-preferences.ts';
import { ToolButton } from '../pdf/reader-toolbar.tsx';
import { ChevronDownIcon, MinusIcon, PlusIcon } from '../ui/icons.tsx';
import {
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu.tsx';
import { Button } from '../ui/button.tsx';

/** How text is set: its size, font and spacing. The same for every file. */
export function TextControls({
  narrow,
  onStep,
  drawings,
  hasNoRoom,
  onRead,
}: {
  narrow: boolean;
  onStep: (direction: 1 | -1) => void;
  /**
   * What was drawn in the chapter being read. While it is shown, only the size of the text changes,
   * and that no further than there is room.
   */
  drawings: 'none' | 'shown' | 'aside';
  /** Asked for larger text then, the reader says why there is none, also at the largest size. */
  hasNoRoom: boolean;
  onRead: { with: () => void; without: () => void };
}) {
  const { t } = useLingui();
  const format = useFormatters();
  const { size, font, spacing } = useReadingPreferences((s) => s.text);
  const setText = useReadingPreferences((s) => s.setText);
  const smaller = t({ message: 'Smaller text', comment: 'Button in the reader of an e-book' });
  const larger = t({ message: 'Larger text', comment: 'Button in the reader of an e-book' });
  const percent = (value: number) =>
    format.number(value / USUAL_TEXT.size, { style: 'percent', maximumFractionDigits: 0 });

  return (
    <>
      {narrow ? null : (
        <ToolButton
          aria-label={smaller}
          title={smaller}
          disabled={size <= TEXT_SIZES[0]!}
          onClick={() => onStep(-1)}
        >
          <MinusIcon size={14} />
        </ToolButton>
      )}
      <MenuRoot>
        <MenuTrigger
          aria-label={t({
            message: `Text: ${ph({ size: percent(size) })}`,
            comment:
              'Button that opens the size, font and spacing of an e-book; the size is a percentage',
          })}
          render={
            <Button
              variant="ghost"
              more={<ChevronDownIcon size={11} />}
              className="min-w-16 px-1.5 tabular-nums"
            />
          }
        >
          {percent(size)}
        </MenuTrigger>
        <MenuPopup align="end" className="max-h-(--available-height) overflow-y-auto">
          <MenuGroup>
            <MenuGroupLabel>
              <Trans comment="Font of the text of an e-book">Font</Trans>
            </MenuGroupLabel>
            <MenuRadioGroup
              value={font}
              onValueChange={(value) => setText({ font: value as TextSettings['font'] })}
            >
              <MenuRadioItem value="book">
                <Trans comment="Font of an e-book or a web page: the one it asks for">
                  Original
                </Trans>
              </MenuRadioItem>
              <MenuRadioItem value="serif" className="font-reading">
                <Trans comment="Font of an e-book: letters with small strokes at their ends, as in most printed books">
                  Serif
                </Trans>
              </MenuRadioItem>
              <MenuRadioItem value="sans" className="font-sans">
                <Trans comment="Font of an e-book: plain letters, without small strokes at their ends">
                  Sans-serif
                </Trans>
              </MenuRadioItem>
            </MenuRadioGroup>
          </MenuGroup>
          <MenuSeparator />
          <MenuGroup>
            <MenuGroupLabel>
              <Trans comment="Space between the lines and words of an e-book">Spacing</Trans>
            </MenuGroupLabel>
            <MenuRadioGroup
              value={spacing}
              onValueChange={(value) => setText({ spacing: value as TextSettings['spacing'] })}
            >
              <MenuRadioItem value="normal">
                <Trans comment="Space between the lines and words of an e-book">Normal</Trans>
              </MenuRadioItem>
              <MenuRadioItem value="wide">
                <Trans comment="Space between the lines and words of an e-book">Wide</Trans>
              </MenuRadioItem>
              <MenuRadioItem value="extra">
                <Trans comment="Space between the lines and words of an e-book">Extra wide</Trans>
              </MenuRadioItem>
            </MenuRadioGroup>
          </MenuGroup>
          {drawings === 'shown' ? (
            <>
              <MenuSeparator />
              <p className="max-w-60 px-2 pt-1 pb-1.5 text-xs text-pretty text-stone-600">
                <Trans comment="In the menu with the font and spacing of an e-book, while the reader is in a chapter with drawings">
                  The text here keeps its font and spacing, because you drew in it.
                </Trans>
              </p>
              <MenuItem onClick={onRead.without}>
                <Trans comment="In the menu with the font and spacing of an e-book: puts the drawings of this chapter aside">
                  Read without the drawings
                </Trans>
              </MenuItem>
            </>
          ) : drawings === 'aside' ? (
            <>
              <MenuSeparator />
              <MenuItem onClick={onRead.with}>
                <Trans comment="In the menu with the font and spacing of an e-book, and a button: shows the drawings of this chapter again">
                  Show the drawings
                </Trans>
              </MenuItem>
            </>
          ) : null}
        </MenuPopup>
      </MenuRoot>
      {narrow ? null : (
        <ToolButton
          aria-label={larger}
          title={larger}
          disabled={size >= TEXT_SIZES.at(-1)! && !hasNoRoom}
          onClick={() => onStep(1)}
        >
          <PlusIcon size={14} />
        </ToolButton>
      )}
    </>
  );
}
