import { markdownToPlainText } from '@fairuz/contracts';
import { z } from 'zod';

const text = z.string().catch('');

/** The parts of saved work that can be searched; anything missing or malformed is left out. */
const SearchablePayloadSchema = z.object({
  markdown: text,
  /** A quiz's questions. */
  items: z.array(z.object({ prompt: text }).catch({ prompt: '' })).catch([]),
  nodes: z
    .array(
      z
        .object({ label: z.string(), summary: z.string().catch('') })
        .catch({ label: '', summary: '' }),
    )
    .catch([]),
  words: text,
  /** Of a mistake. What is to be known by heart is found by its question alone. */
  points: z
    .array(
      z
        .object({
          said: z.array(z.object({ words: text }).catch({ words: '' })).catch([]),
          right: text,
          recall: z.object({ ask: text }).nullable().catch(null).default(null),
        })
        .catch({ said: [], right: '', recall: null }),
    )
    .catch([]),
});

/**
 * What a saved item says, as plain text. Of a quiz only its questions: search must not give away
 * choices, answers, hints or explanations before the learner has tried.
 */
export function artifactSearchText(payloadJson: string): string {
  let payload: z.infer<typeof SearchablePayloadSchema>;
  try {
    payload = SearchablePayloadSchema.parse(JSON.parse(payloadJson));
  } catch {
    return '';
  }
  return markdownToPlainText(
    [
      payload.markdown,
      ...payload.points.flatMap(({ said, right, recall }) =>
        recall ? [recall.ask] : [...said.map(({ words }) => words), right],
      ),
      payload.words,
      ...payload.items.map(({ prompt }) => prompt),
      ...payload.nodes.map((node) => `${node.label}\n${node.summary}`),
    ].join('\n'),
  );
}
