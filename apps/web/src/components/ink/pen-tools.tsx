import { Popover } from '@base-ui/react/popover';
import { INK_COLORS, INK_SIZES, type InkColor } from '@fairuz/contracts';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useLayoutEffect, useRef, useState } from 'react';
import { INK_NAMES, toneOf } from '../../lib/ink/colors.ts';
import { MOD } from '../../lib/shortcuts.ts';
import type { FileInk } from '../../state/ink.ts';
import { usePenPreferences } from '../../state/pen-preferences.ts';
import { DrawButton, ToolButton } from '../pdf/reader-toolbar.tsx';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon, EraserIcon, MoreIcon, RedoIcon, UndoIcon } from '../ui/icons.tsx';
import { MenuItem, MenuPopup, MenuRoot, MenuTrigger } from '../ui/menu.tsx';
import type { Pen } from './use-pen.ts';

/** What all the tools take side by side, in CSS pixels. */
const ALL_TOOLS = 384;

const Line = () => <span className="mx-1 h-4 w-px shrink-0 bg-stone-200" aria-hidden />;

/** What there is to choose while the pen is on, in the toolbar of a reader. */
export function PenTools({
  pen,
  ink,
  pageNum,
  narrow,
}: {
  pen: Pen;
  ink: FileInk;
  /** The page being read, which is the one to erase. */
  pageNum: number;
  /** The toolbar has room for nothing else, so the way out is here. */
  narrow: boolean;
}) {
  const { t } = useLingui();
  const { atHand, color, pick } = usePenPreferences();
  const isPen = pen.tool === 'pen';
  // Words beside it are longer in some languages, so it goes by the room there is.
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(Infinity);
  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => setRoom(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  /** Then the thickness is with the inks, and Redo in the menu. */
  const isTight = narrow || room < ALL_TOOLS;
  const [isOpen, setIsOpen] = useState(false);
  const take = (next: InkColor) => {
    pick(next);
    pen.setTool('pen');
  };
  const onThisPage = ink.onPage(pageNum);
  const moreColors = t({ message: 'More colors', comment: 'Button beside the inks of a pen' });
  const moreLabel = t({ message: 'More', comment: 'Menu of the pen that draws on pages' });
  return (
    <div
      ref={box}
      role="toolbar"
      aria-label={t({ message: 'Pen', comment: 'The tools to draw on the pages of a file' })}
      className={`flex min-w-0 flex-1 items-center ${isTight ? '' : 'gap-0.5'}`}
    >
      <Popover.Root open={isOpen} onOpenChange={setIsOpen}>
        {atHand.map((one) => {
          const isChosen = isPen && color === one;
          return (
            <InkButton
              onDark={pen.onDark}
              key={one}
              color={one}
              chosen={isChosen}
              // The one in hand, once more: another ink in its place.
              onClick={() => (isChosen ? setIsOpen(!isOpen) : take(one))}
            />
          );
        })}
        <Popover.Trigger
          aria-label={moreColors}
          title={moreColors}
          render={<Button variant="ghost" icon={<ChevronDownIcon size={11} />} className="w-5" />}
        />
        <Popover.Portal>
          <Popover.Positioner
            side="bottom"
            align="end"
            sideOffset={8}
            className="z-50 outline-none"
          >
            <Popover.Popup className="fairuz-sheet p-2">
              <div
                role="group"
                aria-label={t({ message: 'Colors', comment: 'The inks of a pen' })}
                className="grid grid-cols-5 gap-1"
              >
                {INK_COLORS.map((one) => (
                  <InkButton
                    onDark={pen.onDark}
                    key={one}
                    color={one}
                    chosen={isPen && color === one}
                    large
                    onClick={() => {
                      take(one);
                      setIsOpen(false);
                    }}
                  />
                ))}
              </div>
              {isTight ? (
                <div className="mt-2 flex justify-center gap-1 border-t border-stone-200 pt-2">
                  <Thickness pen={pen} />
                </div>
              ) : null}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {isTight ? null : (
        <>
          <Line />
          <Thickness pen={pen} />
        </>
      )}
      {isTight ? null : <Line />}
      <ToolButton
        aria-label={t`Eraser`}
        title={t`Eraser`}
        aria-pressed={!isPen}
        onClick={() => pen.setTool(isPen ? 'eraser' : 'pen')}
      >
        <EraserIcon size={15} />
      </ToolButton>
      {isTight ? null : <Line />}
      <ToolButton
        aria-label={t`Undo`}
        title={t({
          message: `Undo (${ph({ shortcut: `${MOD}Z` })})`,
          comment: 'shortcut is a keyboard shortcut such as Ctrl+Z',
        })}
        disabled={!pen.undo}
        onClick={() => pen.undo?.()}
      >
        <UndoIcon size={15} />
      </ToolButton>
      {isTight ? null : (
        <ToolButton
          aria-label={t`Redo`}
          title={t({
            message: `Redo (${ph({ shortcut: `${MOD}Shift+Z` })})`,
            comment: 'shortcut is a keyboard shortcut such as Ctrl+Shift+Z',
          })}
          disabled={!pen.redo}
          onClick={() => pen.redo?.()}
        >
          <RedoIcon size={15} />
        </ToolButton>
      )}
      <MenuRoot>
        <MenuTrigger
          aria-label={moreLabel}
          render={<Button variant="ghost" icon={<MoreIcon size={15} />} />}
        />
        <MenuPopup align="end">
          {isTight ? (
            <MenuItem disabled={!pen.redo} onClick={() => pen.redo?.()}>
              <RedoIcon size={14} />
              <Trans>Redo</Trans>
            </MenuItem>
          ) : null}
          <MenuItem danger disabled={onThisPage.length === 0} onClick={() => pen.erase(onThisPage)}>
            <EraserIcon size={14} />
            <Trans comment="Erases all that the learner drew on the page being read">
              Erase this page
            </Trans>
          </MenuItem>
        </MenuPopup>
      </MenuRoot>
      {narrow ? (
        <div className="ms-auto">
          <DrawButton on onToggle={pen.putAway} />
        </div>
      ) : null}
    </div>
  );
}

function InkButton({
  color,
  onDark,
  chosen,
  large = false,
  onClick,
}: {
  color: InkColor;
  onDark: boolean;
  chosen: boolean;
  large?: boolean;
  onClick: () => void;
}) {
  const { t } = useLingui();
  const name = t(INK_NAMES[color]);
  return (
    <ToolButton
      aria-label={name}
      title={name}
      aria-pressed={chosen}
      onClick={onClick}
      className={large ? 'size-9' : ''}
    >
      {/* As it will look where it is drawn. Ink for paper needs some paper round it in the dark. */}
      <span
        className={`rounded-full ${onDark ? '' : 'dark:shadow-[0_0_0_1.5px_rgb(255_255_255/0.75)]'} ${large ? 'size-5.5' : 'size-3.5'}`}
        style={{ background: toneOf(color, onDark) }}
      />
    </ToolButton>
  );
}

function Thickness({ pen }: { pen: Pen }) {
  const { t } = useLingui();
  const { size, setSize } = usePenPreferences();
  const names = [
    t({ message: 'Fine', context: 'pen' }),
    t({ message: 'Medium', context: 'pen' }),
    t({ message: 'Bold', context: 'pen' }),
  ];
  return INK_SIZES.map((one, i) => (
    <ToolButton
      key={one}
      aria-label={names[i]}
      title={names[i]}
      aria-pressed={pen.tool === 'pen' && size === one}
      onClick={() => {
        setSize(one);
        pen.setTool('pen');
      }}
    >
      <svg width={16} height={16} viewBox="0 0 16 16" fill="none" aria-hidden>
        <path
          d="M2.5 10.5c2-5 4-5 5.5-2.5s3.5 2.5 5.5-2.5"
          stroke="currentColor"
          strokeWidth={[1.1, 2, 3.4][i]}
          strokeLinecap="round"
        />
      </svg>
    </ToolButton>
  ));
}
