import type { LookProps } from 'fairuz/next';
import { beginningOf, type List, listIn } from './list';
import './look.css';

const MOST_PARTS = 5;
const MOST_NEEDS = 4;

/** What to know first, from further away: the contents of the book, with what is needed before it. */
export function ListLook({ data }: LookProps<List>) {
  const list = listIn(data);
  if (!list) return null;
  const from = beginningOf(list);
  const parts = list.parts.slice(from, from + MOST_PARTS);
  // One box is what it is known by, and more of them would be a list like any other.
  const needing = parts.find(({ needs }) => needs.length > 0);
  return (
    <span className="know-first-look">
      <span className="know-first-look-page">
        {parts.map((part) => (
          <span key={part.id}>
            {part === needing ? (
              <span className="know-first-look-needs">
                {part.needs.slice(0, MOST_NEEDS).map(({ id, name, known }) => (
                  <span key={id} dir="auto" data-known={known || undefined}>
                    {name}
                  </span>
                ))}
              </span>
            ) : null}
            <span dir="auto" className="know-first-look-part">
              <i>{part.number}</i>
              <span>{part.title}</span>
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}
