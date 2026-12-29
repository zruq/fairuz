import { useWords } from 'fairuz';
import { useState } from 'react';
import { useFormat } from './format';
import { PagesButton, StateMenu, TopicDetails } from './parts';
import { minutesOf, type PlanItem, type PlanTopic } from './plan';
import { usePlan } from './plan-context';
import { Chevron } from './plan-days';
import * as words from './words';

/** What the plan is about, and how well each topic is known. */
export function PlanTopics() {
  const { say } = useWords();
  const { plan } = usePlan();
  if (plan.topics.length === 0) return null;
  return (
    <section>
      <h2 className="item-band">{say(words.topics)}</h2>
      <ul className="item-rows">
        {plan.topics.map((topic) => (
          <TopicRow
            key={topic.id}
            topic={topic}
            items={plan.items.filter((i) => i.topicId === topic.id && !i.leftOut)}
          />
        ))}
      </ul>
    </section>
  );
}

function TopicRow({ topic, items }: { topic: PlanTopic; items: PlanItem[] }) {
  const { say } = useWords();
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const { question, outcome, note, said, check, pages } = topic;
  const left = minutesOf(items.filter((i) => !i.doneOn));
  return (
    <li>
      <div dir="auto" className="relative flex items-center gap-3 px-5.5 py-1.5 hover:bg-tint">
        {question || outcome || note || said || check || pages ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            // The whole row opens it; the state stays above.
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start text-sm text-stone-950 after:absolute after:inset-0"
          >
            <span>{topic.title}</span>
            <Chevron open={open} />
          </button>
        ) : (
          <span className="min-w-0 flex-1 text-sm text-stone-950">{topic.title}</span>
        )}
        <span className="relative z-10 flex">
          <StateMenu topic={topic} />
        </span>
        <span className="w-24 shrink-0 text-end text-xs text-stone-600 tabular-nums">
          <bdi>
            {items.length === 0
              ? null
              : left > 0
                ? say(words.left, { duration: format.duration(left) })
                : say(words.done)}
          </bdi>
        </span>
      </div>
      {open ? (
        <div className="space-y-2 px-5.5 pt-1 pb-3">
          <TopicDetails topic={topic} />
          {pages ? <PagesButton pages={pages} /> : null}
        </div>
      ) : null}
    </li>
  );
}
