import type { TextCommand } from '@fairuz/contracts';
import { useLingui } from '@lingui/react/macro';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { copyPicture } from '../../lib/copy-picture.ts';
import { useTextMenu, type WordsRow } from '../../state/text-menu.ts';
import { CheckIcon } from './icons.tsx';

const EDGE = 8;
/** From the pointer, so that the words can still be read. */
const GAP = 12;
/** Keys that do nothing by themselves. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock']);
/** How long a row says that it is done. */
const DONE_MS = 1_200;
/** Named in `app.css`. */
const HIGHLIGHT = 'pointed-at';

type Clicked = NonNullable<ReturnType<typeof useTextMenu.getState>['clicked']>;

const close = () => useTextMenu.setState({ clicked: null });

/**
 * What a right click opens in any text field, and anywhere else on selected words, links and
 * pictures, and on any word that a plugin does something with. The focus stays in the field: a name
 * being changed is saved as soon as it loses it.
 */
export function TextContextMenu() {
  const clicked = useTextMenu((s) => s.clicked);
  const [said, say] = useState('');
  return createPortal(
    <>
      {clicked ? <Rows clicked={clicked} say={say} /> : null}
      {/* The focus is not in the menu, so a screen reader hears from here which row the arrows are on. */}
      <div aria-live="assertive" className="sr-only">
        {said}
      </div>
    </>,
    // Under the cover of a server that stopped, nothing can be seen or pressed.
    document.querySelector('dialog[open]') ?? document.body,
  );
}

interface Row {
  key: string;
  label: string;
  isOff?: boolean;
  isBusy?: boolean;
  isDone?: boolean;
  /** It says itself when the menu can go. */
  stays?: boolean;
  run: () => void;
}

