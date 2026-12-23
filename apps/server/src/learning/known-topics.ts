import type { FairuzDatabase } from '../db.ts';
import { topicKey } from './topics.ts';

/**
 * What ideas are called in a project, for a model that is to say new things in the same words:
 * those that came up last in quizzes, chats and mistakes, and those that the items of plugins are
 * about, such as the ideas on a map. In a long list each kind has at least half of the room. From A
 * to Z.
 */
export function knownTopics(db: FairuzDatabase, projectId: string, limit: number): string[] {
  const used = db.topics.usedLately(projectId, limit);
  const first = used.slice(0, Math.ceil(limit / 2));
  const names = new Set(first);
  for (const name of db.items.topicsNamed(projectId)) {
    if (names.size >= limit) break;
    // One can go by another name since it was merged.
    names.add(db.topics.mainName(projectId, name) ?? name);
  }
  for (const name of used) if (names.size < limit) names.add(name);
  return [...names].toSorted((a, b) => a.localeCompare(b));
}

/** Whether a plugin has an item about an idea of this name, in whatever spelling. */
export function isNamedByItem(db: FairuzDatabase, projectId: string): (name: string) => boolean {
  const keys = new Set(db.items.topicsNamed(projectId).map(topicKey));
  return (name) => keys.has(topicKey(name));
}
