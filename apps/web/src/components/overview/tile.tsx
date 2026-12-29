import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { MENTION_KIND_LABELS, workLabel } from '../../lib/labels.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { ItemLook } from '../../plugins/items/item-look.tsx';
import { useDrawingImageUrlBuilder } from '../../state/use-workbench-data.ts';
import { MathLabel } from '../chat/tokens/math-label.tsx';
import { NoteText } from './note-text.tsx';
import { Marks, StandingMarks, ThingIcon, useStanding, useWhen } from './thing-parts.tsx';
import type { ItemThing, QuizThing, Thing } from './things.ts';

/** A note, or something that was made, as it looks from a little further away. */
export function Tile({ thing, onOpen }: { thing: Thing; onOpen: (thing: Thing) => void }) {
  const { t } = useLingui();
  const standing = useStanding();
  const when = useWhen();
  const type =
    thing.kind === 'item'
      ? thing.is.name
      : thing.kind === 'quiz'
        ? workLabel(thing.artifact)
        : MENTION_KIND_LABELS.note;
  const hasStanding = thing.kind !== 'note' && !(thing.kind === 'item' && !thing.standing);
  return (
    <button
      type="button"
      dir={directionOfText(thing.title)}
      className="ov-tile"
      onClick={() => onOpen(thing)}
    >
      <TileLook thing={thing} />
      <bdi className="ov-tile-title">{thing.title}</bdi>
      <span className="ov-meta">
        <span className="ov-tile-type">
          <ThingIcon thing={thing} size={13} />
          {t(type)}
        </span>
        {hasStanding ? (
          <span>
            <bdi>{standing(thing)}</bdi>
          </span>
        ) : null}
        {thing.kind === 'quiz' ? null : (
          <span>
            <bdi>{when(thing.at)}</bdi>
          </span>
        )}
      </span>
    </button>
  );
}

/** What it looks like, on a ground of its own. Its title stands beside it, so it shows what is in it. */
export const TileLook = ({ thing }: { thing: Thing }) => (
  <span aria-hidden className="ov-tile-ground">
    <Look thing={thing} />
  </span>
);

function Look({ thing }: { thing: Thing }) {
  switch (thing.kind) {
    case 'item':
      return <PictureOfItem thing={thing} />;
    case 'quiz':
      return <QuizSheet thing={thing} />;
    case 'note':
      return <NoteSheet title={thing.title} text={thing.note.excerpt} />;
    case 'chat':
      return <NoteSheet title={thing.title} text={thing.lastWords} />;
    default:
      return <NamedSheet thing={thing} />;
  }
}

function PictureOfItem({ thing }: { thing: ItemThing }) {
  const urlOf = useDrawingImageUrlBuilder();
  const [isMissing, setMissing] = useState(false);
  const { item } = thing;
  const picture = item.imageDrawingId && !isMissing ? urlOf(item.imageDrawingId) : null;
  if (!picture) return <ItemLook item={item} instead={<NamedSheet thing={thing} />} />;
  return (
    <span className="ov-drawing">
      <img src={picture} alt="" loading="lazy" draggable={false} onError={() => setMissing(true)} />
    </span>
  );
}

function NoteSheet({ title, text }: { title: string; text: string }) {
  return (
    <span className="ov-sheet is-note">
      {text.trim() ? <NoteText text={text} /> : <b dir="auto">{title}</b>}
    </span>
  );
}

/** Of more there is no room. */
const MOST_CHOICES = 4;

/** Its first question, as it is asked: which answer is right, or was given, is not for here. */
function QuizSheet({ thing: { artifact, marks, questions } }: { thing: QuizThing }) {
  const quiz = artifact.primitive === 'assessment' ? artifact.payload : null;
  const first = quiz?.items[0];
  // What is asked in an exam is seen once it begins.
  const isSealed = marks === null && quiz?.mode !== 'practice';
  return (
    <span className="ov-sheet is-quiz">
      {marks ? <Marks marks={marks} /> : null}
      {isSealed || !first ? (
        Array.from({ length: Math.min(questions, MOST_CHOICES) }, (_, i) => (
          <span key={i} className="ov-quiz-line">
            <i>{i + 1}</i>
          </span>
        ))
      ) : (
        <>
          <b dir="auto">
            <MathLabel text={first.prompt} />
          </b>
          {first.choices.length > 0
            ? first.choices.slice(0, MOST_CHOICES).map(({ id, text }) => (
                <span key={id} dir="auto" className="ov-quiz-choice">
                  <i />
                  <span>
                    <MathLabel text={text} />
                  </span>
                </span>
              ))
            : [0, 1, 2].map((i) => <span key={i} className="ov-quiz-line" />)}
        </>
      )}
    </span>
  );
}

/** What nothing else is known of: its name, and what it is. */
const NamedSheet = ({ thing }: { thing: Thing }) => (
  <span className="ov-sheet is-made">
    <span className="ov-sheet-cover">
      <b dir="auto">{thing.title}</b>
      {thing.kind === 'item' ? <StandingMarks dots={thing.standing?.dots} /> : null}
    </span>
    <span className="ov-sheet-icon">
      <ThingIcon thing={thing} size={26} />
    </span>
  </span>
);
