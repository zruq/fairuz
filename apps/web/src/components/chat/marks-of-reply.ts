import type { MarkedPassages, MessageStep } from '@fairuz/contracts';

/** What the steps of a reply marked, by file, each passage once. */
export function marksOf(steps: readonly MessageStep[]): MarkedPassages[] {
  const byFile = new Map<string, Set<string>>();
  for (const { marked } of steps) {
    if (!marked) continue;
    const ids = byFile.get(marked.resourceId) ?? new Set();
    marked.cropIds.forEach((id) => ids.add(id));
    byFile.set(marked.resourceId, ids);
  }
  return [...byFile].map(([resourceId, ids]) => ({ resourceId, cropIds: [...ids] }));
}
