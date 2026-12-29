import { plural, ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Project } from '@fairuz/contracts';
import { usePicture } from '../../lib/use-picture.ts';
import { useAgo } from '../../lib/use-ago.ts';
import { useOpenProject } from '../../state/use-open-project.ts';
import { usePagePreviewUrlBuilder } from '../../state/use-workbench-data.ts';
import { StandingMarks } from '../overview/thing-parts.tsx';
import type { ProjectRow } from './project-rows.ts';
import './projects.css';

/** The first page of a file; an empty sheet when there is none, or its file is missing. */
export function Cover({ pdfId }: { pdfId: string | null }) {
  const urlOf = usePagePreviewUrlBuilder();
  const url = pdfId ? urlOf(pdfId, 1) : null;
  const { aspect, isMissing, img } = usePicture(url);
  return url && !isMissing ? (
    <img
      src={url}
      alt=""
      draggable={false}
      {...img}
      // Room for it, or what is beside it moves over when it comes.
      className={`projects-cover ${aspect === null ? 'is-coming' : ''}`}
    />
  ) : (
    <span className="projects-cover is-missing" />
  );
}

/** “p. 187”, as the book has it. Null for a file that was never opened. */
export function useLastPage() {
  const { t } = useLingui();
  return ({ activity }: Project): string | null => {
    const { page, printedPage } = activity?.lastPdf ?? {};
    return page
      ? t({
          message: `p. ${ph({ page: printedPage ?? String(page) })}`,
          comment: 'Short page reference on a citation button',
        })
      : null;
  };
}

/** “Page 187 of 412”, as the book has it. Null for a file that was never opened. */
export function useLastPageOfAll() {
  const { t } = useLingui();
  const lastPage = useLastPage();
  return (project: Project): string | null => {
    const { page, printedPage, pageCount } = project.activity?.lastPdf ?? {};
    return page && pageCount
      ? t({
          message: `Page ${ph({ page: printedPage ?? String(page) })} of ${ph({ total: pageCount })}`,
          comment: 'Where somebody is in a file, e.g. “Page 187 of 412”',
        })
      : lastPage(project);
  };
}

/** In the file read last. */
export function WhereReadingStopped({ project }: { project: Project }) {
  const { t } = useLingui();
  const lastPage = useLastPage();
  const pdf = project.activity?.lastPdf;
  if (!pdf) return <Trans>No files yet</Trans>;
  const { pageCount } = pdf;
  return (
    <>
      <bdi className="projects-text truncate">{pdf.section ?? pdf.title}</bdi>
      <span className="shrink-0">
        {lastPage(project) ??
          (pageCount
            ? t({ message: plural(pageCount, { one: '# page', other: '# pages' }) })
            : null)}
      </span>
    </>
  );
}

/** Of how many things in a project it says how they stand with them. */
const MOST_STANDINGS = 3;

/**
 * How they stand with what is in a project, in the words of the plugins that have it. What one
 * of them is about, such as each topic of a plan, is in its tip.
 */
export function Standings({ row: { project, standings } }: { row: ProjectRow }) {
  const { t } = useLingui();
  const openProject = useOpenProject();
  const more = standings.length - MOST_STANDINGS;
  return (
    <>
      {standings.slice(0, MOST_STANDINGS).map(({ key, title, of, text, dots }) => (
        <div
          key={key}
          className="projects-standing"
          title={[title, text, ...(dots ?? []).map((dot) => dot.title)].join('\n')}
          // It lies over the button of the row, and does the same.
          onClick={() => openProject(project)}
        >
          <p>
            {/* The name of the only one would say little: it is what the project is about. */}
            <span dir="auto">{standings.length > 1 ? title : of}</span>
            <span dir="auto">{text}</span>
          </p>
          <StandingMarks dots={dots} />
        </div>
      ))}
      {more > 0 ? (
        <p className="projects-standing">
          <bdi>
            {t({
              message: plural(more, { one: '# more', other: '# more' }),
              comment: 'After a few things that are listed: how many more there are',
            })}
          </bdi>
        </p>
      ) : null}
    </>
  );
}

/** Mistakes the learner still has to work on. Null without any. */
export function useMistakesLeft() {
  const { t } = useLingui();
  return ({ activity }: Project): string | null => {
    const count = activity?.openMistakeCount ?? 0;
    return count > 0
      ? t({
          message: plural(count, { one: '# mistake', other: '# mistakes' }),
          comment: 'Mistakes the learner still has to work on',
        })
      : null;
  };
}

export function LastOpened({
  label,
  at,
  now,
  today,
}: {
  label: string;
  at: string | null;
  now: number;
  today: string;
}) {
  const { t } = useLingui();
  const ago = useAgo();
  return (
    <div className="projects-when">
      <span className="sr-only">{label}</span>
      <span className="block text-xs text-stone-600 first-letter:uppercase">
        {at ? ago(at, { now, today }) : t`Not opened yet`}
      </span>
    </div>
  );
}
