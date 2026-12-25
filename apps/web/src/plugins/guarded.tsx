import type { MessageDescriptor } from '@lingui/core';
import type { ComponentProps } from 'react';
import { Contained } from '../components/contained.tsx';
import { FileIcon } from '../components/ui/icons.tsx';
import { i18n } from '../i18n/i18n.ts';
import { writeDown } from './added/errors.ts';
import type { ItemKind, ItemOpener, Plugin } from './plugin.ts';

/**
 * A plugin as core uses it: what it says about its items, and its icons, are asked for in
 * lists, menus and names all over the window, and an answer that fails must not take those down. So
 * each has one of core's that takes its place, also what there is to say in a new chat. What a
 * plugin draws has a place of its own, where `PluginPart` says that it stopped. The rest is caught
 * where it is called: `toMarkdown`, `carryOver`, `toImage`, what a view gives to save, and tools.
 */
export function guarded(plugin: Plugin): Plugin {
  const { id, items, page } = plugin;
  return {
    ...plugin,
    ...(items && {
      items: Object.fromEntries(
        Object.entries(items).map(([name, kind]) => [name, guardedKind(id, kind)]),
      ),
    }),
    ...(page && { page: { ...page, icon: guardedIcon(id, page.icon) } }),
  };
}

function guardedKind(pluginId: string, kind: ItemKind): ItemKind {
  const { counted, displayTitle, isEmpty } = kind;
  return {
    ...kind,
    // Asked for each time: whether there are words in it can depend on the language.
    get openers() {
      return goodOpeners(kind.openers);
    },
    // Without words to send, the button makes an empty one.
    get askForNew() {
      return kind.askForNew && goodOpeners([kind.askForNew])[0];
    },
    icon: guardedIcon(pluginId, kind.icon),
    counted: answering(
      pluginId,
      counted,
      isText,
      (count) => `${i18n._(kind.plural)}: ${i18n.number(count)}`,
    ),
    displayTitle: answering(pluginId, displayTitle, isText, ({ title }) => title),
    // Something may be in it, so nothing removes it for being empty.
    ...(isEmpty && { isEmpty: answering(pluginId, isEmpty, isBoolean, () => false) }),
  };
}

/** Those that have words, each once. Without any there are core's own. */
function goodOpeners(openers: unknown): ItemOpener[] {
  if (!Array.isArray(openers)) return [];
  const said = new Set<string>();
  return (openers as (Partial<ItemOpener> | null | undefined)[]).flatMap((opener) => {
    const words = wordsOf(opener?.message);
    if (!words || said.has(words)) return [];
    said.add(words);
    const { message, skillId } = opener!;
    return [{ message: message!, ...(isText(skillId) && skillId && { skillId }) }];
  });
}

function wordsOf(message: unknown): string | null {
  try {
    const words: unknown = i18n._(message as MessageDescriptor);
    return isText(words) && words.trim() ? words : null;
  } catch {
    return null;
  }
}

const isText = (answer: unknown): answer is string => typeof answer === 'string';
const isBoolean = (answer: unknown): answer is boolean => typeof answer === 'boolean';

/** Asks a plugin, and takes core's own answer when that throws or makes no sense. */
function answering<A extends unknown[], R>(
  pluginId: string,
  ask: (...about: A) => R,
  makesSense: (answer: unknown) => answer is R,
  otherwise: (...about: A) => R,
): (...about: A) => R {
  let hasSaid = false;
  return (...about) => {
    try {
      const answer: unknown = ask(...about);
      if (makesSense(answer)) return answer;
      throw new TypeError(`This is no answer: ${typeof answer}`);
    } catch (err) {
      // Lists ask again and again.
      if (!hasSaid) {
        console.error('[fairuz] a plugin could not answer:', err);
        writeDown(err, { pluginId });
      }
      hasSaid = true;
      return otherwise(...about);
    }
  };
}

type Icon = ItemKind['icon'];

function guardedIcon(pluginId: string, Shown: Icon): Icon {
  return function PluginIcon(props: ComponentProps<Icon>) {
    return (
      <Contained pluginId={pluginId} instead={() => <FileIcon {...props} />}>
        <Shown {...props} />
      </Contained>
    );
  };
}
