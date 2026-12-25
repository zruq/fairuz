import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Project } from '@fairuz/contracts';
import { type KeyboardEvent, useRef } from 'react';
import { type NotOpened, isAnyLeftOut } from '../../state/opened-files.ts';
import { type AskedFiles, useOpenedFiles } from '../../state/use-opened-files.ts';
import { useNow } from '../../lib/use-now.ts';
import { useDayFormat, useToday } from '../../lib/day-format.ts';
import { Cover, LastOpened, WhereReadingStopped } from '../projects/project-parts.tsx';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';
import { ProgressBar } from '../ui/progress-bar.tsx';
import { LeftOutLines } from './left-out.tsx';

/**
 * What becomes of files that the system asked Fairuz to open. One that is in a project opens
 * there without a word. For any other, this asks which project it is for.
 */
export function OpenedFiles() {
  const { behind, asked, adding, error, addTo, startProject, stop, close } = useOpenedFiles();
  return (
    <>
      {behind ? <ComesLater names={behind} /> : null}
      <DialogRoot
        open={asked !== null}
        onOpenChange={(open) => {
          if (!open && !adding) close();
        }}
        // A click beside it would lose the files.
        disablePointerDismissal
      >
        {asked && asked.items.length > 0 ? (
          <Question
            asked={asked}
            adding={adding}
            error={error}
            onPick={addTo}
            onNew={startProject}
            onStop={stop}
          />
        ) : asked ? (
          <NotOpenedAtAll leftOut={asked.leftOut} />
        ) : null}
      </DialogRoot>
    </>
  );
}

function Question({
  asked,
  adding,
  error,
  onPick,
  onNew,
  onStop,
}: {
  asked: AskedFiles;
  adding: { current: number; total: number } | null;
  error: string | null;
  onPick: (project: Project) => void;
  onNew: () => void;
  onStop: () => void;
}) {
  const { t } = useLingui();
  const format = useDayFormat();
  const today = useToday();
  const now = useNow();
  const first = useRef<HTMLButtonElement>(null);
  const { items, projects, leftOut } = asked;
  const titles = items.map((item) => item.title);
  const [title] = titles;
  const count = titles.length;
  return (
    <DialogContent
      title={
        count === 1
          ? t({
              message: `Which project is “${ph({ title: title! })}” for?`,
              comment: 'title of a file',
            })
          : t({
              message: plural(count, {
                one: 'Which project is this file for?',
                other: 'Which project are these # files for?',
              }),
            })
      }
      description={
        count === 1 ? undefined : (
          <span className="line-clamp-3 wrap-anywhere">{format.names(titles)}</span>
        )
      }
      wide
      initialFocus={first}
    >
      <div data-opened-files>
        <ul
          aria-label={t`Projects`}
          onKeyDown={moveBetweenRows}
          className="projects-table is-choice -mx-5 max-h-[50vh] overflow-y-auto border-y border-stone-200"
        >
          {projects.map((project, i) => (
            <li key={project.id} className="projects-line projects-row">
              <Cover pdfId={project.activity?.lastPdf?.id ?? null} />
              <div className="min-w-0 py-2">
                <button
                  ref={i === 0 ? first : undefined}
                  type="button"
                  dir="auto"
                  disabled={adding !== null}
                  onClick={() => onPick(project)}
                  className="projects-open projects-text line-clamp-2 w-full cursor-pointer text-sm leading-snug font-semibold text-stone-950 disabled:cursor-default"
                >
                  {project.name}
                </button>
                <p className="mt-0.5 flex gap-3 text-xs text-stone-600">
                  <WhereReadingStopped project={project} />
                </p>
              </div>
              <LastOpened
                label={t({
                  message: 'Last opened',
                  comment: 'Column of a table of projects: when',
                })}
                at={project.activity?.lastOpenedAt ?? null}
                now={now}
                today={today}
              />
            </li>
          ))}
        </ul>
        <LeftOut leftOut={leftOut} />
        {error ? (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <DialogFooter className="items-center">
          {adding ? (
            <>
              <div role="status" className="me-auto flex min-w-0 flex-1 items-center gap-2 text-sm">
                <span className="shrink-0 text-stone-600">
                  {adding.total > 1 ? (
                    <Trans>
                      Adding {ph({ current: adding.current })} of {ph({ total: adding.total })}…
                    </Trans>
                  ) : (
                    <Trans>Adding…</Trans>
                  )}
                </span>
                <ProgressBar
                  fraction={(adding.current - 1) / adding.total}
                  unknown={adding.total === 1}
                />
              </div>
              {adding.total > 1 ? (
                <Button variant="ghost" onClick={onStop}>
                  <Trans>Stop</Trans>
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <DialogClose
                render={
                  <Button variant="ghost">
                    <Trans>Cancel</Trans>
                  </Button>
                }
              />
              <Button variant="secondary" onClick={onNew}>
                <Trans>New project</Trans>
              </Button>
            </>
          )}
        </DialogFooter>
      </div>
    </DialogContent>
  );
}

/** As in the table of projects. */
function moveBetweenRows(e: KeyboardEvent<HTMLUListElement>): void {
  const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (move === 0) return;
  e.preventDefault();
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('.projects-open')];
  rows[rows.indexOf(e.target as HTMLElement) + move]?.focus();
}

/** Nothing is left to ask about. */
function NotOpenedAtAll({ leftOut }: { leftOut: NotOpened }) {
  const { t } = useLingui();
  const count = Object.values(leftOut).flat().length;
  return (
    <DialogContent
      title={t({
        message: plural(count, { one: 'This can’t be opened', other: 'These can’t be opened' }),
        comment: 'About files that were opened from outside the app',
      })}
    >
      <div data-opened-files>
        <LeftOut leftOut={leftOut} />
        <DialogFooter>
          <DialogClose
            render={
              <Button>
                <Trans>Close</Trans>
              </Button>
            }
          />
        </DialogFooter>
      </div>
    </DialogContent>
  );
}

function LeftOut({ leftOut }: { leftOut: NotOpened }) {
  const { t } = useLingui();
  const format = useDayFormat();
  if (!isAnyLeftOut(leftOut)) return null;
  return (
    <div role="alert" className="mt-3 space-y-1 text-sm text-pretty text-amber-800">
      {leftOut.folders.length > 0 ? (
        <p className="line-clamp-4 wrap-anywhere">
          {t({
            message: `Only files can be opened, not folders: ${ph({ names: format.names(leftOut.folders) })}. To add what is in a folder, drop it on a project.`,
            comment: 'names is one or more names of folders',
          })}
        </p>
      ) : null}
      <LeftOutLines {...leftOut} />
    </div>
  );
}

/** Another window is open, and what is in it comes first. */
function ComesLater({ names }: { names: readonly string[] }) {
  const { t } = useLingui();
  const [name] = names;
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-[70] flex justify-center px-4"
    >
      <div className="fairuz-message">
        <p className="me-2 line-clamp-2 py-1 wrap-anywhere">
          {names.length === 1
            ? t({
                message: `“${ph({ name: name! })}” opens once this window is closed.`,
                comment: 'name of a file. This window is a dialog on the screen',
              })
            : t({
                message: plural(names.length, {
                  one: '# file opens once this window is closed.',
                  other: '# files open once this window is closed.',
                }),
                comment: 'This window is a dialog on the screen',
              })}
        </p>
      </div>
    </div>
  );
}
