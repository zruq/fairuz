import type { CSSProperties, ReactNode } from 'react';

/**
 * What can be added, as a hand of small pages: an old star map, a novel, a slide, an Arabic book, a
 * table and somebody's notes. They are pictures, so their words stay in their own languages.
 */
export function Specimens() {
  return (
    <div aria-hidden className="add-hand">
      <Page kind="chart" place={-2.5}>
        <StarChart />
      </Page>
      <Page kind="novel" place={-1.5}>
        <div lang="en" dir="ltr">
          <h4>Chapter I</h4>
          <h5>Which treats of the character and pursuits of the famous gentleman</h5>
          <p>
            In a village of La Mancha, the name of which I have no desire to call to mind, there
            lived not long since one of those gentlemen that keep a lance in the lance-rack, an old
            buckler, a lean hack, and a greyhound for coursing. An olla of rather more beef than
            mutton, a salad on most nights, scraps on Saturdays, lentils on Fridays, and a pigeon or
            so extra on Sundays, made away with three-quarters of his income.
          </p>
        </div>
      </Page>
      <Page kind="slide" place={-0.5}>
        <MoonSlide />
      </Page>
      <Page kind="arabic" place={0.5}>
        <div lang="ar" dir="rtl">
          <h4>كليلة ودمنة</h4>
          <h5>باب الأسد والثور</h5>
          <p>
            قال دبشليم الملك لبيدبا الفيلسوف، وهو رأس البراهمة: اضرب لنا مثلاً لمتحابين يقطع بينهما
            الكذوب المحتال، حتى يحملهما على العداوة والبغضاء. قال بيدبا: إذا ابتلي المتحابان بأن
            يدخل بينهما الكذوب المحتال، لم يلبثا أن يتقاطعا ويتدابرا. ومن أمثال ذلك أنه كان بأرض
            دستاوند رجلٌ شيخٌ وكان له ثلاثة بنين.
          </p>
        </div>
      </Page>
      <Page kind="table" place={1.5}>
        <PlanetTable />
      </Page>
      <Page kind="notes" place={2.5}>
        <Notes />
      </Page>
    </div>
  );
}

function Page({ kind, place, children }: { kind: string; place: number; children: ReactNode }) {
  return (
    <span className={`add-page is-${kind}`} style={{ '--i': place } as CSSProperties}>
      {children}
    </span>
  );
}

/** After the Pleiades in Galileo's “Sidereus Nuncius”, 1610. */
const STARS: ReadonlyArray<[x: number, y: number, size: number]> = [
  [31, 38, 5],
  [47, 52, 6.5],
  [60, 41, 5],
  [66, 63, 5.5],
  [40, 72, 5],
  [52, 85, 4.5],
  [24, 55, 2.4],
  [38, 28, 2.2],
  [54, 30, 2.6],
  [72, 50, 2.4],
  [57, 70, 2.2],
  [30, 84, 2.6],
  [70, 80, 2.2],
  [45, 62, 2],
  [76, 34, 2.4],
  [22, 70, 2],
  [62, 98, 2.4],
  [40, 99, 2.2],
];

function StarChart() {
  return (
    <svg viewBox="0 0 100 141">
      <text x="50" y="16" textAnchor="middle" className="add-chart-title">
        PLEIADVM CONSTELLATIO.
      </text>
      {STARS.map(([x, y, size]) => (
        <path key={`${x} ${y}`} d={star(x, y, size)} />
      ))}
      <text x="50" y="122" textAnchor="middle" className="add-chart-words">
        Quod tertio loco à nobis fuit
      </text>
      <text x="50" y="129" textAnchor="middle" className="add-chart-words">
        obſeruatum, eſt ipſiuſmet Lactei
      </text>
    </svg>
  );
}

/** With six points, as a wood engraver cuts it. */
function star(x: number, y: number, size: number): string {
  const points = Array.from({ length: 12 }, (_, i) => {
    const far = i % 2 === 0 ? size : size * 0.42;
    const angle = (Math.PI / 6) * i;
    return `${(x + far * Math.sin(angle)).toFixed(2)},${(y - far * Math.cos(angle)).toFixed(2)}`;
  });
  return `M${points.join('L')}Z`;
}

/** Of the disk that is lit, from new to full: how far the edge of the light is from the middle. */
const PHASES = [1, 0.55, 0, -0.55, -1];

function MoonSlide() {
  const r = 11;
  return (
    <svg viewBox="0 0 160 90">
      <text x="14" y="24" className="add-slide-title">
        Phases of the Moon
      </text>
      <path className="add-slide-line" d="M14 55H146" />
      {PHASES.map((edge, i) => {
        const x = 25 + i * 27.5;
        const bulge = Math.abs(edge) * r;
        return (
          <g key={edge}>
            <circle className="add-moon-dark" cx={x} cy={55} r={r} />
            <path
              className="add-moon-lit"
              d={`M${x} ${55 - r}A${r} ${r} 0 0 1 ${x} ${55 + r}A${bulge} ${r} 0 0 ${edge > 0 ? 0 : 1} ${x} ${55 - r}Z`}
            />
          </g>
        );
      })}
    </svg>
  );
}

const PLANETS = [
  ['', 'Mass', 'Radius', 'Days'],
  ['Mercury', '0.055', '0.383', '88'],
  ['Venus', '0.815', '0.949', '225'],
  ['Earth', '1', '1', '365'],
  ['Mars', '0.107', '0.532', '687'],
  ['Jupiter', '317.8', '11.21', '4,333'],
  ['Saturn', '95.16', '9.449', '10,759'],
  ['Uranus', '14.54', '4.007', '30,687'],
  ['Neptune', '17.15', '3.883', '60,190'],
];

function PlanetTable() {
  return (
    <table dir="ltr">
      <tbody>
        {PLANETS.map((row) => (
          <tr key={row[0]}>
            {row.map((cell, i) => (
              <td key={PLANETS[0]![i]}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A photo of a page in a squared notebook: a parabola and the line that touches it. */
function Notes() {
  return (
    <svg viewBox="0 0 100 133">
      <path
        className="add-notes-squares"
        d={[
          ...Array.from({ length: 14 }, (_, i) => `M${i * 7.7} 0V133`),
          ...Array.from({ length: 18 }, (_, i) => `M0 ${i * 7.7}H100`),
        ].join('')}
      />
      <g className="add-notes-ink">
        <path d="M21 12c-3-2-5 0-5.5 4l-1.5 8c-.5 3-2 4-4 3M11.5 18.500h7M25 13c-3 4-3 9 0 13M29 17l6 7M35 17l-6 7M39 13c3 4 3 9 0 13M46 18h7M46 22h7M59 17l6 7M65 17l-6 7M67 13c1-2 4-1 3 1l-3 3h4" />
        <path d="M18 104c22-1 45 0 68-1M83 100l4 3-4 3M31 113c-1-24 0-50-1-73M27 44l3-5 3 5" />
        <path d="M37 47c5 34 11 49 18 50s15-16 24-46" />
      </g>
      <path className="add-notes-line" d="M50 108C62 90 74 72 87 53" />
      <circle className="add-notes-dot" cx="67.4" cy="82" r="1.9" />
      <g className="add-notes-ink">
        <path d="M44 119c6-2 10 1 15-1s9 1 14 0M44 125c5-1 8 1 12 0s6 1 9 0" />
      </g>
    </svg>
  );
}
