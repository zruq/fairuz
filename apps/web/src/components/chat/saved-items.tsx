import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  type Artifact,
  type MessageStep,
  type NotePage,
  notesWritten,
  type PluginItem,
} from '@fairuz/contracts';
import type { ReactNode } from 'react';
import { summarizeArtifact } from '../../lib/artifact-summary.ts';
import { noteDisplayTitle } from '../../lib/default-titles.ts';
import { noteLabel, workLabel } from '../../lib/labels.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { isPluginTool, stepTarget } from '../../lib/tool-labels.ts';
import { itemKind } from '../../plugins/plugins.ts';
import { useQuizRunData } from '../../state/use-workbench-data.ts';
import { quizProgress } from '../artifacts/quiz/quiz-logic.ts';
import { OUTCOME_LABELS } from '../artifacts/quiz/worksheet.tsx';
import { artifactIcon, noteIcon } from '../primitive-icons.ts';

/** What the tutor made in a reply, a row each, in the flow of a `TUTOR_REPLY`. */
export function SavedItems({
  ids,
  itemsById,
  isReady,
  onOpen,
}: {
  ids: readonly string[];
  itemsById: ReadonlyMap<string, Artifact>;
  /** The project's items are loaded, so one that is not there was deleted. */
  isReady: boolean;
  onOpen: (artifactId: string) => void;
}) {
  if (ids.length === 0) return null;
  return (
    <div className="space-y-1">
      {ids.map((id) => {
        const item = itemsById.get(id);
        if (item) return <SavedItemRow key={id} item={item} onOpen={() => onOpen(id)} />;
        return isReady ? (
          <p key={id} className="py-1.5 text-xs text-stone-500">
            <Trans>Saved item no longer available</Trans>
          </p>
        ) : null;
      })}
    </div>
  );
}

/** The items that plugins' tools made or changed in a reply, each once. */
export const itemsMadeIn = (steps: readonly MessageStep[]): string[] => [
  ...new Set(
    steps.flatMap((step) => {
      const target = isPluginTool(step.toolName) ? stepTarget(step) : null;
      return target?.kind === 'plugin_item' ? [target.id] : [];
    }),
  ),
];

/** Those with a cover, as they are now. */
export const madeOf = (steps: readonly MessageStep[], items: readonly PluginItem[]) =>
  itemsMadeIn(steps).flatMap((id) => {
    const item = items.find((one) => one.id === id);
    const kind = item && !item.inNote ? itemKind(item) : null;
    return item && kind?.hasCover ? [{ item, kind }] : [];
  });

/**
 * The same for items of plugins, those with a cover: they are to be read or worked through like
 * our own. A board that the tutor drew on is open beside the chat, or its step leads there.
 */
export function MadeItems({
  steps,
  items,
  onOpen,
}: {
  steps: readonly MessageStep[];
  /** Those that can be opened: not of a plugin that is off. */
  items: readonly PluginItem[];
  onOpen: (itemId: string) => void;
}) {
  const { t } = useLingui();
  const rows = madeOf(steps, items);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-1">
      {rows.map(({ item, kind }) => (
        <Row
          key={item.id}
          icon={<kind.icon size={16} />}
          title={item.title}
          action={t({ message: 'Open', context: 'open saved work' })}
          fact={t(kind.name)}
          onOpen={() => onOpen(item.id)}
        />
      ))}
    </div>
  );
}

/** The notes that the tutor wrote in, a row each. One that was deleted since has none. */
export function WrittenNotes({
  steps,
  notes,
  onOpen,
}: {
  steps: readonly MessageStep[];
  notes: readonly NotePage[];
  onOpen: (note: NotePage) => void;
}) {
  const { t } = useLingui();
  const rows = notesWritten(steps).flatMap((id) => notes.find((note) => note.id === id) ?? []);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-1">
      {rows.map((note) => {
        const Icon = noteIcon(note);
        return (
          <Row
            key={note.id}
            icon={<Icon size={16} />}
            title={noteDisplayTitle(note)}
            action={t({ message: 'Open', context: 'open saved work' })}
            fact={t(noteLabel(note))}
            onOpen={() => onOpen(note)}
          />
        );
      })}
    </div>
  );
}

