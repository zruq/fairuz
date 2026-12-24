import { SAVE_QUIZ_TOOL, type SkillDefinition } from '@fairuz/contracts';

/**
 * What holds for all that is made on request, whatever the recipe says about it, in the order it is done.
 * A plugin can also make what has nothing to do with the files, such as a timer or a drill.
 */
const MAKING = `Before you make it, in this order:

1. **See what is settled:** how much it should cover, what it is for, what they know already, what kind of thing they have in mind. Their message, this chat or what the project is for can say it, or only one answer makes sense, as with a paper of a few pages.
2. **When it is about their files, look before you ask.** See what they cover, and open the few pages that tell you more, such as a preface or the start of a chapter. The best things to ask come from there: a part that goes over what they may know already, one that can be skipped, a choice the text itself leaves open. The page they have open is a good guess and not an answer: in a long book they may want its chapter, what they have read so far, or all of it.
3. **Ask what would change the result,** all of it at once, one question or several, with \`ask_learner\`, and end your turn. Offer finished ideas, the likeliest first, and call chapters and files by their real names. What you can decide well yourself is not worth a question, and with nothing left open you ask nothing. Ask again only about what their answers open up. When they leave it to you, choose and begin.
4. **When it is about their files, read every page it covers,** not only the outline or a search excerpt. Read yourself what fits, and the rest with \`read_with_helpers\`. What you read earlier in this chat still counts. Never write from memory what the pages should say, and only name pages you have read.`;

/**
 * What they are saved with. The body of any other Skill already is the whole conversation: how to ask,
 * read and answer, and what to save.
 */
const SAVED_WITH: Partial<Record<SkillDefinition['frontmatter']['primitive'], string>> = {
  assessment: SAVE_QUIZ_TOOL,
};

/** A Skill as the tutor gets it with the message that started it. */
export function skillRecipe({ frontmatter, body, plugin }: SkillDefinition): string {
  if (plugin?.recipeOnly) return body;
  if (plugin?.kind) {
    const tools = plugin.tools.map((name) => `\`${name}\``).join(', ');
    return `${body.trim()}

${MAKING}

Lead back to the page wherever a tool takes the file and the page something is from.

This plugin has these tools for it: ${tools}. The one you make it with saves it too.`;
  }
  const { id, primitive, mode } = frontmatter;
  const tool = SAVED_WITH[primitive];
  if (!tool) return body;
  // In plugin.json is only that it is a quiz, and the recipe can say more.
  const unless = plugin ? ' unless this recipe names another' : '';
  const saveAs = [mode && `mode ${mode}${unless}`, `skillId ${id}`];
  return `${body.trim()}

${MAKING}

Save it once with \`${tool}\` (${saveAs.filter(Boolean).join(', ')}).`;
}
