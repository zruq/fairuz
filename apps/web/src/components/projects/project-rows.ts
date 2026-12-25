import type { Project } from '@fairuz/contracts';
import type { ShownSource } from '../days/day-sources.ts';
import type { StandingOf } from './standings.ts';

export type ProjectOrder = 'opened' | 'deadline' | 'name';

export interface Deadline {
  day: string;
  title: string;
}

/** A project with what its items say about it. */
export interface ProjectRow {
  project: Project;
  standings: readonly StandingOf[];
  /** Those ahead, such as an exam, the next one first. */
  deadlines: readonly Deadline[];
}

export function rowsOf(
  projects: readonly Project[],
  standings: readonly StandingOf[],
  sources: readonly ShownSource[],
  today: string,
): ProjectRow[] {
  return projects.map((project) => ({
    project,
    standings: standings.filter(({ projectId }) => projectId === project.id),
    deadlines: sources
      .filter(({ projectId }) => projectId === project.id)
      .flatMap(({ entries }) => entries)
      .flatMap(({ isDeadline, isDone, day, title }) =>
        isDeadline && !isDone && day && day >= today ? [{ day, title }] : [],
      )
      .toSorted((a, b) => a.day.localeCompare(b.day)),
  }));
}

/** `rows` come last opened first, which also orders projects without a deadline. */
export function sortRows(
  rows: readonly ProjectRow[],
  order: ProjectOrder,
  locale: string,
): readonly ProjectRow[] {
  if (order === 'opened') return rows;
  if (order === 'name') {
    const names = new Intl.Collator(locale, { numeric: true });
    return rows.toSorted((a, b) => names.compare(a.project.name, b.project.name));
  }
  const dayOf = ({ deadlines: [next] }: ProjectRow) => next?.day ?? '9999';
  return rows.toSorted((a, b) => dayOf(a).localeCompare(dayOf(b)));
}
