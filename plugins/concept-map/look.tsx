import { useWords } from 'fairuz';
import type { LookProps } from 'fairuz/next';
import { useMemo } from 'react';
import { layoutMap, type Rect } from './layout';
import './look.css';
import { type ConceptMap, mapIn, plainText } from './map';
import { partsOf } from './parts';

/** From the first ones on: what comes after them is below the edge. */
const MOST = 14;
const WIDTH = 400;
const PAD = 20;
const HEIGHT = 32;
const ROW_GAP = 28;
const MOST_GAP = 52;
const MOST_CHARS = 24;
/** Lower than this, all of it is seen, in the middle. */
const FILLS = 0.6;

/** A map from further away: its first ideas, each with its name, and what they are linked to. */
export function MapLook({ data }: LookProps<ConceptMap>) {
  const isRtl = useWords().direction === 'rtl';
  const { ideas, lines, height } = useMemo(() => small(mapIn(data)), [data]);
  return (
    <span className="concept-map-look">
      <svg
        viewBox={`0 0 ${WIDTH} ${height}`}
        preserveAspectRatio={height / WIDTH > FILLS ? 'xMidYMin slice' : 'xMidYMid meet'}
      >
        <g transform={isRtl ? `translate(${WIDTH}) scale(-1 1)` : undefined}>
          {lines.map((line) => (
            <path key={line} d={line} />
          ))}
        </g>
        {ideas.map(({ id, name, x, y, w, h }) => (
          <g key={id} transform={`translate(${isRtl ? WIDTH - x - w : x} ${y})`}>
            <rect width={w} height={h} rx={11} />
            {/* Each name in its own direction, whatever that of the app is. */}
            <text x={w / 2} y={h / 2} direction="ltr">
              {`\u2068${name}\u2069`}
            </text>
          </g>
        ))}
      </svg>
    </span>
  );
}

/**
 * In the rows of the map itself, where linked ideas stand close to each other. The lines go straight
 * to where they lead, behind the names: their ways around them would be a tangle at this size.
 */
function small(map: ConceptMap) {
  // By its pages alone: which chapter they are in makes no difference from here.
  const shown = partsOf(map, [], [])
    .flatMap((part, band) => part.ideas.map((id) => ({ id, band })))
    .slice(0, MOST)
    .map(({ id, band }) => {
      const name = shorten(plainText(map.ideas.find((idea) => idea.id === id)!.name));
      return { id, band, name, w: widthOf(name) + 24, h: HEIGHT };
    });
  const isShown = (id: string) => shown.some((idea) => idea.id === id);
  const links = map.links.filter(({ from, to }) => isShown(from) && isShown(to));
  const { rows } = layoutMap(
    shown,
    links.map(({ from, to }) => ({ from, to, w: 0, h: 0 })),
    {
      width: WIDTH - PAD * 2,
      gap: 18,
      rowGap: ROW_GAP,
      bandGap: ROW_GAP,
      bandHead: 0,
      mostInRow: 3,
      mostShared: 3,
      fillHeight: 0,
      mostBreath: 0,
    },
  );
  const places = new Map<string, Rect>();
  rows.forEach((row, i) => {
    const widths = row.map((id) => shown.find((idea) => idea.id === id)!.w);
    const all = widths.reduce((sum, w) => sum + w, 0);
    const gap = Math.min(MOST_GAP, (WIDTH - PAD * 2 - all) / Math.max(1, row.length - 1));
    let x = (WIDTH - all - gap * (row.length - 1)) / 2;
    row.forEach((id, j) => {
      places.set(id, { x, y: PAD + i * (HEIGHT + ROW_GAP), w: widths[j]!, h: HEIGHT });
      x += widths[j]! + gap;
    });
  });
  return {
    ideas: shown.map(({ id, name }) => ({ id, name, ...places.get(id)! })),
    lines: links.map(({ from, to }) => lineBetween(places.get(from)!, places.get(to)!)),
    height: PAD * 2 + rows.length * (HEIGHT + ROW_GAP) - ROW_GAP,
  };
}

function lineBetween(a: Rect, b: Rect): string {
  const [upper, lower] = a.y <= b.y ? [a, b] : [b, a];
  const [from, to] = [upper.x + upper.w / 2, lower.x + lower.w / 2];
  if (upper.y === lower.y) return `M${from} ${upper.y + HEIGHT / 2}H${to}`;
  const [top, end] = [upper.y + HEIGHT, lower.y];
  const middle = (top + end) / 2;
  return `M${from} ${top}C${from} ${middle} ${to} ${middle} ${to} ${end}`;
}

const shorten = (name: string) => {
  const letters = Array.from(name);
  return letters.length > MOST_CHARS ? `${letters.slice(0, MOST_CHARS - 1).join('')}…` : name;
};

/** Near enough, without a page to measure it on. Chinese, Japanese and Korean are twice as wide. */
const widthOf = (name: string) =>
  Array.from(name).reduce((width, letter) => width + (letter >= '\u2e80' ? 14 : 7.4), 0);
