import {
  type AddedPlugin,
  defaultTitleNumber,
  type PluginJson,
  type PluginJsonKind,
} from '@fairuz/contracts';
import type * as api from 'fairuz';
import type { PluginCode } from 'fairuz';
import type { NextOfItemKind, Work } from 'fairuz/next';
import { isValidElement } from 'react';
import { i18n } from '../../i18n/i18n.ts';
import type { ItemKind, ItemOpener, PageButtonPlace, Plugin, PluginTool } from '../plugin.ts';
import { iconFrom, mainIcon } from './icon.tsx';
import { countedWith, wordsOf } from './words.ts';

type Icon = ItemKind['icon'];

/**
 * A plugin from outside as the app has its own: what `plugin.json` says, joined with the code.
 * Without the code only its words and icons are there, for what it saved and did before.
 */
export function joined(
  { json, icons }: { json: PluginJson; icons: AddedPlugin['icons'] },
  code: PluginCode | null,
): Plugin {
  const iconOf = (file: string | undefined): Icon => iconFrom(file && icons[file]);
  return {
    id: json.id,
    name: wordsOf(json.name),
    ...(json.about && { about: wordsOf(json.about) }),
    ...(json.picture && { picture: icons[json.picture] }),
    icon: iconOf(mainIcon(json)),
    aids: Object.fromEntries(
      Object.entries(json.aids).map(([name, { label }]) => [name, wordsOf(label)]),
    ),
    items: Object.fromEntries(
      Object.entries(json.items).map(([name, kind]) => [
        name,
        { ...sayingOf(kind, iconOf(kind.icon), json), ...(code?.items?.[name] ?? NOT_RUNNING) },
      ]),
    ),
    ...(code?.page && { page: { ...code.page, icon: iconOf(json.icon) } }),
    ...(code?.homeWidget && { homeWidget: code.homeWidget }),
    ...(code?.header && { header: code.header }),
    ...(json.drawing && { drawing: json.drawing }),
    ...(code?.ownData && { ownData: code.ownData }),
    selection: Object.fromEntries(
      Object.entries(json.selection).flatMap(([name, { label, icon, done, alsoIn }]) => {
        const action = code?.selection?.[name];
        if (!action) return [];
        const words = { label: wordsOf(label), ...(done && { done: wordsOf(done) }) };
        return [[name, { ...words, icon: iconOf(icon), alsoIn, action }]];
      }),
    ),
    tools: Object.fromEntries(
      json.tools.map(({ name, label, doing }) => [
        name,
        {
          label: wordsOf(label),
          ...(doing && { doing: wordsOf(doing) }),
          run: (code?.tools?.[name] as PluginTool['run']) ?? notRunning,
        },
      ]),
    ),
  };
}

/** Of a plugin that is off or gone. Nothing opens its items then. */
const NOT_RUNNING: api.ItemKind = { version: 0, View: () => null };
const notRunning = () => Promise.reject(new Error('This plugin is not running.'));

type Saying = Omit<ItemKind, keyof api.ItemKind>;

function sayingOf(kind: PluginJsonKind, icon: Icon, { id, aids }: PluginJson): Saying {
  const opener = ({ message, aid }: NonNullable<PluginJsonKind['askForNew']>): ItemOpener => ({
    message: wordsOf(message),
    // An aid of the plugin itself goes by its name alone, and before one of ours.
    ...(aid ? { skillId: Object.hasOwn(aids, aid) ? `${id}/${aid}` : aid } : {}),
  });
  const name = wordsOf(kind.name);
  const { inNote } = kind;
  const caption = inNote && wordsOf(inNote.caption);
  return {
    icon,
    name,
    plural: wordsOf(kind.plural),
    create: wordsOf(kind.create),
    ...(kind.about && { about: wordsOf(kind.about) }),
    ...(kind.askForNew && { askForNew: opener(kind.askForNew) }),
    ...(kind.openers && { openers: kind.openers.map(opener) }),
    readable: kind.readable,
    counted: (count) => countedWith(kind.counted, count),
    defaultTitle: kind.name.en,
    displayTitle: (item) => {
      if (item.inNote)
        return caption && item.title === inNote.caption.en ? i18n._(caption) : item.title;
      const number = defaultTitleNumber(item.title, kind.name.en);
      if (number === null) return item.title;
      return number === 1 ? i18n._(name) : `${i18n._(name)} ${i18n.number(number)}`;
    },
    ...(inNote && {
      inNote: {
        label: wordsOf(inNote.label),
        hint: wordsOf(inNote.hint),
        keywords: inNote.keywords,
        defaultTitle: inNote.caption.en,
        minWidth: inNote.minWidth,
      },
    }),
  };
}

