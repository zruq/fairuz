import { useState } from 'react';
import { stripMarkdownForPreview } from '../../lib/note-text.ts';
import { useDrawingImageUrlBuilder } from '../../state/use-workbench-data.ts';
import { Marks, StandingMarks, ThingIcon, useStanding, useWhen } from './thing-parts.tsx';
import type { Thing } from './things.ts';

/** A note, or something that was made, as it looks from a little further away. */
export function Tile({ thing, onOpen }: { thing: Thing; onOpen: (thing: Thing) => void }) {
  const standing = useStanding();
  const when = useWhen();
  return (
    <button type="button" className="ov-tile" onClick={() => onOpen(thing)}>
      <TileLook thing={thing} />
      <bdi className="ov-tile-title">{thing.title}</bdi>
      <span className="ov-meta">
        <span>{thing.kind === 'note' ? when(thing.at) : standing(thing)}</span>
        {thing.kind === 'item' ? <span>{when(thing.at)}</span> : null}
      </span>
    </button>
  );
}

/** What it looks like, on a ground of its own. */
export const TileLook = ({ thing }: { thing: Thing }) => (
  <span aria-hidden className="ov-tile-ground">
    <Sheet thing={thing} />
  </span>
);

function Sheet({ thing }: { thing: Thing }) {
  const urlOf = useDrawingImageUrlBuilder();
  const [isMissing, setMissing] = useState(false);
  const drawing = thing.kind === 'item' ? thing.item.imageDrawingId : null;
  const picture = drawing && !isMissing ? urlOf(drawing) : null;
  if (picture) {
    return (
      <span className="ov-sheet is-picture">
        <img
          src={picture}
          alt=""
          loading="lazy"
          draggable={false}
          onError={() => setMissing(true)}
        />
      </span>
    );
  }
  if (thing.kind === 'note' || thing.kind === 'chat') {
    return (
      <span className="ov-sheet is-note">
        <b dir="auto">{thing.title}</b>
        {linesOf(thing.kind === 'note' ? thing.note.excerpt : thing.lastWords).map((line, i) => (
          <span key={i} dir="auto">
            {line}
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className="ov-sheet is-made">
      <span className="ov-sheet-cover">
        <b dir="auto">{thing.title}</b>
        {thing.kind === 'quiz' && thing.marks ? <Marks marks={thing.marks} /> : null}
        {thing.kind === 'item' ? <StandingMarks dots={thing.standing?.dots} /> : null}
      </span>
      <span className="ov-sheet-icon">
        <ThingIcon thing={thing} size={26} />
      </span>
    </span>
  );
}

/** Its excerpt is Markdown, and can end inside a line. */
const linesOf = (excerpt: string): string[] =>
  excerpt
    .split(/\n+/)
    .map((line) => stripMarkdownForPreview(line))
    .filter(Boolean)
    .slice(0, 8);
