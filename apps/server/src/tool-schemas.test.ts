import { join, resolve } from 'node:path';
import * as contracts from '@fairuz/contracts';
import type { ToolJsonDefinition } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import type { z } from 'zod';
import { objectsWithoutFields } from './plugins/input-schema.ts';
import { readOurAids } from './plugins/plugin-aids.ts';
import { PluginRegistry, schemaBytes, TOOL_SCHEMA_MAX_BYTES } from './plugins/plugin-registry.ts';
import { geminiSchemaProblems } from './providers/gemini-schema.ts';
import { SkillLoader } from './skills/skill-loader.ts';
import { PIXELS, placesCountedBy } from './providers/places-in-pictures.ts';
import { drawTool } from './tools/draw-tools.ts';
import { canBeAskedFor, withRecipes } from './tools/recipe-tools.ts';
import { withStudyAids } from './tools/setup-tools.ts';
import { FAIRUZ_STUDY_TOOLS } from './tools/tool-handlers.ts';

const ROOT = resolve(import.meta.dirname, '../../..');

/** What the server takes for each tool. */
const TAKEN: Record<string, z.ZodType> = {
  search_pages: contracts.SearchPagesToolInputSchema,
  get_project_context: contracts.GetProjectContextToolInputSchema,
  get_weak_spots: contracts.GetWeakSpotsToolInputSchema,
  render_pdf_page: contracts.RenderPdfPageToolInputSchema,
  crop_region: contracts.CropRegionToolInputSchema,
  save_quiz: contracts.SaveQuizToolInputSchema,
  log_mistake: contracts.LogMistakeToolInputSchema,
  update_mistake: contracts.UpdateMistakeToolInputSchema,
  update_purpose: contracts.UpdatePurposeToolInputSchema,
  suggest_file_titles: contracts.SuggestFileTitlesToolInputSchema,
  suggest_starts: contracts.SuggestStartsToolInputSchema,
  note_about_files: contracts.NoteAboutFilesToolInputSchema,
  merge_topics: contracts.MergeTopicsToolInputSchema,
  run_python_sandbox: contracts.RunPythonSandboxToolInputSchema,
  read_pdf_page: contracts.ReadPdfPageToolInputSchema,
  get_artifact: contracts.GetArtifactToolInputSchema,
  get_quiz_results: contracts.GetQuizResultsToolInputSchema,
  open_item: contracts.OpenItemToolInputSchema,
  ask_learner: contracts.AskLearnerToolInputSchema,
  show_reaction: contracts.ShowReactionToolInputSchema,
  correct_files: contracts.CorrectFilesToolInputSchema,
  propose_project_setup: contracts.SetupProposalSchema,
  get_recipe: contracts.GetRecipeToolInputSchema,
  review_work: contracts.ReviewWorkToolInputSchema,
  get_pdf_outline: contracts.GetPdfOutlineToolInputSchema,
  get_recent_activity: contracts.GetRecentActivityToolInputSchema,
  find_items: contracts.FindItemsToolInputSchema,
  get_reading_time: contracts.GetReadingTimeToolInputSchema,
  read_highlights: contracts.ReadHighlightsToolInputSchema,
  mark_passages: contracts.MarkPassagesToolInputSchema,
  comment_on_passages: contracts.CommentOnPassagesToolInputSchema,
  draw_on_page: contracts.DrawOnPageToolInputSchema,
  guide_reading: contracts.GuideReadingToolInputSchema,
  suggest_to_remember: contracts.SuggestToRememberToolInputSchema,
  read_chat: contracts.ReadChatToolInputSchema,
  read_plugin_item: contracts.ReadPluginItemToolInputSchema,
  read_note: contracts.ReadNoteToolInputSchema,
  append_to_note: contracts.AppendToNoteToolInputSchema,
  change_note: contracts.ChangeNoteToolInputSchema,
  read_with_helpers: contracts.ReadWithHelpersToolInputSchema,
};

interface Shape {
  kind: 'object' | 'array' | 'choice' | 'other';
  fields: Map<string, { shape: Shape; isRequired: boolean }>;
  item?: Shape;
  choices?: string[];
}
const OTHER: Shape = { kind: 'other', fields: new Map() };

/** Fields of either: which go together is for the descriptions to say. */
function both(a: Shape, b: Shape): Shape {
  if (a.kind === 'other' || b.kind === 'other') return a.kind === 'other' ? b : a;
  const fields = new Map(a.fields);
  for (const [name, field] of b.fields) {
    const mine = fields.get(name);
    fields.set(name, {
      shape: mine ? both(mine.shape, field.shape) : field.shape,
      isRequired: Boolean(mine?.isRequired && field.isRequired),
    });
  }
  for (const [name, field] of a.fields) {
    if (!b.fields.has(name)) fields.set(name, { ...field, isRequired: false });
  }
  return {
    kind: a.kind,
    fields,
    ...(a.item || b.item ? { item: both(a.item ?? OTHER, b.item ?? OTHER) } : {}),
    ...(a.choices && b.choices ? { choices: [...new Set([...a.choices, ...b.choices])] } : {}),
  };
}

