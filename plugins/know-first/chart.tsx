import { useWords } from 'fairuz';
import { scaleLinear } from 'd3-scale';
import { line } from 'd3-shape';
import { type PointerEvent, useId, useState } from 'react';
import type { Bars as BarsOf, Chart as ChartOf, Lines as LinesOf } from './list';
import { useSize } from './use-size';

/** A small drawing of numbers. */
export default function Chart({ chart }: { chart: ChartOf }) {
  return chart.kind === 'bars' ? <Bars chart={chart} /> : <Lines chart={chart} />;
}

function Bars({ chart: { unit, parts, rows } }: { chart: BarsOf }) {
  const format = useWords();
  const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);
  const most = Math.max(...rows.map(({ values }) => total(values))) || 1;
  const said = (value: number) => [format.number(value), unit].filter(Boolean).join(' ');
  return (
    <div className="know-first-bars">
      {parts.length > 1 ? <Legend names={parts} /> : null}
      <table>
        <thead className="sr-only">
          <tr>
            <th />
            {parts.map((part) => (
              <th key={part}>{part}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, values }) => (
            <tr key={label}>
              <th scope="row">
                <bdi>{label}</bdi>
              </th>
              {/* One cell for all of it, whose parts are read one by one. */}
              <td colSpan={parts.length}>
                <div>
                  {values.map((value, i) => (
                    <span
                      key={parts[i]}
                      data-part={parts.length > 1 ? i : 'only'}
                      title={parts.length > 1 ? `${parts[i]}: ${said(value)}` : said(value)}
                      style={{ width: `${(value / most) * 100}%` }}
                    >
                      <span className="sr-only">{`${parts[i]}: ${said(value)}. `}</span>
                    </span>
                  ))}
                  <b aria-hidden>{said(total(values))}</b>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Legend({ names }: { names: readonly string[] }) {
  return (
    <ul className="know-first-legend">
      {names.map((name, i) => (
        <li key={name}>
          <i data-part={i} aria-hidden />
          <bdi>{name}</bdi>
        </li>
      ))}
    </ul>
  );
}

const HEIGHT = 220;
/** Before it is known how wide it is. */
const USUAL_WIDTH = 440;
const LEAST_WIDTH = 180;

function Lines({ chart: { x: xName, y: yName, lines } }: { chart: LinesOf }) {
  const format = useWords();
  const id = useId();
  const { ref, size } = useSize<HTMLElement>();
  const room = size?.width ?? null;
  const width = Math.max(LEAST_WIDTH, room ?? USUAL_WIDTH);
  const plot = { left: 44, right: width - 20, top: 12, bottom: HEIGHT - 42 };
  const [at, setAt] = useState<number | null>(null);
  const all = lines.flatMap(({ points }) => points);
  const range = (values: number[]): [number, number] => {
    const [least, most] = [Math.min(...values), Math.max(...values)];
    return least === most ? [least - 1, most + 1] : [least, most];
  };
  const xs = range(all.map(([value]) => value));
  const ys = range(all.map(([, value]) => value));
  const x = scaleLinear(xs, [plot.left, plot.right]);
  const y = scaleLinear(ys, [plot.bottom, plot.top]).nice();
  const path = line<[number, number]>(
    ([value]) => x(value),
    ([, value]) => y(value),
  ).digits(1);
  const places = [...new Set(all.map(([value]) => value))].toSorted((a, b) => a - b);
  const follow = (event: PointerEvent<SVGSVGElement>) => {
    const { left, width: drawn } = event.currentTarget.getBoundingClientRect();
    const value = x.invert(((event.clientX - left) / drawn) * width);
    setAt(
      places.reduce((best, one) => (Math.abs(one - value) < Math.abs(best - value) ? one : best)),
    );
  };
  const there =
    at === null ? [] : lines.map(({ points }) => points.find(([value]) => value === at));
  return (
    // As in the books: axes are not turned round in Arabic.
    <figure ref={ref} dir="ltr" className="know-first-lines">
      {lines.length > 1 ? <Legend names={lines.map(({ name }) => name)} /> : null}
      <svg
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="img"
        aria-labelledby={id}
        onPointerMove={follow}
        onPointerLeave={() => setAt(null)}
      >
        <title id={id}>{`${yName} / ${xName}: ${lines.map(({ name }) => name).join(', ')}`}</title>
        {y.ticks(4).map((tick) => (
          <g key={tick}>
            <path className="know-first-grid" d={`M${plot.left} ${y(tick)}H${plot.right}`} />
            <text x={plot.left - 7} y={y(tick)} dy="0.32em" textAnchor="end">
              {format.number(tick)}
            </text>
          </g>
        ))}
        {x.ticks(Math.max(2, Math.floor(width / 75))).map((tick) => (
          <text key={tick} x={x(tick)} y={plot.bottom + 19} textAnchor="middle">
            {/* A year is no amount: “1,500” would be wrong. */}
            {Number.isInteger(tick) ? String(tick) : format.number(tick)}
          </text>
        ))}
        <text x={plot.right} y={HEIGHT - 5} textAnchor="end" className="know-first-axis">
          {xName}
        </text>
        {at === null ? null : (
          <path className="know-first-hair" d={`M${x(at)} ${plot.top}V${plot.bottom}`} />
        )}
        {lines.map(({ name, points }, i) => (
          <path
            key={name}
            className="know-first-line"
            data-part={lines.length > 1 ? i : 'only'}
            d={path(points) ?? ''}
          />
        ))}
        {there.map((point, i) =>
          point ? (
            <circle
              key={lines[i]!.name}
              className="know-first-dot"
              data-part={lines.length > 1 ? i : 'only'}
              cx={x(point[0])}
              cy={y(point[1])}
              r={4}
            />
          ) : null,
        )}
      </svg>
      <table className="sr-only">
        <thead>
          <tr>
            <th scope="col">{xName}</th>
            {lines.map(({ name }) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {places.map((value) => (
            <tr key={value}>
              <th scope="row">{value}</th>
              {lines.map(({ name, points }) => (
                <td key={name}>{points.find(([one]) => one === value)?.[1]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption>
        {at === null
          ? yName
          : [
              `${xName} ${at}`,
              ...there.flatMap((point, i) =>
                point
                  ? `${lines.length > 1 ? `${lines[i]!.name} ` : ''}${format.number(point[1])}`
                  : [],
              ),
            ].join(' · ')}
      </figcaption>
    </figure>
  );
}
