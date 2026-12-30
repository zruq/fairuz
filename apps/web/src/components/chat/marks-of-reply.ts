import { COMMENT_ON_PASSAGES_TOOL, type MarkedPassages, type MessageStep } from '@fairuz/contracts';

export interface MarksOfReply extends MarkedPassages {
  /** With something that the tutor says there. */
  areComments: boolean;
}

/** What the steps of a reply marked or commented on, by file, each passage once. */
export function marksOf(steps: readonly MessageStep[]): MarksOfReply[] {
  const rows = new Map<string, Omit<MarksOfReply, 'cropIds'> & { ids: Set<string> }>();
  for (const { marked, toolName } of steps) {
    if (!marked) continue;
    const { resourceId, cropIds } = marked;
    const areComments = toolName === COMMENT_ON_PASSAGES_TOOL;
    const key = `${areComments} ${resourceId}`;
    const row = rows.get(key) ?? { resourceId, areComments, ids: new Set() };
    cropIds.forEach((id) => row.ids.add(id));
    rows.set(key, row);
  }
  return [...rows.values()].map(({ ids, ...row }) => ({ ...row, cropIds: [...ids] }));
}
