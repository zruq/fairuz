import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  AIDS_TO_START,
  OWN_DATA_KIND,
  manifestOf,
  type PluginJson,
  PLUGIN_AID_MAKES,
  type PluginManifest,
  type SkillDefinition,
  type SkillTranslation,
} from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { PluginProblem } from './plugin-code.ts';
import { fileInside } from './plugin-files.ts';

/**
 * The study aids of a plugin as the app has its own: a Skill, whose recipe is a file of the
 * folder. Its id begins with that of the plugin, so none can take the place of another.
 */
const RECIPE_MAX_CHARS = 20_000;
/** Such a text goes out with every message until the thing is there. */
const MEANWHILE_MAX_CHARS = 2_000;

type Aid = PluginJson['aids'][string];

/** What Fairuz has a place for, in the mode that fits when the recipe names none. */
const SAVED_AS: Record<string, { primitive: 'assessment'; mode: string }> = {
  quiz: { primitive: 'assessment', mode: 'practice' },
};

/**
 * Of the plugins that come with Fairuz. They are built with the app, but for these files, which are
 * beside the API.
 */
export const readOurAids = (kitDir: string, ours = OUR_PLUGINS): SkillDefinition[] =>
  ours.flatMap((json) => readPluginAids(join(kitDir, json.id), json));

/**
 * What is wrong with what a click on an item starts. One that is not there would send the words
 * without a recipe, and nobody would know why the tutor makes something else of them.
 */
export function problemWithOpeners({ aids, items }: PluginJson): string | null {
  const known: string[] = [...Object.keys(aids), ...AIDS_TO_START];
  for (const [kind, { openers = [], askForNew }] of Object.entries(items)) {
    const unknown = [...openers, askForNew].find((one) => one?.aid && !known.includes(one.aid));
    if (unknown) {
      return `items.${kind}: there is no aid “${unknown.aid}”. There is ${known.join(', ')}.`;
    }
  }
  return null;
}

function readRecipe(
  folder: string,
  file: string,
  say: (problem: string) => PluginProblem,
  maxChars = RECIPE_MAX_CHARS,
) {
  const path = fileInside(folder, file);
  if (!path) throw say(`there is no ${file}.`);
  const body = readFileSync(path, 'utf8').trim();
  if (!body) throw say(`${file} is empty.`);
  if (body.length > maxChars) throw say(`${file} is longer than ${maxChars} characters.`);
  return { path, body };
}

/**
 * What the server has to know of a plugin, with how the tutor works on its items with the learner,
 * by their kinds. Throws like the aids do.
 */
export function readManifest(folder: string, json: PluginJson): PluginManifest {
  const recipes = Object.entries(json.items).flatMap(([kind, { next }]) => {
    if (!next?.workRecipe) return [];
    const say = (problem: string) => new PluginProblem(`plugin.json: items.${kind}: ${problem}`);
    return [[kind, readRecipe(folder, next.workRecipe, say).body] as const];
  });
  const manifest = manifestOf(json);
  return recipes.length > 0 ? { ...manifest, workRecipes: Object.fromEntries(recipes) } : manifest;
}

/** Those of the plugins that come with Fairuz. */
export const readOurManifests = (kitDir: string, ours = OUR_PLUGINS): PluginManifest[] =>
  ours.map((json) => readManifest(join(kitDir, json.id), json));

/** Throws, in words for whoever writes the plugin, when one of them can't be used. */
export function readPluginAids(folder: string, json: PluginJson): SkillDefinition[] {
  return Object.entries(json.aids).map(([name, aid]) => {
    const say = (problem: string) => new PluginProblem(`plugin.json: aids.${name}: ${problem}`);
    const textOf = (file: string) => readRecipe(folder, file, say, MEANWHILE_MAX_CHARS).body;
    const { path, body } = readRecipe(folder, aid.recipe, say);
    const kind = kindOf(json, aid);
    if (kind === undefined) {
      const known = [...PLUGIN_AID_MAKES, ...Object.keys(json.items)].join(', ');
      throw say(`“${aid.makes}” is not something it can make. There is ${known}.`);
    }
    if (kind !== null && json.tools.length === 0) {
      throw say(`the tutor has no tool of this plugin to make “${aid.makes}” with.`);
    }
    const { takesReplies } = aid.next;
    const madeWith = takesReplies && json.tools.find((tool) => tool.name === takesReplies.tool);
    if (takesReplies && !madeWith) {
      throw say(`takesReplies: there is no tool “${takesReplies.tool}”.`);
    }
    if (madeWith?.next.onlyWithItems) {
      throw say(`takesReplies: with onlyWithItems, “${madeWith.name}” could never make the first.`);
    }
    return {
      frontmatter: {
        id: `${json.id}/${name}`,
        name: aid.label.en,
        description: aid.description,
        // What is made with the plugin's own tools is none of those that Fairuz saves itself.
        ...(kind === null && SAVED_AS[aid.makes] ? SAVED_AS[aid.makes]! : { primitive: 'thread' }),
        message: aid.message.en,
        schemaVersion: 1,
        ...wordsIn(aid, 'fr'),
        ...wordsIn(aid, 'ar'),
      },
      pack: 'plugins',
      body,
      filePath: path,
      updatedAt: statSync(path).mtime.toISOString(),
      plugin: {
        id: json.id,
        kind,
        tools: json.tools.map((tool) => tool.name),
        onPassage: aid.onPassage,
        ...aid.next,
        takesReplies: takesReplies && {
          called: (json.items[kind ?? '']?.name ?? aid.label).en.toLocaleLowerCase('en'),
          tool: takesReplies.tool,
          meanwhile: textOf(takesReplies.meanwhile),
          quizIsIn: takesReplies.quizIsIn ? textOf(takesReplies.quizIsIn) : '',
        },
      },
    };
  });
}

/**
 * The kind of item it makes, null for what Fairuz has, undefined for nothing that there is. The
 * plugin's own goes first, so that a word that Fairuz adds later changes nothing for it.
 */
function kindOf({ items }: PluginJson, { makes }: Aid): string | null | undefined {
  if (Object.hasOwn(items, makes) || makes === OWN_DATA_KIND) return makes;
  return (PLUGIN_AID_MAKES as readonly string[]).includes(makes) ? null : undefined;
}

function wordsIn({ label, message }: Aid, language: 'fr' | 'ar'): Record<string, SkillTranslation> {
  const words: SkillTranslation = {
    ...(label[language] && { chipLabel: label[language] }),
    ...(message[language] && { message: message[language] }),
  };
  return Object.keys(words).length > 0 ? { [language]: words } : {};
}
