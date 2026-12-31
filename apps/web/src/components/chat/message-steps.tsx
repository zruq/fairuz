import { useLingui } from '@lingui/react/macro';
import {
  type NotePage,
  type PythonPicture,
  type PythonSandboxResult,
  SAVE_QUIZ_TOOL,
  type StepTarget,
  type WebPage,
} from '@fairuz/contracts';
import { type ComponentProps, useState } from 'react';
import { baseToolName, siteOf } from '../../lib/tool-labels.ts';
import { NoteTargetItems } from '../notes/note-target-items.tsx';
import type { NoteTarget } from '../notes/use-note-targets.ts';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon, NoteIcon } from '../ui/icons.tsx';
import { MenuPopup, MenuRoot, MenuTrigger } from '../ui/menu.tsx';
import { LargerPicture, type ShownPicture } from '../ui/larger-picture.tsx';
import { type ItemTitle, type LiveStep, type StepRow, toRows } from './step-rows.ts';
import { isCalculation } from './tries.ts';
import { useDrawingImageUrlBuilder } from '../../state/use-workbench-data.ts';
import { PAPER } from './tokens/cutting.tsx';
import { MathLabel } from './tokens/math-label.tsx';
import { Stone } from '../ui/stone.tsx';
import type { Plot } from './use-quotes.ts';
import { useIsQuizOpen, useQuizzesTaken, useShowsWork } from './use-quizzes-taken.ts';

interface PlotNotes {
  targets: readonly NoteTarget[];
  /** `null` for a new page. */
  onCopy: (plot: Plot, target: NotePage | null) => void;
}

/**
 * What the tutor did while answering, in plain words. Calculations open to show the work, and web
 * searches the pages they found.
 * Sits in a `TUTOR_REPLY`: the first step is beside the tutor's mark, and each later one has a small
 * nuqta under it in the same margin.
 */
export function MessageSteps({
  steps,
  live = false,
  itemTitle,
  namesFiles,
  showsWork,
  hidesSources = steps.some(({ toolName }) => baseToolName(toolName) === SAVE_QUIZ_TOOL),
  plotNotes,
  onOpenTarget,
}: {
  steps: readonly LiveStep[];
  live?: boolean;
  /** What an item is called on screen; undefined when it is gone. */
  itemTitle?: ItemTitle;
  /** Says which file each step was about, where nothing opens it. */
  namesFiles?: boolean;
  /** Calculations can be opened: no quiz they belong to is still to be taken. */
  showsWork?: boolean;
  /**
   * Leaves out what was looked up, and on which page: a quiz of the reply is still to be taken. While
   * the reply is written, that is as soon as there is one, if nobody knows it before.
   */
  hidesSources?: boolean;
  /** Where a plot can be saved to. */
  plotNotes?: PlotNotes;
  /** Opens what a step worked on ("Drew on your whiteboard" opens that board). */
  onOpenTarget?: (target: StepTarget) => void;
}) {
  const { t } = useLingui();
  const rows = toRows(steps, itemTitle, { namesFiles, showsWork, hidesSources });
  if (rows.length === 0) return null;
  return (
    <ul aria-label={t`What Fairuz did`}>
      {rows.map((row, i) => (
        <StepItem
          key={row.key}
          row={row}
          first={i === 0}
          pending={live && i === rows.length - 1}
          plotNotes={plotNotes}
          onOpenTarget={onOpenTarget}
        />
      ))}
    </ul>
  );
}

const NONE: readonly string[] = [];

/**
 * The steps of a saved reply. Calculations stay closed while they could answer a quiz, and what the
 * tutor read for a quiz is not told before that was taken: one of its own, or that it was asked about.
 */
export function ReplySteps({
  projectId,
  ownQuizIds,
  quizIds,
  askedQuizIds = NONE,
  savedAt,
  ...props
}: Omit<ComponentProps<typeof MessageSteps>, 'live' | 'showsWork' | 'hidesSources'> & {
  projectId: string;
  /** Those the reply saved. Null while it is not known which items are quizzes. */
  ownQuizIds: readonly string[] | null;
  /** Those its chat is about, the one on screen, and those the tutor had looked at by then. */
  quizIds: readonly string[] | null;
  /** The one that was asked about before it, if there is one. Null as above. */
  askedQuizIds?: readonly string[] | null;
  savedAt: string;
}) {
  const hasWork = props.steps.some(isCalculation);
  const showsWork = useShowsWork(projectId, {
    ownQuizIds: hasWork ? ownQuizIds : [],
    quizIds: hasWork ? quizIds : [],
    savedAt,
  });
  const areOwnTaken = useQuizzesTaken(projectId, { quizIds: ownQuizIds, savedAt });
  const isAskedOpen = useIsQuizOpen(projectId, askedQuizIds);
  const hidesSources = !areOwnTaken || isAskedOpen;
  return <MessageSteps {...props} showsWork={showsWork} hidesSources={hidesSources} />;
}

