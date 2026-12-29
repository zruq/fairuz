import { Trans, useLingui } from '@lingui/react/macro';
import { directionOfText } from '../../lib/text-direction.ts';
import { DayRowInProject } from '../days/day-row.tsx';
import { DaysContext } from '../days/days-context.ts';
import { Name, useDeadlineIn } from '../days/parts.tsx';
import { openSource } from '../days/popups.tsx';
import { useDaysState } from '../days/use-days-state.ts';
import { Button } from '../ui/button.tsx';
import { NuqtaIcon } from '../ui/icons.tsx';
import { Card } from './card.tsx';
import { ThingIcon, useShortFact, useStanding } from './thing-parts.tsx';
import type { Begun } from './things.ts';
import type { OverviewActions } from './use-overview.ts';

/** With a full day of work above them, fewer have room. */
const MOST_BEGUN = 3;

/** What this project has for today, from everything in it that has days. */
export function useTodaysWork(projectId: string) {
  const state = useDaysState({ withoutOver: true });
  const work = state
    .on(state.today)
    .sheets.filter(({ source }) => source.projectId === projectId)
    .flatMap(({ source, entries }) => entries.map((entry) => ({ source, entry })));
  const deadline = state.sources
    .filter((source) => source.projectId === projectId)
    .flatMap((source) => source.entries.map((entry) => ({ source, entry })))
    .flatMap(({ source, entry }) =>
      entry.isDeadline && entry.day && entry.day >= state.today
        ? [{ source, title: entry.title, day: entry.day }]
        : [],
    )
    .toSorted((a, b) => a.day.localeCompare(b.day))[0];
  return { state, work, deadline: deadline ?? null };
}
export type TodaysWork = ReturnType<typeof useTodaysWork>;

/** What is planned for today, and what was begun and waits for them. */
export function Today({
  today,
  begun,
  actions,
}: {
  today: TodaysWork;
  begun: Begun;
  actions: OverviewActions;
}) {
  const { t } = useLingui();
  const { state, work, deadline } = today;
  const next = work.find(({ entry }) => !entry.isDone)?.entry;
  return (
    <DaysContext value={state}>
      <Card
        title={work.length > 0 ? t`Today` : <BegunTitle />}
        className="ov-today"
        end={deadline && work.length > 0 ? <NextDeadline {...deadline} /> : null}
      >
        {work.length > 0 ? (
          <ul>
            {work.map(({ source, entry }) => (
              <DayRowInProject
                key={`${source.id}/${entry.id}`}
                source={source}
                entry={entry}
                isNext={entry === next}
              />
            ))}
          </ul>
        ) : null}
        <BegunThings
          begun={begun}
          actions={actions}
          most={work.length > 2 ? MOST_BEGUN - 1 : MOST_BEGUN}
          hasTitle={work.length > 0}
        />
      </Card>
    </DaysContext>
  );
}

const BegunTitle = () => (
  <Trans comment="Heading over what they began and did not finish: a quiz, a chapter, a question to answer">
    Not finished yet
  </Trans>
);

/** What is due next in the project, such as an exam. Opens what it is of. */
function NextDeadline({ source, title, day }: NonNullable<TodaysWork['deadline']>) {
  const deadlineIn = useDeadlineIn();
  return (
    <Button variant="ghost" title={title} onClick={() => openSource(source)}>
      {deadlineIn({ title, day })}
    </Button>
  );
}

function BegunThings({
  begun: { question, others },
  actions,
  most,
  hasTitle,
}: {
  begun: Begun;
  actions: OverviewActions;
  most: number;
  hasTitle: boolean;
}) {
  const shortFact = useShortFact();
  const standing = useStanding();
  const shown = others.slice(0, question ? most - 1 : most);
  if (!question && shown.length === 0) return null;
  return (
    <>
      {hasTitle ? (
        <h2>
          <BegunTitle />
        </h2>
      ) : null}
      <ul>
        {question ? (
          <li dir={directionOfText(question.question ?? '')}>
            <span className="ov-begun is-tutor">
              <NuqtaIcon size={16} />
            </span>
            <button type="button" onClick={() => actions.open(question)}>
              <Trans comment="Opens the chat where the tutor asked something that has no answer yet">
                Answer Fairuz
              </Trans>
              <small>
                <span dir="auto" className="ov-question line-clamp-3">
                  {question.question}
                </span>
              </small>
            </button>
          </li>
        ) : null}
        {shown.map((thing) => (
          <li key={thing.key} dir={directionOfText(thing.title)}>
            <span className="ov-begun">
              <ThingIcon thing={thing} size={15} />
            </span>
            <button type="button" onClick={() => actions.open(thing)}>
              <Name className="truncate">{thing.title}</Name>
              <small>
                <bdi>{thing.kind === 'quiz' ? standing(thing) : shortFact(thing)}</bdi>
              </small>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