function takenIn(schema: z.ZodType): Shape {
  const { def } = schema as unknown as { def: Record<string, unknown> & { type: string } };
  const inner = (key: string) => takenIn(def[key] as z.ZodType);
  switch (def.type) {
    case 'object': {
      const fields = Object.entries(def.shape as Record<string, z.ZodType>).map(
        ([name, field]) =>
          [
            name,
            { shape: takenIn(field), isRequired: !field.safeParse(undefined).success },
          ] as const,
      );
      return { kind: 'object', fields: new Map(fields) };
    }
    case 'array':
      return { kind: 'array', fields: new Map(), item: inner('element') };
    case 'tuple':
      return { kind: 'array', fields: new Map(), item: takenIn((def.items as z.ZodType[])[0]!) };
    case 'union':
      return (def.options as z.ZodType[]).map(takenIn).reduce(both);
    case 'enum':
      return { ...OTHER, kind: 'choice', choices: Object.values(def.entries as object) };
    case 'literal':
      return { ...OTHER, kind: 'choice', choices: (def.values as unknown[]).map(String) };
    case 'lazy':
      return takenIn((def.getter as () => z.ZodType)());
    case 'pipe':
      // A function stands on one side, before or after what is checked.
      return (def.in as { def: { type: string } }).def.type === 'transform'
        ? inner('out')
        : inner('in');
    default:
      return 'innerType' in def ? inner('innerType') : OTHER;
  }
}

function toldIn(schema: unknown): Shape {
  const {
    type,
    properties,
    required,
    items,
    enum: choices,
  } = schema as {
    type: string | string[];
    properties?: Record<string, unknown>;
    required?: string[];
    items?: unknown;
    enum?: string[];
  };
  if (properties) {
    const fields = Object.entries(properties).map(
      ([name, field]) =>
        [name, { shape: toldIn(field), isRequired: required?.includes(name) ?? false }] as const,
    );
    return { kind: 'object', fields: new Map(fields) };
  }
  if (type === 'array') return { kind: 'array', fields: new Map(), item: toldIn(items) };
  return choices ? { ...OTHER, kind: 'choice', choices } : OTHER;
}

/** Where what a model is told is not what the server takes. */
function differences(told: Shape, taken: Shape, path: string): string[] {
  const found: string[] = [];
  if (told.kind === 'object' && taken.kind === 'object') {
    for (const name of new Set([...told.fields.keys(), ...taken.fields.keys()])) {
      const [mine, theirs] = [told.fields.get(name), taken.fields.get(name)];
      const at = `${path}.${name}`;
      if (!mine) found.push(`${at} is not told${theirs!.isRequired ? ', and needed' : ''}`);
      else if (!theirs) found.push(`${at} is told, and not taken`);
      else {
        if (theirs.isRequired && !mine.isRequired) found.push(`${at} is not told to be needed`);
        found.push(...differences(mine.shape, theirs.shape, at));
      }
    }
  }
  if (told.item && taken.item) found.push(...differences(told.item, taken.item, `${path}[]`));
  if (told.choices && taken.choices) {
    for (const choice of new Set([...told.choices, ...taken.choices])) {
      if (!taken.choices.includes(choice)) found.push(`${path} is told “${choice}”, not taken`);
      if (!told.choices.includes(choice)) found.push(`${path} takes “${choice}”, not told`);
    }
  }
  return found;
}

/** What the server takes and the model is not told, on purpose. */
const MEANT = [
  // The server calls a choice by its place. One of a quiz that is sent again keeps the id it has.
  'save_quiz.items[].choices[].id is not told, and needed',
  // The app names what a citation shows.
  'save_quiz.items[].citation.label is not told',
  // Chats from before comment_on_passages go on with these.
  'guide_reading.notes is not told',
  'guide_reading.keepAnswers is not told',
];

const RECIPES = [
  ...new SkillLoader({ skillsDir: join(ROOT, 'skills'), watch: false })
    .list()
    .skills.filter(canBeAskedFor),
  ...readOurAids(join(ROOT, 'plugins')),
];
/** As they are sent, those included that say more the more there is. */
const CORE = FAIRUZ_STUDY_TOOLS.map((tool): ToolJsonDefinition => {
  if (tool.name === 'draw_on_page') return drawTool(PIXELS);
  if (tool.name === 'get_recipe') return withRecipes(tool, RECIPES);
  const hasStarts = ['propose_project_setup', 'suggest_starts'].includes(tool.name);
  return hasStarts ? withStudyAids(tool, RECIPES) : tool;
});
const ALL = [
  ...CORE,
  drawTool(null),
  drawTool(placesCountedBy('gemini')),
  ...new PluginRegistry(FAIRUZ_STUDY_TOOLS).tools,
];

describe('what a model is told of the tools', () => {
  it.each(ALL.map((tool) => [tool.name, tool] as const))('%s can be sent', (_name, tool) => {
    expect(objectsWithoutFields(tool.jsonSchema)).toEqual([]);
    expect(geminiSchemaProblems(tool.jsonSchema)).toEqual([]);
    expect(schemaBytes(tool)).toBeLessThanOrEqual(TOOL_SCHEMA_MAX_BYTES);
  });

  it('says to add to a figure only to who sees it', () => {
    expect(drawTool(PIXELS).description).toContain('add to the figure');
    expect(drawTool(null).description).not.toContain('add to the figure');
  });

  it('is what the server takes', () => {
    expect(CORE.map(({ name }) => name).toSorted()).toEqual(Object.keys(TAKEN).toSorted());
    const found = CORE.flatMap((tool) =>
      differences(toldIn(tool.jsonSchema), takenIn(TAKEN[tool.name]!), tool.name),
    );
    expect(found.toSorted()).toEqual(MEANT.toSorted());
  });
});
