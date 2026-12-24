import {
  type AssessmentPayload,
  MERGE_TOPICS_TOOL,
  type MergedTopic,
  type MergeTopicsToolInput,
  type ToolJsonDefinition,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { isNamedByItem, knownTopics } from '../learning/known-topics.ts';
import { topicKey } from '../learning/topics.ts';

export const TOPIC_TOOLS: ToolJsonDefinition[] = [
  {
    name: MERGE_TOPICS_TOOL,
    description:
      'Say that two topics of the learner’s quizzes are one idea under two names, such as “Factor groups” and “Quotient groups”, or a name and its translation. Use it, without asking, when save_quiz lists a new topic that is another name for one in use, or when get_weak_spots shows one idea twice. Not for ideas that only belong together, or when one is a part of the other: their answers would be counted as one. The learner sees it under your reply and can take it back, so do not mention it.',
    jsonSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'The name to give up, exactly as it is listed' },
        into: { type: 'string', description: 'The name to keep, exactly as it is listed' },
      },
      required: ['topic', 'into'],
    },
  },
];

const MAX_NAMES_SHOWN = 80;

/** What a saved quiz brings in new names, next to those in use, while they are easy to compare. */
export function newTopicsIn(db: FairuzDatabase, projectId: string, { items }: AssessmentPayload) {
  const inUse = knownTopics(db, projectId, MAX_NAMES_SHOWN);
  if (inUse.length === 0) return {};
  const named = new Set(items.flatMap((item) => item.topic ?? []));
  const isNamed = isNamedByItem(db, projectId);
  const newTopics = [...named].filter((name) => !db.topics.find(projectId, name) && !isNamed(name));
  if (newTopics.length === 0) return {};
  return {
    newTopics,
    topicsInUse: inUse,
    topicsNote: `If a new topic is another name for one in use, merge it with ${MERGE_TOPICS_TOOL}. Leave the others.`,
  };
}

export function mergeTopics(
  db: FairuzDatabase,
  projectId: string,
  { topic, into }: MergeTopicsToolInput,
): MergedTopic {
  // A name gets its row once a question on it is asked, so one of a new quiz has none yet.
  const inQuizzes = new Set(
    db
      .listArtifacts({ projectId, primitive: 'assessment' })
      .flatMap((quiz) => (quiz.primitive === 'assessment' ? quiz.payload.items : []))
      .flatMap((item) => (item.topic ? topicKey(item.topic) : [])),
  );
  const isNamed = isNamedByItem(db, projectId);
  return db.transaction(() => {
    const [topicId, intoId] = [topic, into].map((name) => {
      const known = db.topics.find(projectId, name);
      if (known) return known;
      if (inQuizzes.has(topicKey(name)) || isNamed(name)) return db.topics.idOf(projectId, name);
      throw new Error(`No topic is called “${name}”. Give the names exactly as they are listed.`);
    });
    const merged = db.topics.merge(projectId, topicId!, intoId!);
    if (!merged) throw new Error('That is one name, not two.');
    return merged;
  });
}
