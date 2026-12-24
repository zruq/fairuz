/** What this window keeps of a project outside of its lists, and how to let go of it. */
const ends = new Map<string, Array<() => void>>();

/** `end` is called once the project was deleted, in this window or another one. */
export function endsWithProject(projectId: string, end: () => void): void {
  ends.set(projectId, [...(ends.get(projectId) ?? []), end]);
}

export function projectEnded(projectId: string): void {
  const all = ends.get(projectId) ?? [];
  ends.delete(projectId);
  for (const end of all) end();
}
