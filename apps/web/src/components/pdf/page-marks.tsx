import type { Crop, NormalizedBBox } from '@fairuz/contracts';
import { type MouseEvent, useState } from 'react';
import type { LineStart } from '../../lib/page-text.ts';
import { NuqtaIcon } from '../ui/icons.tsx';
import { useNoteLabel } from './passage-labels.ts';
import { nearestStone, STONE_EDGE, STONE_SIZE, type StonePlace, stoneOut } from './stones.ts';

/* What lies on the page. Colours are fixed: the paper stays paper-coloured in both themes. */

export const placed = (b: NormalizedBBox) => ({
  left: `${b.x * 100}%`,
  top: `${b.y * 100}%`,
  width: `${b.width * 100}%`,
  height: `${b.height * 100}%`,
});

export type MarkTone = 'saved' | 'open' | 'pending';

const STRIP: Record<MarkTone, string> = {
  saved: 'bg-[#ffd84d]/55',
  open: 'bg-[#ffc91f]/80',
  pending: 'bg-[#017e99]/25',
};

/** Highlighted or selected text: one strip per line, like a pen drawn along it. */
export function TextStrips({ boxes, tone }: { boxes: readonly NormalizedBBox[]; tone: MarkTone }) {
  return boxes.map((box, i) => (
    <div
      key={i}
      data-mark={tone}
      style={placed(box)}
      className={`absolute -mx-0.5 -my-[3px] box-content rounded-[2px] px-0.5 py-[3px] mix-blend-multiply ${STRIP[tone]}`}
    />
  ));
}

/** An area is framed by its corners only, so that the figure or formula in it stays as it is. */
export function AreaCorners({ box, tone }: { box: NormalizedBBox; tone: MarkTone }) {
  const strong = tone === 'open' || tone === 'pending';
  const corner = `absolute ${strong ? 'size-4' : 'size-3'} ${
    strong ? 'border-[#03667c]' : 'border-[#017e99]/75'
  }`;
  return (
    <div
      data-mark={tone}
      style={placed(box)}
      className={`absolute ${strong ? 'bg-[#017e99]/6' : ''}`}
    >
      <i className={`${corner} top-0 left-0 rounded-tl-xs border-t-2 border-l-2`} />
      <i className={`${corner} top-0 right-0 rounded-tr-xs border-t-2 border-r-2`} />
      <i className={`${corner} bottom-0 left-0 rounded-bl-xs border-b-2 border-l-2`} />
      <i className={`${corner} right-0 bottom-0 rounded-br-xs border-r-2 border-b-2`} />
    </div>
  );
}

/** The tutor marked it a moment ago, so the learner sees it being drawn. */
const NEW_FOR_MS = 8000;
/** Around the stone, so that it can be hit. */
const STONE_ROOM = 26;

/** Out in the margin beside where a line starts, but always on the page. */
export function besideStart({ x, rtl }: LineStart, out: number, size: number) {
  return rtl
    ? { left: `min(calc(${x * 100}% + ${out - size}px), calc(100% - ${size + STONE_EDGE}px))` }
    : { left: `max(calc(${x * 100}% - ${out}px), ${STONE_EDGE}px)` };
}

/**
 * What the tutor marked: a line under the words, or beside an area, so that it is not told from the
 * learner's own by color alone, and its stone in the margin, where a page has few. While it is open it
 * has the tint of a passage the tutor is showing.
 */
export function TutorMark({
  createdAt,
  area,
  boxes,
  start,
  before = null,
  open,
}: {
  createdAt: string;
  /** Null for words. */
  area: NormalizedBBox | null;
  boxes: readonly NormalizedBBox[];
  start: LineStart;
  /** How many stones stand in the place of its own already (`stonesBefore`). Null for no stone. */
  before?: number | null;
  open: boolean;
}) {
  const [isNew] = useState(() => Date.now() - Date.parse(createdAt) < NEW_FOR_MS);
  const isArea = area !== null;
  const first = area ?? boxes[0];
  if (!first) return null;
  const tone = open ? 'open' : 'saved';
  const upright = { top: `${first.y * 100}%`, height: `${first.height * 100}%` };
  return (
    <div data-tutor-mark={tone}>
      {isArea ? (
        <>
          {open ? (
            <div style={placed(first)} className="absolute bg-[#017e99]/12 mix-blend-multiply" />
          ) : null}
          <div
            style={{ ...upright, ...besideStart(start, stoneOut() - STONE_SIZE - 3, 2) }}
            className="absolute border-l-2 border-[#017e99]"
          />
        </>
      ) : (
        boxes.map((box, i) => (
          <div
            key={i}
            style={{ ...placed(box), animationDelay: `${i * 0.25}s` }}
            data-tone={tone}
            data-rtl={start.rtl || undefined}
            data-new={isNew || undefined}
            className="fairuz-tutor-line"
          />
        ))
      )}
      {before === null ? null : <Stone at={first} start={start} before={before} isArea={isArea} />}
    </div>
  );
}

