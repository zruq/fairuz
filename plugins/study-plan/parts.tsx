import { Button, Icon, Markdown, Menu, openFile, useWords } from 'fairuz';
import { usePageNames } from 'fairuz/next';
import type { ReactNode } from 'react';
import { addDays } from './days';
import { isolate, useFormat } from './format';
import { BookIcon, ChevronIcon } from './icons';
import {
  isPlanOver,
  pagesOfStep,
  type PlanItem,
  type PlanPages,
  type PlanStep,
  type PlanTopic,
  stepsOf,
  TOPIC_STATES,
} from './plan';
import { usePlan } from './plan-context';
import * as words from './words';

/** The small parts of which a plan is made on its page. */

export const LINK =
  'cursor-pointer rounded-sm font-medium text-indigo-700 hover:text-indigo-900 hover:underline';

const STATE_STYLES: Record<PlanTopic['state'], string> = {
  solid: 'bg-correct-tint text-correct-words',
  shaky: 'bg-amber-100 text-amber-900',
  unchecked: 'bg-stone-200 text-stone-700',
  new: 'bg-stone-100 text-stone-600',
};
const PILL = 'inline-block shrink-0 rounded-full px-2 text-2xs font-medium whitespace-nowrap';

export function StatePill({ state }: { state: PlanTopic['state'] }) {
  const { say } = useWords();
  return <span className={`${PILL} ${STATE_STYLES[state]}`}>{say(words.states[state])}</span>;
}

/** The topic's state, which the learner can correct. */
export function StateMenu({ topic }: { topic: PlanTopic }) {
  const { say } = useWords();
  const { edit } = usePlan();
  const state = say(words.states[topic.state]);
  return (
    <Menu
      trigger={
        <button
          type="button"
          aria-label={say(words.stateOf, { topic: topic.title, state })}
          title={say(words.change)}
          className={`${PILL} cursor-pointer hover:brightness-95 ${STATE_STYLES[topic.state]}`}
        >
          {state}
        </button>
      }
      items={TOPIC_STATES.toReversed().map((next) => ({
        label: say(words.states[next]),
        // In words, for those who don't see the menu as well.
        ...(next === topic.state ? { hint: say(words.stateNow) } : {}),
        // Also for the state it already has: “Solid” again, after a quiz set it, leaves out the work
        // still planned.
        onSelect: () => edit({ kind: 'topic_state', topicId: topic.id, state: next }),
      }))}
    />
  );
}

/** "pp. 12–18", by what a page is called in the book. */
export function usePagesText(projectId: string): (pages: PlanPages) => string {
  const { say } = useWords();
  const names = usePageNames(projectId);
  return ({ resourceId, from: first, to: last }) => {
    const name = (page: number) => names?.(resourceId, page) ?? String(page);
    const [from, to] = [name(first), name(last)];
    return last > first ? say(words.pages, { from, to }) : say(words.page, { page: from });
  };
}

/** Opens the file at the first page. */
export function PagesButton({ pages }: { pages: PlanPages }) {
  const { item } = usePlan();
  const text = usePagesText(item.projectId);
  return (
    <button
      type="button"
      onClick={() => openFile(pages.resourceId, pages.from)}
      className="cursor-pointer rounded-full bg-tint px-2 py-0.5 text-xs text-stone-700 tabular-nums hover:text-indigo-800"
    >
      {text(pages)}
    </button>
  );
}

/** How many days "Move to" lists after today, or after the day it has, when there is no exam. */
const MOVE_DAYS = 21;

/** Leaving work out, and days to move it to: of those there can be many. */
function useDayMenu(items: PlanItem[]) {
  const { say } = useWords();
  const { plan, view, now, edit } = usePlan();
  const format = useFormat();
  const itemIds = items.map((i) => i.id);
  const current = items[0]?.date ?? null;
  const { today } = now;
  const from = current && current > today ? current : today;
  const last = plan.exam ? addDays(plan.exam, -1) : addDays(from, MOVE_DAYS);
  const days: string[] = [];
  for (let day = today; day <= last; day = addDays(day, 1)) if (day !== current) days.push(day);
  const hintOf = (day: string) => {
    if (now.freeDays.includes(day)) return say(words.keptFree);
    const minutes = view.days.find((d) => d.day === day)?.minutes ?? 0;
    return minutes > 0 ? format.duration(minutes) : undefined;
  };
  return {
    title: days.length > 0 ? say(words.moveOrLeaveOut) : undefined,
    items: [
      { label: say(words.leaveOut), onSelect: () => edit({ kind: 'leave_out', itemIds }) },
      ...days.map((day) => ({
        label: day === today ? say(words.today) : format.day(day),
        hint: hintOf(day),
        onSelect: () => edit({ kind: 'move', itemIds, day }),
      })),
    ],
  };
}

