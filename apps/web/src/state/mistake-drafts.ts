import { z } from 'zod';
import { createDrafts } from './drafts.ts';

/** What is being written on the pages of mistakes, by the page, or by it and one of its points. */
export const useMistakeDrafts = createDrafts(
  'fairuz.mistake-words',
  z.object({ projectId: z.string(), text: z.string() }),
);

function endWhere(isOver: (id: string, projectId: string) => boolean): void {
  const drafts = Object.entries(useMistakeDrafts.getState());
  const others = drafts.filter(([id, { projectId }]) => !isOver(id, projectId));
  if (others.length < drafts.length) useMistakeDrafts.setState(Object.fromEntries(others), true);
}

/** It was handed in or given up. */
export const endMistakeDraft = (id: string) => endWhere((one) => one === id);

/** Of a mistake that was taken off the list. */
export const endDraftsOfMistake = (artifactId: string) =>
  endWhere((id) => id === artifactId || id.startsWith(`${artifactId}/`));

/** Of a project that was deleted. */
export const endMistakeDraftsIn = (projectId: string) =>
  endWhere((_id, itsProject) => itsProject === projectId);