function SavedItemRow({ item, onOpen }: { item: Artifact; onOpen: () => void }) {
  const { t } = useLingui();
  const { action, fact, isLoading } = useStanding(item);
  const Icon = artifactIcon(item);
  return (
    <Row
      icon={<Icon size={16} role="img" aria-hidden={false} aria-label={t(workLabel(item))} />}
      title={item.title}
      action={action}
      fact={fact}
      isLoading={isLoading}
      onOpen={onOpen}
    />
  );
}

function Row({
  icon,
  title,
  action,
  fact,
  isLoading = false,
  end,
  onOpen,
}: {
  icon: ReactNode;
  title: string;
  action: string;
  fact: string;
  isLoading?: boolean;
  end?: ReactNode;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      dir={directionOfText(title)}
      onClick={onOpen}
      className="reply-row group/item cursor-pointer text-start hover:bg-tint focus-visible:-outline-offset-2"
    >
      {/* In line with the tutor's mark and the dots of its steps. */}
      <span className="chat-reply-line absolute start-1.5 top-1.5 flex h-5 w-4 items-center justify-center text-indigo-600">
        {icon}
      </span>
      <span className="block font-semibold text-pretty text-stone-950">
        <bdi>{title}</bdi>
      </span>
      {/* Keeps its place until it is known how far a quiz is: “Take quiz” must not flash first. */}
      <span
        className={`mt-0.5 flex flex-wrap items-baseline gap-x-2.5 text-xs ${isLoading ? 'invisible' : ''}`}
      >
        <span className="font-medium text-indigo-700 underline decoration-indigo-300 underline-offset-[3px] group-hover/item:decoration-indigo-600">
          {action}
        </span>
        <bdi className="text-stone-500 tabular-nums">{fact}</bdi>
        {end}
      </span>
    </button>
  );
}

/** What can be done with an item now, and one fact about it: how far the learner is, or its size. */
function useStanding(item: Artifact): { action: string; fact: string; isLoading?: boolean } {
  const { t } = useLingui();
  const quiz = item.primitive === 'assessment' ? item : null;
  const { result, query } = useQuizRunData(quiz?.projectId, quiz?.id);

  switch (item.primitive) {
    case 'assessment': {
      const { payload } = item;
      const progress = quizProgress(payload, result);
      const { total } = progress;
      switch (progress.stage) {
        case 'new':
          return {
            action: t`Take quiz`,
            fact:
              payload.mode === 'timed'
                ? summarizeArtifact(item)
                : t({ message: plural(total, { one: '# question', other: '# questions' }) }),
            isLoading: query.isPending,
          };
        case 'started':
          return {
            action: t({ message: 'Continue', context: 'a quiz that was begun' }),
            fact: t({
              message: plural(
                { questionCount: total },
                {
                  one: `${ph({ answeredCount: progress.answered })} of # answered`,
                  other: `${ph({ answeredCount: progress.answered })} of # answered`,
                },
              ),
              comment: 'Progress through a quiz',
            }),
          };
        case 'grading':
          return { action: t`See results`, fact: t(OUTCOME_LABELS.grading) };
        case 'done':
          return {
            action: t`See results`,
            fact: t({
              message: plural(
                { total },
                {
                  one: `${ph({ correct: progress.correct })} of # correct`,
                  other: `${ph({ correct: progress.correct })} of # correct`,
                },
              ),
              comment: 'Quiz score: {correct} questions right out of # questions',
            }),
          };
      }
    }
    case 'mistake':
      return {
        action: t({ message: 'Work on it', comment: 'Opens the page of a mistake' }),
        fact: summarizeArtifact(item),
      };
  }
}
