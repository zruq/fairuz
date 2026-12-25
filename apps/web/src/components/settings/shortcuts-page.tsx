import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { dirOf } from '../../i18n/i18n.ts';
import { useFormatters } from '../../i18n/format.ts';
import { isMac } from '../../lib/shortcuts.ts';
import { SettingsCard } from './settings-section.tsx';

/** `Mod` is Ctrl, or ⌘ on a Mac. `Next` and `Previous` are the arrows, which follow the language. */
type Key = string;
/** What it does, and the keys for it. More than one way is for each of the things it names. */
type Shortcut = [what: MessageDescriptor, ...ways: Key[][]];

/**
 * The keys that nothing on the screen names, or only once the pointer is on it. What every app has
 * (`Ctrl+C`) is left out, and so are the formats of a note, which stand beside their buttons.
 * A key that is added or changed in the code belongs in here too.
 */
const GROUPS: [title: MessageDescriptor, shortcuts: Shortcut[]][] = [
  [
    msg({ message: 'Anywhere', comment: 'Over a list of keyboard shortcuts' }),
    [
      [msg({ message: 'Search', context: 'keyboard shortcut' }), ['Mod', 'K']],
      [msg`Settings`, ['Mod', ',']],
      [msg`Larger or smaller`, ['Mod', '+'], ['Mod', '−']],
      [msg`Usual size`, ['Mod', '0']],
      [msg`Start without added plugins`, ['Mod', 'Alt', 'Shift', 'R']],
      [msg`Close the window`, ['Mod', 'Shift', 'W']],
    ],
  ],
  [
    msg({ message: 'In the chat', comment: 'Over a list of keyboard shortcuts' }),
    [
      [msg({ message: 'Send', context: 'keyboard shortcut' }), ['Enter']],
      [msg`New line`, ['Shift', 'Enter']],
      [msg`Ask for something, or add it`, ['/']],
      [msg`Mention a file, note or chat`, ['@']],
      [
        // While writing, a Mac has these keys for the paragraphs of the text.
        isMac
          ? msg`Your previous or next message, while you read`
          : msg`Your previous or next message`,
        ['Alt', '↑'],
        ['Alt', '↓'],
      ],
      [msg`Open the chat in a tab, or beside`, ['Mod', 'Shift', 'F']],
    ],
  ],
  [
    msg({ message: 'In a file', comment: 'Over a list of keyboard shortcuts' }),
    [
      [msg`Previous or next page`, ['Previous'], ['Next']],
      [msg`Larger or smaller`, ['Mod', '+'], ['Mod', '−']],
      [msg`Usual size`, ['Mod', '0']],
      [msg`Select an area over text`, ['Alt', 'Drag']],
      [msg`Undo or redo what you drew`, ['Mod', 'Z'], ['Mod', 'Shift', 'Z']],
    ],
  ],
  [
    msg({ message: 'In a project', comment: 'Over a list of keyboard shortcuts' }),
    [
      [msg`Find in the file or note`, ['Mod', 'F']],
      [msg`Show or hide the sidebar`, ['Mod', 'B']],
      [msg`Previous or next tab`, ['Ctrl', 'Shift', 'Tab'], ['Ctrl', 'Tab']],
      [msg`Go to a tab by its place`, ['Mod', '1…9']],
      [msg`Close tab`, ['Mod', 'W']],
      [msg`Reopen closed tab`, ['Mod', 'Shift', 'T']],
    ],
  ],
  [
    msg({ message: 'In a quiz', comment: 'Over a list of keyboard shortcuts' }),
    [
      [msg`Pick an answer`, ['A, B…'], ['1, 2…']],
      [msg`Grade a written answer`, ['Mod', 'Enter']],
    ],
  ],
];

const DRAG = msg({ message: 'drag', comment: 'After a key: hold it, and drag with the mouse' });
const ON_A_MAC: Record<Key, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Mod: '⌘', Enter: '↩' };
/** A Mac writes them in this order. */
const MAC_ORDER = ['Ctrl', 'Alt', 'Shift', 'Mod'];

/** The keys of one way to do it, in the order and with the signs of this computer. */
export function keysToShow(keys: readonly Key[], onMac: boolean, isRtl: boolean): string[] {
  const forward = isRtl ? '←' : '→';
  const named: Record<Key, string> = {
    Mod: 'Ctrl',
    ...(onMac ? ON_A_MAC : {}),
    Next: forward,
    Previous: forward === '→' ? '←' : '→',
  };
  const place = (key: Key) => (MAC_ORDER.indexOf(key) + MAC_ORDER.length) % MAC_ORDER.length;
  const isHeld = (key: Key) => MAC_ORDER.includes(key);
  const held = keys.filter(isHeld);
  if (onMac) held.sort((a, b) => place(a) - place(b));
  return [...held, ...keys.filter((key) => !isHeld(key))].map((key) => named[key] ?? key);
}

/** Which groups stand under each other, by their place above. */
const COLUMNS = [[0, 3], [1, 4], [2]];

/** Every shortcut there is to know, to read and not to change. */
export function ShortcutsPage() {
  const { t } = useLingui();
  const isRtl = dirOf(useFormatters().locale) === 'rtl';
  return (
    <div className="ov-cards">
      {COLUMNS.map((places) => (
        <div key={places.join()} className="ov-stack">
          {places
            .map((place) => GROUPS[place]!)
            .map(([title, shortcuts]) => (
              <SettingsCard key={title.id} title={t(title)}>
                <dl className="set-keys">
                  {shortcuts.map(([what, ...ways]) => (
                    <div key={what.id}>
                      <dt>{t(what)}</dt>
                      <dd className="flex shrink-0 flex-wrap items-center justify-end gap-x-2.5 gap-y-1">
                        {ways.map((keys) => (
                          // Keys are read from left to right, and two ways in the order of the words.
                          <span key={keys.join()} dir="ltr" className="flex items-center gap-1">
                            {keysToShow(keys, isMac, isRtl).map((key) =>
                              key === 'Drag' ? (
                                <span key={key} className="ms-0.5 text-xs text-stone-600">
                                  {t(DRAG)}
                                </span>
                              ) : (
                                <kbd
                                  key={key}
                                  className="flex h-6 min-w-6 items-center justify-center rounded-[8px] bg-tint px-1.75 font-sans text-xs font-medium text-tint-words [corner-shape:squircle]"
                                >
                                  {key}
                                </kbd>
                              ),
                            )}
                          </span>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </SettingsCard>
            ))}
        </div>
      ))}
    </div>
  );
}