function Rows({ clicked, say }: { clicked: Clicked; say: (label: string) => void }) {
  const { t } = useLingui();
  const { misspelling, link, picture, isField, can, x, y, isByKeyboard, words } = clicked;
  const forWords = useTextMenu((s) => s.forWords);
  const ref = useRef<HTMLDivElement>(null);

  const bridge = window.fairuz?.textMenu;
  const command = (name: TextCommand, label: string): Row => ({
    key: name,
    label,
    isOff: !can.includes(name),
    run: () => void bridge?.run(name),
  });
  const copy = command('copy', t`Copy`);
  const groups: Row[][] = [];
  if (misspelling) {
    const { word, suggestions } = misspelling;
    groups.push(
      suggestions.map((suggestion) => ({
        key: `=${suggestion}`,
        label: suggestion,
        run: () => void bridge?.replaceMisspelling(suggestion),
      })),
      [
        {
          key: 'add',
          label: t`Add to dictionary`,
          run: () => void bridge?.addToDictionary(word),
        },
      ],
    );
  }
  if (link) {
    groups.push([
      {
        key: 'open-link',
        label: t`Open link`,
        // The shell opens it in the learner's browser.
        run: () => void window.open(link, '_blank', 'noopener,noreferrer'),
      },
      {
        key: 'copy-link',
        label: t`Copy link`,
        run: () => void navigator.clipboard.writeText(link),
      },
    ]);
  }
  if (picture) {
    groups.push([
      { key: 'copy-picture', label: t`Copy picture`, run: () => void copyPicture(picture) },
    ]);
  }
  if (isField) {
    groups.push([
      command('cut', t`Cut`),
      copy,
      command('paste', t`Paste`),
      command('selectAll', t`Select all`),
    ]);
  } else if (!copy.isOff) groups.push([copy]);
  const { picked, isBusy, isDone, use } = useWordsRow(clicked);
  if (words) {
    groups.push(
      forWords.map((row) => {
        const isRowDone = isDone && picked === row.key;
        return {
          key: row.key,
          label: isRowDone && row.done ? row.done : row.label,
          isBusy,
          isDone: isRowDone,
          stays: true,
          run: () => void use(row),
        };
      }),
    );
  }
  /** The ones that do something, as the arrows go through them. */
  const rows = groups.flat().filter((row) => !row.isOff);
  const [active, setActive] = useState<string | undefined>(isByKeyboard ? rows[0]?.key : undefined);
  const at = rows.findIndex((row) => row.key === active);

  const label = rows[at]?.label ?? '';
  useEffect(() => {
    say(label);
    // In a window too low for all of it.
    ref.current?.querySelector('[data-highlighted]')?.scrollIntoView({ block: 'nearest' });
  }, [label, say]);
  useEffect(() => () => say(''), [say]);

  const pointedAt = words?.pointedAt;
  useEffect(() => {
    if (!pointedAt) return;
    CSS.highlights.set(HIGHLIGHT, new Highlight(pointedAt));
    return () => void CSS.highlights.delete(HIGHLIGHT);
  }, [pointedAt]);

  function pick(row: Row) {
    if (row.stays) setActive(row.key);
    else close();
    row.run();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.isComposing || MODIFIERS.has(event.key)) return;
    if (event.key === 'ArrowDown') setActive((rows[at + 1] ?? rows[0])?.key);
    else if (event.key === 'ArrowUp') setActive((rows[at - 1] ?? rows.at(-1))?.key);
    else if (event.key === 'Enter' && rows[at]) pick(rows[at]);
    else {
      close();
      // Any other key is for the field, where it replaces what is selected.
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  const onKeyDownRef = useRef(onKeyDown);
  onKeyDownRef.current = onKeyDown;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onKeyDownRef.current(event);
    const isInside = (event: Event) => ref.current?.contains(event.target as Node) ?? false;
    const onPress = (event: Event) => {
      if (!isInside(event)) {
        close();
        return;
      }
      // It is no press outside for what the field is in, which would close and take the field away.
      event.stopPropagation();
      // The focus stays where it is.
      if (event.type === 'mousedown') event.preventDefault();
    };
    const onWheel = (event: Event) => {
      if (!isInside(event)) close();
    };
    const passive = { capture: true, passive: true };
    // Before the field, where Enter may send a message and Escape may give up a change.
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('mousedown', onPress, true);
    window.addEventListener('wheel', onWheel, passive);
    // Elsewhere the focus says nothing: the preview a picture was clicked in closes, and takes it.
    if (isField) window.addEventListener('focusout', close);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('mousedown', onPress, true);
      window.removeEventListener('wheel', onWheel, passive);
      window.removeEventListener('focusout', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [isField]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.showPopover?.();
    const { offsetWidth: width, offsetHeight: height } = element;
    const isRtl = getComputedStyle(element).direction === 'rtl';
    const left = isRtl ? x - width : x;
    const below = y + GAP;
    const top = below + height + EDGE > window.innerHeight ? y - GAP - height : below;
    element.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE))}px`;
    element.style.top = `${Math.max(EDGE, top)}px`;
  }, [x, y]);

  return (
    <div
      ref={ref}
      // Over everything, also over the field of a formula, which is one itself; see `Floating`.
      popover="manual"
      role="menu"
      aria-label={t({
        message: 'Actions',
        comment: 'Name of the menu a right click opens on text, a link or a picture',
      })}
      onMouseLeave={() => setActive(undefined)}
      className="fairuz-sheet fairuz-menu fixed inset-auto max-h-[calc(100dvh-1rem)] max-w-80 min-w-48 overflow-y-auto"
    >
      {groups
        .filter((group) => group.length > 0)
        .map((group, index) => (
          <Fragment key={group[0]!.key}>
            {index > 0 ? <div role="separator" /> : null}
            {group.map((row) => (
              <button
                key={row.key}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className="fairuz-row"
                disabled={row.isOff}
                aria-disabled={row.isBusy || undefined}
                data-highlighted={row.key === active || undefined}
                onMouseMove={() => setActive(row.key)}
                onClick={() => pick(row)}
              >
                {row.isDone ? <CheckIcon size={14} /> : null}
                <bdi>{row.label}</bdi>
              </button>
            ))}
          </Fragment>
        ))}
    </div>
  );
}

/** What plugins do with the words of a right click, one after the other. */
function useWordsRow(clicked: Clicked) {
  const [used, setUsed] = useState<{ on: Clicked; key: string; isDone: boolean } | null>(null);
  const current = used?.on === clicked ? used : null;
  const isDone = current?.isDone ?? false;
  const isBusy = current !== null && !isDone;
  useEffect(() => {
    if (!isDone) return;
    const timer = window.setTimeout(close, DONE_MS);
    return () => window.clearTimeout(timer);
  }, [isDone]);

  async function use({ key, done, run }: WordsRow): Promise<void> {
    if (isBusy || (current && key === current.key) || !clicked.words) return;
    setUsed({ on: clicked, key, isDone: false });
    const { x, y, words } = clicked;
    const isDone = await run(words, { x, y });
    // It was closed meanwhile, and another may be open.
    if (useTextMenu.getState().clicked !== clicked) return;
    if (isDone && done) setUsed({ on: clicked, key, isDone: true });
    else close();
  }
  return { picked: current?.key, isBusy, isDone, use };
}
