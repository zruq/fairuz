import { ContextMenu } from '@base-ui/react/context-menu';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { mergeBaseUiClassName } from './cn.ts';
import { CheckIcon } from './icons.tsx';

export const MenuRoot = BaseMenu.Root;
export const MenuTrigger = BaseMenu.Trigger;
export const MenuGroup = BaseMenu.Group;

interface MenuPopupProps extends ComponentPropsWithoutRef<typeof BaseMenu.Popup> {
  side?: 'top' | 'bottom';
  align?: 'start' | 'center' | 'end';
  /** What it stands at, where that is more than its button. */
  anchor?: ComponentPropsWithoutRef<typeof BaseMenu.Positioner>['anchor'];
  /**
   * For a button that shows what is chosen: where its words begin, in pixels from its start. The
   * words of the panel then stand right under them, and it is at least as wide as the button.
   */
  wordsAt?: number;
}

/** Where the words of a row without an icon begin, from the edge of the panel. */
const ROW_WORDS_AT = 18;

/**
 * Whether the keyboard goes back to the button of a menu: not from a message box, where the row that
 * was picked has just put something to write about.
 */
export const givesFocusBack = (): boolean => !document.activeElement?.closest('[data-message-box]');

/** Positioned, portalled menu panel. */
export function MenuPopup({
  className,
  side = 'bottom',
  align = 'end',
  anchor,
  wordsAt,
  ...props
}: MenuPopupProps) {
  const isUnderWords = wordsAt !== undefined;
  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner
        side={side}
        anchor={anchor}
        align={isUnderWords ? 'start' : align}
        alignOffset={isUnderWords ? wordsAt - ROW_WORDS_AT : 0}
        sideOffset={6}
        className="z-50 outline-none"
      >
        <BaseMenu.Popup
          className={mergeBaseUiClassName(
            `fairuz-sheet fairuz-menu max-w-80 ${isUnderWords ? 'min-w-(--anchor-width)' : 'min-w-54'} origin-(--transform-origin) transition-[scale,opacity] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none`,
            className,
          )}
          finalFocus={givesFocusBack}
          {...props}
        />
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

/** The same panel where a right click was. Its rows are the ones of a menu. */
export function ContextMenuPopup(props: ComponentPropsWithoutRef<typeof ContextMenu.Popup>) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Positioner className="z-50 outline-none">
        <ContextMenu.Popup className="fairuz-sheet fairuz-menu max-w-80 min-w-54" {...props} />
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  );
}

/** Something to do. In a menu either every row has an icon at its start, or none has. */
export function MenuItem({
  className,
  danger = false,
  ...props
}: ComponentPropsWithoutRef<typeof BaseMenu.Item> & {
  /** Deletes something. */
  danger?: boolean;
}) {
  return (
    <BaseMenu.Item
      data-danger={danger ? '' : undefined}
      className={mergeBaseUiClassName('fairuz-row', className)}
      {...props}
    />
  );
}

export function MenuGroupLabel({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof BaseMenu.GroupLabel>) {
  return (
    <BaseMenu.GroupLabel
      className={mergeBaseUiClassName('px-2.75 pt-1.5 pb-1 text-2xs text-stone-600', className)}
      {...props}
    />
  );
}

export function MenuSeparator(props: ComponentPropsWithoutRef<typeof BaseMenu.Separator>) {
  return <BaseMenu.Separator {...props} />;
}

export const MenuRadioGroup = BaseMenu.RadioGroup;

/** The tick at the end of a row, whose place is kept while it is not there. */
const TICK = 'fairuz-tick';

/** A choice in a `MenuRadioGroup`. Only the tick at its end says that it is the one. */
export function MenuRadioItem({
  className,
  icon,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof BaseMenu.RadioItem> & {
  /** What it is, where every row of a menu has it. */
  icon?: ReactNode;
}) {
  return (
    <BaseMenu.RadioItem
      className={mergeBaseUiClassName('fairuz-row is-ticked', className)}
      closeOnClick
      {...props}
    >
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
      <span className={TICK}>
        <BaseMenu.RadioItemIndicator>
          <CheckIcon size={15} />
        </BaseMenu.RadioItemIndicator>
      </span>
    </BaseMenu.RadioItem>
  );
}

/** Something that is on or off, with a check while it is on. */
export function MenuCheckboxItem({
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof BaseMenu.CheckboxItem>) {
  return (
    <BaseMenu.CheckboxItem
      className={mergeBaseUiClassName('fairuz-row is-ticked', className)}
      closeOnClick
      {...props}
    >
      {children}
      <span className={`${TICK} ms-auto`}>
        <BaseMenu.CheckboxItemIndicator>
          <CheckIcon size={15} />
        </BaseMenu.CheckboxItemIndicator>
      </span>
    </BaseMenu.CheckboxItem>
  );
}
