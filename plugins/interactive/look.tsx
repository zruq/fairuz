import type { ItemData } from 'fairuz';
import type { LookProps } from 'fairuz/next';
import { useMemo } from 'react';
import './look.css';
import { type PageData, readPage } from './page-data';

const HEADING = /<h[1-3]\b[^>]*>[\s\S]*?<\/h[1-3]>/i;
const PARAGRAPH = /<p\b[^>]*>[\s\S]*?<\/p>/i;

/** An activity from further away: what it asks for, over something to move. */
export function PageLook({ data }: LookProps<ItemData>) {
  const said = useMemo(() => {
    const page = readPage(data);
    return page && wordsOf(page);
  }, [data]);
  if (!said) return null;
  return (
    <span className="interactive-look">
      {said.heading ? <b dir="auto">{said.heading}</b> : null}
      <span dir="auto">{said.rest}</span>
      <i />
    </span>
  );
}

/** Its heading, and what it says first after that. Nothing of the page runs for it. */
function wordsOf({ page, text }: PageData) {
  const wordsIn = (part: RegExp) =>
    new DOMParser()
      .parseFromString(part.exec(page)?.[0] ?? '', 'text/html')
      .body.textContent.replace(/\s+/g, ' ')
      .trim();
  const heading = wordsIn(HEADING);
  // Many pages only write their words once they run, so there is what was on it then.
  const at = heading ? text.indexOf(heading) : -1;
  const rest = at === -1 ? text : text.slice(at + heading.length).trim();
  return { heading, rest: wordsIn(PARAGRAPH) || rest };
}
