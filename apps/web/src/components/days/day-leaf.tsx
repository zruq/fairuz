import { weekdayOf } from '@fairuz/contracts';
import { useDayFormat } from '../../lib/day-format.ts';
import './day-leaf.css';

/** A day as on the leaf of a calendar. With the day it was until now, the leaf turns to the new one. */
export function DayLeaf({ day, was = null }: { day: string; was?: string | null }) {
  const isTurned = was !== null && was !== day;
  return (
    <span className="day-leaf" data-turned={isTurned ? (was < day ? 'on' : 'back') : undefined}>
      {isTurned ? <Leaf day={was} /> : null}
      <Leaf day={day} />
    </span>
  );
}

function Leaf({ day }: { day: string }) {
  const format = useDayFormat();
  return (
    <span>
      <small>{format.weekday(weekdayOf(day))}</small>
      <b>{format.dayNumber(day)}</b>
    </span>
  );
}
