import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Crop, Project } from '@fairuz/contracts';
import { useQuery } from '@tanstack/react-query';
import { useAgo } from '../../lib/use-ago.ts';
import { useNow } from '../../lib/use-now.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import { useOpenProject } from '../../state/use-open-project.ts';
import { getReadyRpcClient, useRpcReady } from '../../state/use-workbench-data.ts';
import { Progress } from '../overview/go-on.tsx';
import { Passage } from '../overview/passage.tsx';
import { usePageText } from '../overview/thing-parts.tsx';
import { type HighlightThing, thingsOf } from '../overview/things.ts';
import { useDayFormat, useToday } from '../../lib/day-format.ts';
import { useDeadlineIn } from '../days/parts.tsx';
import { Button } from '../ui/button.tsx';
import { ProjectBox } from './project-name.tsx';
import { Cover, Standings, useLastPageOfAll, useMistakesLeft } from './project-parts.tsx';
import type { ProjectRow } from './project-rows.ts';

const NOTHING = { chats: [], quizzes: [], reading: [] };

/** The one place to look first: the project that was open last. */
export function LastProject({
  row,
  isAlone,
  onPoint,
}: {
  row: ProjectRow;
  /** Nothing stands beside it. There is room for what they marked last. */
  isAlone: boolean;
  onPoint: (projectId: string | null) => void;
}) {
  const { t } = useLingui();
  const format = useDayFormat();
  const today = useToday();
  const now = useNow();
  const ago = useAgo();
  const deadlineIn = useDeadlineIn();
  const mistakesLeft = useMistakesLeft();
  const pageOfAll = useLastPageOfAll();
  const openProject = useOpenProject();
  const { project, standings } = row;
  const [due] = row.deadlines;
  const mark = useLastHighlight(project, isAlone);
  const pdf = project.activity?.lastPdf ?? null;
  const openedAt = project.activity?.lastOpenedAt ?? null;
  const mistakes = mistakesLeft(project);
  return (
    <ProjectBox
      project={project}
      box={
        <section
          dir={directionOfText(project.name)}
          className={`ov-card projects-last ${isAlone ? 'is-full' : 'is-wide'}`}
          data-marked={mark ? '' : undefined}
          onPointerEnter={() => onPoint(project.id)}
          onPointerLeave={() => onPoint(null)}
        />
      }
    >
      {({ name, menu, said }) => (
        <>
          <Cover key={pdf?.id} pdfId={pdf?.id ?? null} />
          <div className="projects-last-words">
            <h2>{name}</h2>
            {pdf?.section ? (
              <p className="projects-last-part">
                <bdi>{pdf.section}</bdi>
              </p>
            ) : null}
            <p className="projects-last-file">
              {pdf ? <bdi>{pdf.title}</bdi> : <Trans>No files yet</Trans>}
            </p>
            {due || standings.length > 0 || mistakes ? (
              <ul className="projects-facts">
                {due ? (
                  <li>
                    <bdi className="projects-due">{deadlineIn(due)}</bdi>
                    <small>
                      <bdi>{format.dayMonth(due.day)}</bdi>
                    </small>
                  </li>
                ) : null}
                {standings.length > 0 ? (
                  <li>
                    <Standings row={row} />
                  </li>
                ) : null}
                {mistakes ? (
                  <li>
                    <bdi>{mistakes}</bdi>
                    <small>
                      <Trans comment="Under the number of mistakes they made">to go over</Trans>
                    </small>
                  </li>
                ) : null}
              </ul>
            ) : null}
            <div className="ov-go-on-foot">
              {pdf?.page ? (
                <>
                  <span className="ov-meta">{pageOfAll(project)}</span>
                  <Progress page={pdf.page} pageCount={pdf.pageCount} />
                </>
              ) : null}
              <div className="projects-last-foot">
                <Button
                  variant="primary"
                  onClick={() => openProject(project, pdf ? 'reading' : undefined)}
                >
                  {pdf?.page ? (
                    <Trans comment="Button that opens a file on the page where they stopped">
                      Go on reading
                    </Trans>
                  ) : pdf ? (
                    <Trans comment="Button that opens a file for the first time">
                      Start reading
                    </Trans>
                  ) : (
                    <Trans comment="Button that opens a project">Open</Trans>
                  )}
                </Button>
                <span className="ov-meta" role="status">
                  <bdi>
                    {said ??
                      (openedAt
                        ? t({
                            message: `Opened ${ph({ when: inSentence(ago(openedAt, { now, today }), format.locale) })}`,
                            comment:
                              'When a project was open last; when is such as “2 hours ago” or “yesterday”',
                          })
                        : null)}
                  </bdi>
                </span>
              </div>
            </div>
          </div>
          {mark ? <LastMark mark={mark} project={project} /> : null}
          {menu}
        </>
      )}
    </ProjectBox>
  );
}

/** “Just now” goes on in small letters. */
const inSentence = (words: string, locale: string): string =>
  words.charAt(0).toLocaleLowerCase(locale) + words.slice(1);

/** Of theirs, and with words: a picture of an area says little by itself. */
function useLastHighlight(project: Project, isAsked: boolean): HighlightThing | null {
  const ready = useRpcReady();
  const { data } = useQuery({
    queryKey: queryKeys.crops(project.id, undefined),
    queryFn: () => getReadyRpcClient().listCrops({ projectId: project.id }),
    enabled: ready && isAsked,
    staleTime: 0,
  });
  return (isAsked && data && lastOf(data)) || null;
}

const lastOf = (crops: readonly Crop[]): HighlightThing | undefined =>
  thingsOf({
    crops,
    threads: [],
    notePages: [],
    items: [],
    artifacts: [],
    mistakes: [],
    readings: [],
    overview: NOTHING,
    kindOf: () => null,
    standingOf: () => null,
    chatTitle: () => '',
  }).find((thing): thing is HighlightThing => thing.kind === 'highlight' && thing.title !== '');

/** Without a plan there is no work to stand beside the project, but there is what they marked. */
function LastMark({ mark, project }: { mark: HighlightThing; project: Project }) {
  const { t } = useLingui();
  const openProject = useOpenProject();
  const openCrop = useReaderFocus((s) => s.openCrop);
  const { resourceId, pageNum } = mark.crop;
  const pageText = usePageText();
  return (
    <button
      type="button"
      className="projects-mark"
      title={t`What you highlighted last`}
      onClick={() => {
        openCrop(mark.crop.id);
        openProject(project, { fileId: resourceId, page: pageNum });
      }}
    >
      {/* Not the button itself, whose line stands between this and the project. */}
      <span dir={directionOfText(mark.title)} className="contents">
        <mark>
          <Passage thing={mark} />
        </mark>
        <span className="ov-meta">{pageText(resourceId, pageNum)}</span>
      </span>
    </button>
  );
}
