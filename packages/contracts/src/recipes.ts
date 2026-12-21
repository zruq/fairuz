import { z } from 'zod';
import type { MessageStep } from './domain.ts';

export const GET_RECIPE_TOOL = 'get_recipe';
/**
 * The bundled Skill for reading something together. The tutor speaks first with it as well,
 * once that is under way.
 */
export const READ_TOGETHER_SKILL_ID = 'read-together';

/** `get_recipe`: the Skill for something the learner asks for in their own words. */
export const GetRecipeToolInputSchema = z.object({ skillId: z.string().min(1) });
export type GetRecipeToolInput = z.infer<typeof GetRecipeToolInputSchema>;

/** The Skills whose recipe the tutor got itself for a reply. */
export const recipesGot = (steps: readonly MessageStep[]): string[] =>
  steps.flatMap(({ toolName, input, isError }) => {
    if (isError || toolName !== GET_RECIPE_TOOL) return [];
    return GetRecipeToolInputSchema.safeParse(input).data?.skillId ?? [];
  });
