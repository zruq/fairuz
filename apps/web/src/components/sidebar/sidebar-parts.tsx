import { ContextMenu } from '@base-ui/react/context-menu';
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { keepOrder } from '../../state/recently-opened.ts';
import { Button } from '../ui/button.tsx';
import { ChevronRightIcon, MoreIcon } from '../ui/icons.tsx';
import { ContextMenuPopup, givesFocusBack, MenuPopup, MenuRoot, MenuTrigger } from '../ui/menu.tsx';
import { NameInput } from '../ui/name-input.tsx';
import { RunningText } from '../ui/running-text.tsx';
import './sidebar.css';

interface RowProps {
  /** An `<svg>`. */
  icon: ReactNode;
  /** A string is kept to its own direction. */
  name: ReactNode;
  /** Short words at its end: how many there are, a page, a status. */
  meta?: ReactNode;
  /** On screen, in a tab or beside it. */
  isOn?: boolean;
  title?: string | undefined;
  disabled?: boolean;
  onOpen?: () => void;
  /** Opens it in a tab that stays. */
  onKeep?: (() => void) | undefined;
}

function RowButton({ icon, name, meta, isOn, title, disabled, onOpen, onKeep }: RowProps) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      aria-current={isOn ? 'true' : undefined}
      onClick={onOpen}
      onDoubleClick={onKeep}
    >
      {icon}
      <span>
        <RunningText>{name}</RunningText>
      </span>
      {meta ? <small>{meta}</small> : null}
    </button>
  );
}

/** One line of the sidebar: what it is, its name, and one short fact. */
export function SideRow(props: RowProps) {
  return (
    <li className="side-row" data-on={props.isOn || undefined}>
      <RowButton {...props} />
    </li>
  );
}

/** One that can be renamed, with what can be done with it behind ⋯ and on a right click. */
export function SideRowWithMenu({
  rename,
  menuLabel,
  menu,
  children,
  ...row
}: RowProps & {
  name: string;
  rename: { label: string; maxLength: number; save: (name: string) => void };
  menuLabel: string;
  /** The rows of both menus. */
  menu: (startNaming: () => void) => ReactNode;
  /** Dialogs. */
  children?: ReactNode;
}) {
  const [isNaming, setNaming] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const items = menu(() => setNaming(true));
  // The name field after Rename, instead of what the menu hung on.
  const finalFocus = () => input.current ?? givesFocusBack();
  if (isNaming) {
    return (
      <li className="side-row">
        <Naming
          icon={row.icon}
          name={row.name}
          label={rename.label}
          maxLength={rename.maxLength}
          input={input}
          onDone={(name) => {
            setNaming(false);
            if (name) rename.save(name);
          }}
        />
      </li>
    );
  }
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={<li className="side-row" data-on={row.isOn || undefined} />}>
        <RowButton {...row} />
        <MenuRoot>
          <MenuTrigger
            aria-label={menuLabel}
            render={<Button variant="ghost" icon={<MoreIcon size={16} />} />}
          />
          <MenuPopup align="start" finalFocus={finalFocus}>
            {items}
          </MenuPopup>
        </MenuRoot>
        {children}
      </ContextMenu.Trigger>
      <ContextMenuPopup finalFocus={finalFocus}>{items}</ContextMenuPopup>
    </ContextMenu.Root>
  );
}

function Naming({
  icon,
  name,
  label,
  maxLength,
  input,
  onDone,
}: {
  icon: ReactNode;
  name: string;
  label: string;
  maxLength: number;
  input: RefObject<HTMLInputElement | null>;
  onDone: (name: string | null) => void;
}) {
  return (
    <div className="side-naming">
      {icon}
      <NameInput
        name={name}
        label={label}
        maxLength={maxLength}
        inputRef={input}
        onDone={onDone}
        className="fairuz-field"
      />
    </div>
  );
}

/** A list with its name over it, which leads to the page with all of them. */
export function SideSection({
  name,
  count,
  isOn = false,
  title,
  onAll,
  children,
}: {
  name: string;
  count?: number;
  isOn?: boolean;
  /** What a click on its name does. */
  title?: string;
  onAll?: () => void;
  children: ReactNode;
}) {
  const words = (
    <>
      {name}
      {count ? <span>{count}</span> : null}
    </>
  );
  return (
    <section aria-label={name}>
      {onAll ? (
        <button
          type="button"
          className="side-head"
          aria-current={isOn ? 'page' : undefined}
          title={title}
          onClick={onAll}
        >
          {words}
          <ChevronRightIcon size={12} className="rtl:-scale-x-100" />
        </button>
      ) : (
        <h2 className="side-head">{words}</h2>
      )}
      <ul>{children}</ul>
    </section>
  );
}

/**
 * The first few of a list whose last used come first. What is in sight stays where it is, so that a
 * click never moves the row that was clicked. One more is shown when only that one is left.
 */
export function useFirst<T>(items: readonly T[], keyOf: (item: T) => string, most: number): T[] {
  const shown = useRef<readonly string[]>([]);
  const first = useMemo(() => {
    const some = items.slice(0, items.length === most + 1 ? items.length : most);
    const byKey = new Map(some.map((item) => [keyOf(item), item]));
    return keepOrder(shown.current, [...byKey.keys()]).flatMap((key) => byKey.get(key) ?? []);
  }, [items, keyOf, most]);
  useEffect(() => {
    shown.current = first.map(keyOf);
  }, [first, keyOf]);
  return first;
}
