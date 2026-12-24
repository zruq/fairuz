import {
  type LaidItem,
  NUMBER_RADIUS,
  pathOfLine,
  SMALL_NUMBER_RADIUS,
  STONE_ROOM,
} from '@fairuz/contracts';
import { type CSSProperties, useRef } from 'react';
import type { SeenDrawing } from '../../lib/drawn/sheets.ts';
import { useLitNumber } from '../../state/tutor-drawings.ts';
import { NuqtaIcon } from '../ui/icons.tsx';
import './drawn.css';

const NOBODY: ReadonlySet<string> = new Set();
const NOTHING: ReadonlyMap<string, number> = new Map();
const STONE = 12;
/** How long a line takes to be drawn, by its length, and all of a drawing at most. In seconds. */
const PER_PIXEL = 0.0011;
const LINE_TIME = { least: 0.12, most: 0.5 };
const ALL_TIME = 1;

/**
 * What the tutor drew on a page, a picture or the words of a text, over it. Nothing of it
 * takes a press.
 */
export function DrawingLayer({
  seen,
  playing = NOTHING,
  fading = NOBODY,
  isDark = false,
}: {
  seen: readonly SeenDrawing[];
  /** Those that are being shown: they are drawn line by line, anew for each request. */
  playing?: ReadonlyMap<string, number>;
  /** Those under the eraser. */
  fading?: ReadonlySet<string>;
  /** Whether text is light on dark. Pages and pictures are not. */
  isDark?: boolean;
}) {
  const lit = useLitNumber();
  // Only while it is here: else nothing would be lit, and all of it dim.
  const isLitHere = seen.some(({ drawing }) => drawing.id === lit.drawingId);
  if (seen.length === 0) return null;
  return seen.map((one) => (
    <OneDrawing
      key={one.drawing.id}
      seen={one}
      request={playing.get(one.drawing.id) ?? null}
      lit={!isLitHere ? null : one.drawing.id === lit.drawingId ? lit.number : 0}
      isFading={fading.has(one.drawing.id)}
      isDark={isDark}
    />
  ));
}

function OneDrawing({
  seen: { drawing, sheets },
  request,
  lit,
  isFading,
  isDark,
}: {
  seen: SeenDrawing;
  request: number | null;
  /** The number that is pointed at in a reply, 0 for one of another drawing. Null for none. */
  lit: number | null;
  isFading: boolean;
  isDark: boolean;
}) {
  /** It goes on standing there as it was drawn, also when it is no longer the one being shown. */
  const played = useRef(request);
  if (request !== null) played.current = request;
  const items = sheets
    .flatMap((sheet, i) => sheet.laid.map((item) => ({ item, sheet, i })))
    .sort((a, b) => a.item.index - b.item.index);
  const times = timesOf(items.map(({ item }) => item));
  /** One stone says whose it is. A number is in the tutor's color by itself. */
  const hasStone = items.some(({ item }) => item.label?.hasStone);
  const hasNumber = items.some(({ item }) => item.number !== null);
  return (
    <svg
      key={played.current ?? 'still'}
      aria-hidden
      data-drawing-of-tutor={drawing.id}
      data-plays={played.current !== null || undefined}
      data-fading={isFading || undefined}
      className="drawn pointer-events-none absolute inset-0 size-full"
    >
      {items.map(({ item, sheet: { x, y, scale, isText } }, i) => (
        <g
          key={item.index}
          transform={`translate(${x} ${y}) scale(${scale})`}
          data-dark={(isDark && isText) || undefined}
          data-faint={(lit !== null && item.number !== lit) || undefined}
        >
          <Item item={item} times={times[i]!} stands={i === 0 && !hasStone && !hasNumber} />
        </g>
      ))}
    </svg>
  );
}

interface Times {
  lines: Array<{ after: number; takes: number }>;
  words: number;
}

/** When each line is drawn: one after the other, and all of them soon. */
function timesOf(items: readonly LaidItem[]): Times[] {
  const taking = items.map(({ lines }) =>
    lines.map(({ points }) => {
      const length = points.reduce((sum, [x, y], i) => {
        const [fromX, fromY] = points[i - 1] ?? [x, y];
        return sum + Math.hypot(x - fromX, y - fromY);
      }, 0);
      return Math.max(LINE_TIME.least, Math.min(LINE_TIME.most, length * PER_PIXEL));
    }),
  );
  const all = taking.flat().reduce((sum, one) => sum + one, 0);
  const speed = Math.max(1, all / ALL_TIME);
  let clock = 0.1;
  return taking.map((lines) => {
    const drawn = lines.map((usual) => {
      const takes = usual / speed;
      const after = clock;
      clock += takes * 0.85;
      return { after, takes };
    });
    return { lines: drawn, words: clock };
  });
}

function Item({
  item: { lines, number, mark, label, bounds },
  times,
  stands,
}: {
  item: LaidItem;
  times: Times;
  /** The stone stands beside its first line, for a drawing without words or numbers. */
  stands: boolean;
}) {
  const words = { '--after': `${times.words}s` } as CSSProperties;
  const { small } = mark;
  const x = label && (label.rtl ? label.box.x + label.box.width - 2 : label.box.x + 2);
  const beside = label?.hasStone ? STONE_ROOM : 0;
  return (
    <>
      {lines.map((line, i) => {
        const { after, takes } = times.lines[i]!;
        const time = { '--after': `${after}s`, '--takes': `${takes}s` } as CSSProperties;
        const d = pathOfLine(line);
        return (
          <g key={i} style={time}>
            <path className="drawn-edge" d={d} pathLength={1} />
            <path d={d} pathLength={1} />
          </g>
        );
      })}
      {label && x !== null ? (
        <g className="drawn-words" style={words}>
          <text
            x={label.rtl ? x - beside : x + beside}
            y={label.box.y + 15}
            direction={label.rtl ? 'rtl' : 'ltr'}
          >
            {label.text}
          </text>
          {label.hasStone ? <Stone x={label.rtl ? x - STONE : x} y={label.box.y + 4} /> : null}
        </g>
      ) : null}
      {stands ? (
        <g className="drawn-words" style={words}>
          <Stone
            x={(small ? mark.x : bounds.x) - STONE - 1}
            y={(small ? mark.y : bounds.y) - STONE / 2}
          />
        </g>
      ) : null}
      {number !== null ? (
        <g
          className="drawn-words drawn-number"
          data-small={small || undefined}
          style={words}
          transform={`translate(${mark.x} ${mark.y})`}
        >
          <circle r={small ? SMALL_NUMBER_RADIUS : NUMBER_RADIUS} />
          <text textAnchor="middle" y={small ? 3.6 : 4.6}>
            {number}
          </text>
        </g>
      ) : null}
    </>
  );
}

function Stone({ x, y }: { x: number; y: number }) {
  return (
    <svg x={x} y={y} width={STONE} height={STONE} className="drawn-stone">
      <NuqtaIcon size={STONE} />
    </svg>
  );
}
