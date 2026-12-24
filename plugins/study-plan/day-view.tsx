import { Markdown, useWords } from 'fairuz';
import type { DayViewProps } from 'fairuz/next';
import { useNow } from 'fairuz/next';
import { planNow } from './edit-plan';
import { useFormat } from './format';
import { StatePill, usePagesText } from './parts';
import type { Plan } from './plan';
import * as words from './words';

/** More about something in a plan, in the popup of the calendar and of today's work. */
export function DayView({ item, data, entryId }: DayViewProps<Plan>) {
  const { say } = useWords();
  const format = useFormat();
  const pagesText = usePagesText(item.projectId);
  const now = useNow();
  const part = planNow(data, now).items.find(({ id }) => id === entryId);
  if (!part) return null;
  const topic = data.topics.find(({ id }) => id === part.topicId);
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
        <span>{say(words.kinds[part.kind])}</span>
        {part.pages ? <span className="tabular-nums">{pagesText(part.pages)}</span> : null}
        {topic ? <StatePill state={topic.state} /> : null}
      </p>
      {part.steps.length > 1 ? (
        <ol className="list-decimal space-y-0.5 ps-4 text-sm text-stone-900 marker:text-stone-500">
          {part.steps.map((step) => (
            <li key={step.id}>
              <bdi>
                <Markdown inline>{step.text}</Markdown>
              </bdi>
            </li>
          ))}
        </ol>
      ) : null}
      {part.movedFrom && !part.doneOn ? (
        <p className="text-xs text-stone-600">
          {say(words.movedFrom, { day: format.day(part.movedFrom) })}
        </p>
      ) : null}
    </div>
  );
}
