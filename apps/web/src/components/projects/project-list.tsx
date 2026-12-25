import { Trans, useLingui } from '@lingui/react/macro';
import { type KeyboardEvent, useRef } from 'react';
import { useNow } from '../../lib/use-now.ts';
import { useStartNewProject } from '../../state/use-start-new-project.ts';
import { Progress } from '../overview/go-on.tsx';
import { useToday } from '../../lib/day-format.ts';
import { useDeadlineIn } from '../days/parts.tsx';
import { PlusIcon } from '../ui/icons.tsx';
import { ProjectBox } from './project-name.tsx';
import {
  Cover,
  LastOpened,
  Standings,
  useLastPageOfAll,
  useMistakesLeft,
  WhereReadingStopped,
} from './project-parts.tsx';
import type { ProjectRow } from './project-rows.ts';

/** The other projects, one on a row. Pointing at one says so, for the widgets of plugins. */
export function ProjectList({
  rows,
  hasNew,
  onPoint,
}: {
  rows: readonly ProjectRow[];
  /** With few projects there is room to say how the next one begins. */
  hasNew: boolean;
  onPoint: (projectId: string | null) => void;
}) {
  const { t } = useLingui();
  const list = useRef<HTMLUListElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (move === 0) return;
    const names = [...(list.current?.querySelectorAll<HTMLElement>('.projects-open') ?? [])];
    const from = names.indexOf(e.target as HTMLElement);
    // Not from the menu of a row or a name being changed: the arrows are theirs.
    if (from < 0) return;
    e.preventDefault();
    names[from + move]?.focus();
  };
  return (
    <section className="ov-card projects-list">
      <ul ref={list} aria-label={t`Projects`} onKeyDown={onKeyDown}>
        {rows.map((row) => (
          <Row key={row.project.id} row={row} onPoint={onPoint} />
        ))}
        {hasNew ? <NewRow /> : null}
      </ul>
    </section>
  );
}

function Row({ row, onPoint }: { row: ProjectRow; onPoint: (projectId: string | null) => void }) {
  const { t } = useLingui();
  const today = useToday();
  const now = useNow();
  const deadlineIn = useDeadlineIn();
  const mistakesLeft = useMistakesLeft();
  const pageOfAll = useLastPageOfAll();
  const { project } = row;
  const [due] = row.deadlines;
  const mistakes = mistakesLeft(project);
  const pdf = project.activity?.lastPdf ?? null;
  return (
    <ProjectBox
      project={project}
      box={
        <li
          className="projects-item"
          onPointerEnter={() => onPoint(project.id)}
          onPointerLeave={() => onPoint(null)}
          onFocus={() => onPoint(project.id)}
          onBlur={() => onPoint(null)}
        />
      }
    >
      {({ name, menu, said }) => (
        <>
          <Cover key={pdf?.id} pdfId={pdf?.id ?? null} />
          <div className="projects-item-name">
            {name}
            <p className="ov-meta">{said ?? <WhereReadingStopped project={project} />}</p>
          </div>
          {/* Seen only while there is a whole row for it. */}
          <div className="projects-item-page">
            {pdf?.page ? (
              <>
                {pageOfAll(project)}
                <Progress page={pdf.page} pageCount={pdf.pageCount} />
              </>
            ) : null}
          </div>
          <div className="projects-item-state">
            {due || mistakes ? (
              <p>
                {due ? <span className="projects-due">{deadlineIn(due)}</span> : null}
                {mistakes ? <span>{mistakes}</span> : null}
              </p>
            ) : null}
            <Standings row={row} />
          </div>
          <LastOpened
            label={t({ message: 'Last opened', comment: 'Column of a table of projects: when' })}
            at={project.activity?.lastOpenedAt ?? null}
            now={now}
            today={today}
          />
          {menu}
        </>
      )}
    </ProjectBox>
  );
}

function NewRow() {
  const start = useStartNewProject();
  return (
    <li className="projects-item">
      <span aria-hidden className="projects-cover is-new">
        <PlusIcon size={14} />
      </span>
      <div className="projects-item-name">
        <button type="button" className="projects-open" onClick={start}>
          <Trans>New project</Trans>
        </button>
        <p className="ov-meta">
          <span>
            <Trans comment="Under “New project” in the list of projects">
              For a course, a book or a question of your own
            </Trans>
          </span>
        </p>
      </div>
    </li>
  );
}
