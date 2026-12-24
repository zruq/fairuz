/** What the tools that save something for the learner have in common. */

export const said = (description: string) => ({ type: 'string', description }) as const;

/** With `what` it is, as in “a quiz”. */
export const SAVED_ITEM = (what: string) => ({
  title: said('What it is about, in a few words and the language of the learner'),
  artifactId: said(
    `Only to change ${what} that is saved: its id. Send all of it again, as get_artifact gives it in \`payload\`, with what is different`,
  ),
  skillId: said('The id of the recipe it is made by, when there is one'),
});

/** Where something stands in a file. */
export const CITATION = {
  type: 'object',
  properties: {
    resourceId: said('The file'),
    pageNum: { type: 'integer', description: 'The PDF page' },
  },
  required: ['resourceId', 'pageNum'],
} as const;