/** All that each part of it can have. */
const IN_PLUGIN: Record<keyof PluginCode, true> = {
  items: true,
  ownData: true,
  page: true,
  homeWidget: true,
  header: true,
  selection: true,
  tools: true,
};
const IN_KIND: Record<keyof api.ItemKind, true> = {
  version: true,
  upgrade: true,
  View: true,
  hasFind: true,
  toMarkdown: true,
  toImage: true,
  isEmpty: true,
  topicsOf: true,
  hasCover: true,
  scrolls: true,
  carryOver: true,
  next: true,
};
const IN_NEXT: Record<keyof NextOfItemKind, true> = {
  marginNotes: true,
  NoteView: true,
  days: true,
  changeDay: true,
  DayView: true,
  work: true,
  standing: true,
  Look: true,
  hasOwnToChat: true,
};
const IN_WORK: Record<keyof Work, true> = {
  parts: true,
  finish: true,
  quizTaken: true,
};

const unknownIn = (what: string, given: object, known: Record<string, true>): string[] =>
  Object.keys(given)
    .filter((name) => !Object.hasOwn(known, name))
    .map((name) => `${what} has “${name}”, which is not one of ${Object.keys(known).join(', ')}.`);

/** What `plugin.tsx` gives, as somebody may have written it. */
interface Given {
  items?: Record<string, Record<string, unknown> | null>;
  ownData?: Record<string, unknown> | null;
  page?: { View?: unknown; buttons?: unknown } | null;
  homeWidget?: { View?: unknown } | null;
  header?: { View?: unknown } | null;
  selection?: Record<string, { run?: unknown; View?: unknown } | null>;
  tools?: Record<string, unknown>;
}

const PLACES: Record<PageButtonPlace, true> = { projects: true, days: true };

/** Also one that React made of another, such as with `memo`. What is drawn with one is none. */
const isComponent = (value: unknown): boolean =>
  typeof value === 'function' ||
  (typeof value === 'object' && value !== null && '$$typeof' in value && !isValidElement(value));

/**
 * What `plugin.json` names and the code does not have, or the other way round, and what in the code
 * could not work. Null when nothing.
 */
export function mismatchOf(json: PluginJson, code: unknown): string | null {
  if (typeof code !== 'object' || code === null) {
    return 'plugin.tsx has to give a plugin: export default definePlugin({ … })';
  }
  const { items, tools, selection, ownData, page, ...others } = code as Given;
  const compare = (what: string, named: readonly string[], made: object | undefined) => [
    ...named
      .filter((name) => !Object.hasOwn(made ?? {}, name))
      .map((name) => `plugin.json has ${what} “${name}”, and plugin.tsx does not.`),
    ...Object.keys(made ?? {})
      .filter((name) => !named.includes(name))
      .map((name) => `plugin.tsx has ${what} “${name}”, and plugin.json does not.`),
  ];
  const needsView = (what: string, { View }: { View?: unknown }) =>
    isComponent(View) ? [] : [`${what} needs a View, which is a component.`];
  const buttons = page?.buttons ?? [];
  const wrong = [
    ...unknownIn('plugin.tsx', code, IN_PLUGIN),
    ...compare('the item', Object.keys(json.items), items),
    ...compare(
      'the tool',
      json.tools.map(({ name }) => name),
      tools,
    ),
    ...compare('the button for a passage', Object.keys(json.selection), selection),
    ...Object.entries(items ?? {}).flatMap(([name, kind]) => [
      ...unknownIn(`The item “${name}”`, kind ?? {}, IN_KIND),
      ...problemsOfFormat(`The item “${name}”`, kind ?? {}),
      ...needsView(`The item “${name}”`, kind ?? {}),
      ...problemsOfNext(`The item “${name}”`, kind?.next),
    ]),
    ...problemsOfWorkIn(json, items),
    ...(ownData === undefined ? [] : problemsOfFormat('ownData', ownData ?? {})),
    ...(page === undefined ? [] : needsView('page', page ?? {})),
    ...problemsOfButtons(buttons),
    ...(['homeWidget', 'header'] as const).flatMap((name) =>
      others[name] === undefined ? [] : needsView(name, others[name] ?? {}),
    ),
    ...Object.entries(selection ?? {}).flatMap(([name, action]) =>
      typeof action?.run === 'function' || isComponent(action?.View)
        ? []
        : [`The button for a passage “${name}” needs \`run\`, or a View, which is a component.`],
    ),
    ...Object.entries(tools ?? {}).flatMap(([name, run]) =>
      typeof run === 'function' ? [] : [`The tool “${name}” has to be a function.`],
    ),
  ];
  return wrong.length > 0 ? wrong.join('\n') : null;
}

