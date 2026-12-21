import { z } from 'zod';

/** How the tutor reacts to what the learner says: the mark, which is the tutor, plays it. */

export const SHOW_REACTION_TOOL = 'show_reaction';

export const REACTIONS = [
  'hello',
  'love',
  'laugh',
  'nervous',
  'surprised',
  'puzzled',
  'celebrate',
  'hug',
  'sleepy',
  'humming',
  'aha',
  'wink',
] as const;
export const ReactionSchema = z.enum(REACTIONS);
export type Reaction = z.infer<typeof ReactionSchema>;

export const ShowReactionToolInputSchema = z.object({ reaction: ReactionSchema });