/** Moves a part to another day, or out of the plan. */
export function AnotherDay({ item }: { item: PlanItem }) {
  const { say } = useWords();
  return (
    <Menu
      trigger={
        <Button variant="ghost">
          <span className="flex items-center gap-1.5">
            {say(words.anotherDay)}
            <ChevronIcon size={9} />
          </span>
        </Button>
      }
      {...useDayMenu([item])}
    />
  );
}

/** The same for work without a day. */
export function ItemMenu({ items, name }: { items: PlanItem[]; name: string }) {
  const { say } = useWords();
  return (
    <Menu
      trigger={<Button variant="ghost" icon="more" aria-label={say(words.optionsFor, { name })} />}
      {...useDayMenu(items)}
    />
  );
}

/** What a topic is for: the question it ends with, else what they can do by then. */
export function TopicPurpose({ topic }: { topic: PlanTopic }) {
  const { say } = useWords();
  return topic.question ? (
    <div className="flex flex-wrap gap-x-1.5">
      <span className="text-stone-500">{say(words.byTheEnd)}</span>
      <div className="min-w-0 text-stone-900" dir="auto">
        <Markdown>{topic.question}</Markdown>
      </div>
    </div>
  ) : topic.outcome ? (
    <p dir="auto">{topic.outcome}</p>
  ) : null;
}

/** What a topic is for, and where its state comes from. */
export function TopicDetails({ topic }: { topic: PlanTopic }) {
  const { say } = useWords();
  const format = useFormat();
  const { edit } = usePlan();
  const { check } = topic;
  return (
    <div className="space-y-1 text-xs text-stone-700">
      <TopicPurpose topic={topic} />
      {check ? (
        <p>
          {say(words.lastQuiz, {
            right: check.right,
            total: check.total,
            day: format.day(check.day),
          })}
        </p>
      ) : topic.note ? (
        <p dir="auto">{topic.note}</p>
      ) : null}
      {topic.said ? (
        <p>
          {say(words.youSaid, { words: isolate(topic.said) })}{' '}
          <button
            type="button"
            className={LINK}
            onClick={() => edit({ kind: 'said', topicId: topic.id, said: '' })}
          >
            {say(words.remove)}
          </button>
        </p>
      ) : null}
    </div>
  );
}

// --- Steps ---

const STEP_ICONS: Record<PlanStep['kind'], ReactNode> = {
  read: <BookIcon size={12} />,
  note: <Icon name="note" size={12} />,
  board: <Icon name="edit" size={12} />,
  talk: <Icon name="chat" size={12} />,
  quiz: <Icon name="quiz" size={12} />,
  search: <Icon name="search" size={12} />,
  away: null,
};
const PART = 'flex items-baseline gap-1 whitespace-nowrap [&>svg]:shrink-0 [&>svg]:self-center';

function StepKind({ kind }: { kind: Exclude<PlanStep['kind'], 'read'> }) {
  const { say } = useWords();
  return (
    <span className={PART}>
      {STEP_ICONS[kind]}
      {say(words.stepKinds[kind])}
    </span>
  );
}

/** What a step opens: what it is done in, and the pages. */
export function Opens({ item, step }: { item: PlanItem; step: PlanStep }) {
  const pagesText = usePagesText(usePlan().item.projectId);
  const pages = pagesOfStep(item, step);
  return (
    <span className="flex shrink-0 items-baseline gap-2.5 text-xs font-normal text-stone-500">
      {step.kind === 'read' ? null : <StepKind kind={step.kind} />}
      {pages ? <span className="whitespace-nowrap tabular-nums">{pagesText(pages)}</span> : null}
    </span>
  );
}

/** What a part is done with, each thing once. */
export function Uses({ item }: { item: PlanItem }) {
  const pagesText = usePagesText(usePlan().item.projectId);
  const steps = stepsOf(item);
  const kinds = [...new Set(steps.map(({ kind }) => kind))].filter((kind) => kind !== 'read');
  const pages = item.pages ?? steps.find((step) => step.pages)?.pages;
  return (
    <span className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-xs text-stone-600">
      {pages ? (
        <span className={`tabular-nums ${PART}`}>
          {STEP_ICONS.read}
          {pagesText(pages)}
        </span>
      ) : null}
      {kinds.map((kind) => (
        <StepKind key={kind} kind={kind} />
      ))}
    </span>
  );
}

/** Whether nothing of a plan can be put on a day any more. */
export const isBehind = (exam: string | null, today: string) =>
  isPlanOver({ exam }, today) || exam === today;