function problemsOfButtons(buttons: unknown): string[] {
  const all: unknown[] = Array.isArray(buttons) ? buttons : [null];
  return all.every((place) => typeof place === 'string' && Object.hasOwn(PLACES, place))
    ? []
    : [`page has \`buttons\` that are not some of ${Object.keys(PLACES).join(', ')}.`];
}

/** What may still change has names of its own. */
function problemsOfNext(what: string, next: unknown): string[] {
  if (next === undefined) return [];
  if (typeof next !== 'object' || next === null)
    return [`\`next\` of ${what} has to be an object.`];
  const given = next as Record<keyof NextOfItemKind, unknown>;
  const needs = (name: keyof NextOfItemKind, other: keyof NextOfItemKind, so: string) =>
    given[name] !== undefined && given[other] === undefined
      ? [`${what} has a \`${name}\` and no \`${other}\`, so there is nothing to ${so}.`]
      : [];
  return [
    ...unknownIn(`\`next\` of ${what}`, next, IN_NEXT),
    ...(['marginNotes', 'days', 'changeDay', 'standing'] as const).flatMap((name) =>
      given[name] === undefined || typeof given[name] === 'function'
        ? []
        : [`\`${name}\` of ${what} has to be a function.`],
    ),
    ...(['NoteView', 'DayView', 'Look'] as const).flatMap((name) =>
      given[name] === undefined || isComponent(given[name])
        ? []
        : [`\`${name}\` of ${what} has to be a component.`],
    ),
    ...problemsOfWork(what, given.work),
    ...needs('NoteView', 'marginNotes', 'draw'),
    ...needs('DayView', 'days', 'draw'),
    ...needs('changeDay', 'days', 'change'),
  ];
}

function problemsOfWork(what: string, work: unknown): string[] {
  if (work === undefined) return [];
  if (typeof work !== 'object' || work === null)
    return [`\`work\` of ${what} has to be an object.`];
  const given = work as Record<string, unknown>;
  return [
    ...unknownIn(`\`work\` of ${what}`, work, IN_WORK),
    ...Object.keys(IN_WORK).flatMap((name) =>
      typeof given[name] === 'function'
        ? []
        : [`\`work\` of ${what} needs \`${name}\`, which is a function.`],
    ),
  ];
}

/** A recipe for work that nobody can begin, or a tool that would never be there. */
function problemsOfWorkIn({ items, tools }: PluginJson, code: Given['items']): string[] {
  const hasWork = (kind: string) =>
    (code?.[kind]?.next as NextOfItemKind | undefined)?.work !== undefined;
  const isAnywhere = Object.keys(items).some(hasWork);
  return [
    ...Object.entries(items).flatMap(([kind, { next }]) =>
      next?.workRecipe && !hasWork(kind)
        ? [`plugin.json has a workRecipe for “${kind}”, and that has no \`work\` in plugin.tsx.`]
        : [],
    ),
    ...tools.flatMap(({ name, next }) =>
      next?.onlyAtWork && !isAnywhere
        ? [`The tool “${name}” is onlyAtWork, and no item has \`work\` in plugin.tsx.`]
        : [],
    ),
  ];
}

const OF_FORMAT = ['upgrade', 'toMarkdown', 'toImage', 'isEmpty', 'topicsOf', 'carryOver'];

function problemsOfFormat(what: string, format: Record<string, unknown>): string[] {
  const { version } = format;
  return [
    ...(Number.isInteger(version) && (version as number) > 0
      ? []
      : [`${what} needs a version: 1, 2, …`]),
    ...OF_FORMAT.filter(
      (name) => format[name] !== undefined && typeof format[name] !== 'function',
    ).map((name) => `\`${name}\` of ${what} has to be a function.`),
  ];
}