function StepItem({
  row,
  first,
  pending,
  plotNotes,
  onOpenTarget,
}: {
  row: StepRow;
  /** Beside the tutor's mark, which stands in for the step's own dot. */
  first: boolean;
  pending: boolean;
  plotNotes?: PlotNotes;
  onOpenTarget?: (target: StepTarget) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const expandable = Boolean(row.calculation ?? row.webPages);
  const target = !expandable && onOpenTarget ? row.target : null;
  const interactive = expandable || target !== null;
  return (
    <li className="relative text-xs">
      {first ? null : <StepDot failed={row.tone === 'failed'} pending={pending} />}
      <button
        type="button"
        disabled={!interactive}
        onClick={() => {
          if (target) onOpenTarget?.(target);
          else setOpen((v) => !v);
        }}
        aria-expanded={expandable ? open : undefined}
        title={target ? t`Open it` : undefined}
        className={`group/step flex items-start gap-1.5 rounded-control py-0.5 pe-1.5 text-start text-stone-500 ${interactive ? 'cursor-pointer hover:text-stone-900' : 'cursor-default'}`}
      >
        <span
          dir="auto"
          className={
            target
              ? 'underline decoration-stone-300 decoration-dotted underline-offset-2 group-hover/step:decoration-stone-500'
              : undefined
          }
        >
          {row.label}
        </span>
        {expandable ? (
          <ChevronDownIcon
            size={12}
            className={`mt-0.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        ) : null}
      </button>
      {row.calculation && row.pictures ? (
        <Pictures pictures={row.pictures} label={row.calculation.claim} notes={plotNotes} />
      ) : null}
      {open && row.calculation ? <Calculation calculation={row.calculation} /> : null}
      {open && row.webPages ? <WebPageList pages={row.webPages} /> : null}
    </li>
  );
}

/** A step's place in the reply's margin: the nuqta of the mark above it, at the same lean. */
function StepDot({ failed, pending }: { failed: boolean; pending: boolean }) {
  return (
    <span
      aria-hidden
      className="chat-reply-line absolute -start-(--chat-margin) top-0 flex h-5 w-4 items-center justify-center"
    >
      {pending ? (
        <Stone />
      ) : (
        <span
          className={`size-1.25 rotate-32 ${failed ? 'border border-stone-400' : 'bg-stone-400'}`}
        />
      )}
    </span>
  );
}

/** The pages a web search found. They open in the learner's browser, never inside the app. */
function WebPageList({ pages }: { pages: readonly WebPage[] }) {
  return (
    <ul className="mt-1 mb-1.5 space-y-1 rounded-xl border border-stone-200 bg-white p-3">
      {pages.map((page) => (
        <li key={page.url} className="flex items-baseline gap-2">
          <a
            href={page.url}
            target="_blank"
            rel="noopener noreferrer"
            title={page.url}
            dir="auto"
            className="min-w-0 truncate text-stone-800 underline decoration-stone-300 underline-offset-2 hover:decoration-stone-500"
          >
            {page.title}
          </a>
          <span dir="ltr" className="shrink-0 text-stone-500">
            {siteOf(page.url)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What was worked out, the code for it and what came out. */
function Calculation({ calculation }: { calculation: PythonSandboxResult }) {
  const { claim, code, stdout, stderr, pictures, showsPictures } = calculation;
  const output = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
  return (
    <div className="mt-1 mb-1.5 rounded-xl border border-stone-200 bg-white p-3">
      <p className="text-sm text-stone-800" dir="auto">
        <MathLabel text={claim} />
      </p>
      <div className="mt-2 space-y-1.5" dir="ltr">
        <pre className="overflow-x-auto rounded-lg bg-stone-50 p-2.5 font-mono text-2xs text-stone-700">
          {code}
        </pre>
        {output ? (
          <pre className="overflow-x-auto rounded-lg bg-stone-50 p-2.5 font-mono text-2xs text-stone-500">
            {output}
          </pre>
        ) : null}
      </div>
      {pictures && !showsPictures ? <Pictures pictures={pictures} label={claim} /> : null}
    </div>
  );
}

/**
 * What Python drew. Plots are black on white, so they stay on paper in the dark too. A chat is narrow
 * for several of them in one picture, so a press shows it larger.
 */
function Pictures({
  pictures,
  label,
  notes,
}: {
  pictures: readonly PythonPicture[];
  label: string;
  /** Without it, they can only be looked at. */
  notes?: PlotNotes;
}) {
  const { t } = useLingui();
  const urlOf = useDrawingImageUrlBuilder();
  const [larger, setLarger] = useState<ShownPicture | null>(null);
  return (
    <div className="mt-1.5 mb-2 space-y-2">
      {pictures.map(({ drawingId, width, height }) => {
        const url = urlOf(drawingId);
        return url ? (
          <div key={drawingId} className="group/plot relative w-fit max-w-full">
            <button
              type="button"
              onClick={() => setLarger({ src: url, words: label })}
              title={t`See it larger`}
              className="block max-w-full cursor-zoom-in rounded-xl"
            >
              <img
                src={url}
                alt={label}
                width={width}
                height={height}
                className={`${PAPER} h-auto max-w-full rounded-xl border border-stone-200`}
              />
            </button>
            {notes ? (
              <MenuRoot>
                <MenuTrigger
                  aria-label={t`Save to note`}
                  title={t`Save to note`}
                  render={
                    <Button
                      icon={<NoteIcon size={14} />}
                      className="is-floating absolute end-1.5 top-1.5 size-7 opacity-0 group-hover/plot:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 pointer-coarse:opacity-100"
                    />
                  }
                />
                <MenuPopup align="end" className="max-h-80 max-w-64 overflow-y-auto">
                  <NoteTargetItems
                    targets={notes.targets}
                    onCopy={(target) => notes.onCopy({ drawingId, claim: label }, target)}
                  />
                </MenuPopup>
              </MenuRoot>
            ) : null}
          </div>
        ) : null;
      })}
      <LargerPicture picture={larger} onClose={() => setLarger(null)} />
    </div>
  );
}
