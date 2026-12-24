import {
  GET_RECIPE_TOOL,
  type GetRecipeToolInput,
  type SkillDefinition,
  type ToolJsonDefinition,
} from '@fairuz/contracts';
import { skillRecipe } from '../skills/skill-recipe.ts';

/**
 * The Skills for what the learner asks for in their own words. One they pick comes with its
 * recipe; the tutor gets the others itself, so that both turn out the same.
 */
export const RECIPE_TOOLS: ToolJsonDefinition[] = [
  {
    name: GET_RECIPE_TOOL,
    description:
      'Get your recipe for something the learner wants you to make: what makes a good one, what to read first and how to save it. Get it before you start on one, whenever this chat does not have its recipe already, such as when they ask in their own words. Then follow it, except where they ask for something else. Not for what a reply in the chat answers, such as explaining a few terms, for changing something that is already saved, or for a quiz that was your own idea or belongs to a part of their plan. Never mention the recipe.',
    jsonSchema: {
      type: 'object',
      properties: { skillId: { type: 'string', description: 'Which one' } },
      required: ['skillId'],
    },
  },
];

/** Not those of the app itself, such as setting up a project: it starts them when it is time. */
export const canBeAskedFor = ({ pack }: SkillDefinition): boolean => pack !== 'core';

export const recipeList = (skills: readonly SkillDefinition[]): string =>
  skills
    .map(({ frontmatter: { id, name, description } }) => `- ${id} (${name}): ${description}`)
    .join('\n');

/**
 * For the system prompt: Antigravity shows a model only the names of tools until it opens one, so
 * the description of `get_recipe` does not say there what it has. Each goes by what the
 * learner says when they pick it.
 */
export function recipeInstructions(skills: readonly SkillDefinition[]): string {
  if (skills.length === 0) return '';
  const named = skills.map(
    ({ frontmatter: { id, name, message } }) => `${id} (“${message ?? name}”)`,
  );
  return ` ${GET_RECIPE_TOOL} has your recipes for these study aids: ${named.join(', ')}. When what they ask for comes down to one of them, in whatever words, get its recipe before you start, unless this chat has it already. Something small needs none, such as one paragraph to explain or a few terms.`;
}

/**
 * The tool with the recipes there are now: they can change while the app runs. Those of plugins stand
 * beside the id, since there can be many: Claude Code cuts the description of a tool, at 4,096
 * characters and before version 2.1.296 at 2,048 (https://code.claude.com/docs/en/mcp, as of
 * 2026-12), and says nothing of what its inputs have.
 */
export function withRecipes(
  tool: ToolJsonDefinition,
  skills: readonly SkillDefinition[],
): ToolJsonDefinition {
  const ours = skills.filter(({ plugin }) => !plugin);
  const others = skills.filter(({ plugin }) => plugin);
  return {
    ...tool,
    description: `${tool.description} There is one for each of these${others.length > 0 ? ', and for those that `skillId` names' : ''}:\n${recipeList(ours)}`,
    jsonSchema: {
      ...tool.jsonSchema,
      properties: {
        skillId: {
          type: 'string',
          enum: skills.map(({ frontmatter }) => frontmatter.id),
          description:
            others.length > 0
              ? `Which one. Besides those above, there are these. Get one of them also when all that comes of it is a chat:\n${recipeList(others)}`
              : 'Which one',
        },
      },
    },
  };
}

export function recipeFor(skills: readonly SkillDefinition[], { skillId }: GetRecipeToolInput) {
  const skill = skills.find(({ frontmatter }) => frontmatter.id === skillId);
  if (!skill) {
    const ids = skills.map(({ frontmatter }) => frontmatter.id).join(', ');
    throw new Error(`There is no recipe ${JSON.stringify(skillId)}. There is one for: ${ids}.`);
  }
  return { recipe: skillRecipe(skill) };
}