/** The tutor's stone in the margin, beside the first line of what it marked. */
export function Stone({
  at,
  start,
  before = 0,
  isArea = false,
  className = 'text-[#017e99]',
}: {
  at: Pick<NormalizedBBox, 'y' | 'height'>;
  start: LineStart;
  before?: number;
  isArea?: boolean;
  className?: string;
}) {
  return (
    <span
      style={{
        top: `${at.y * 100}%`,
        height: `${at.height * 100}%`,
        ...besideStart(start, stoneOut(isArea, before), STONE_SIZE),
      }}
      className={`absolute flex ${isArea ? 'items-start' : 'items-center'} ${className}`}
    >
      <NuqtaIcon size={STONE_SIZE} />
    </span>
  );
}

/**
 * Opens what the tutor wrote beside a passage. They lie over the stones, which are so small.
 * Where two reach over each other, a press goes to the stone it is nearest to.
 */
export function StoneButtons<Stone extends StonePlace & { crop: Pick<Crop, 'marginNote'> }>({
  stones,
  openId,
  onOpen,
}: {
  stones: readonly Stone[];
  openId: string | null;
  onOpen: (stone: Stone) => void;
}) {
  const noteLabel = useNoteLabel();
  const [pointed, setPointed] = useState<string | null>(null);
  const nearestTo = ({ clientX, clientY, currentTarget }: MouseEvent) => {
    const page = currentTarget.parentElement!.getBoundingClientRect();
    return nearestStone(stones, { x: clientX - page.left, y: clientY - page.top }, page, openId);
  };
  return stones.map((stone) => {
    const { id, at, start, before, isArea = false, crop } = stone;
    const label = noteLabel(crop);
    const out = stoneOut(isArea, before) - STONE_SIZE / 2 + STONE_ROOM / 2;
    const middle = isArea
      ? `${at.y * 100}% + ${STONE_SIZE / 2}px`
      : `${(at.y + at.height / 2) * 100}%`;
    return (
      <button
        key={id}
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={id === openId}
        // The keyboard has no place on the page, and means the one it is on.
        onClick={(event) => onOpen((event.detail > 0 && nearestTo(event)) || stone)}
        onPointerMove={(event) => setPointed(nearestTo(event)?.id ?? null)}
        onPointerLeave={() => setPointed(null)}
        style={{
          ...besideStart(start, out, STONE_ROOM),
          top: `calc(${middle} - ${STONE_ROOM / 2}px)`,
          width: STONE_ROOM,
          height: STONE_ROOM,
        }}
        className={`absolute cursor-pointer rounded-control ${id === pointed ? 'bg-[#017e99]/14' : ''}`}
      />
    );
  });
}

/** An area while it is being drawn. */
export function AreaOutline({ box }: { box: NormalizedBBox }) {
  return <div style={placed(box)} className="absolute border border-[#017e99] bg-[#017e99]/8" />;
}

/** Text found by the search. The one being shown has an ink outline, so that colour is not all. */
export function FoundText({
  boxes,
  current,
}: {
  boxes: readonly NormalizedBBox[];
  current: boolean;
}) {
  return boxes.map((box, i) => (
    <div
      key={i}
      data-found={current ? 'current' : 'other'}
      style={placed(box)}
      className={`absolute -m-0.5 box-content rounded-[3px] p-0.5 mix-blend-multiply ${
        current ? 'bg-[#ff9e7d]/75 outline-2 outline-[#114858]' : 'bg-[#ffb9a1]/65'
      }`}
    />
  ));
}
