import type { CSSProperties, ReactNode } from 'react';

/**
 * Hand-drawn marks on the worksheet: the tutor marks in turquoise ink, the learner in pencil. With
 * `draw`, strokes are drawn in once (after `delay` ms), right after the action that made them;
 * otherwise they are static. Reduced motion always gets them static (see `.fairuz-ink-draw`).
 */
export function Ink({
  viewBox,
  className,
  label,
  stretch = false,
  children,
}: {
  viewBox: string;
  className?: string;
  /** What the mark means, for screen readers. Decorative when omitted. */
  label?: string;
  /** Stretches the drawing to its box (strokes keep their width), e.g. a loop around a word. */
  stretch?: boolean;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox={viewBox}
      preserveAspectRatio={stretch ? 'none' : undefined}
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function InkStroke({
  d,
  width = 3,
  draw,
  delay = 0,
  tone = 'tutor',
  fixedWidth = false,
}: {
  d: string;
  width?: number;
  draw: boolean;
  delay?: number;
  /** The tutor's turquoise ink, the learner's pencil, or the surrounding text colour. */
  tone?: 'tutor' | 'pencil' | 'current';
  /** Keeps `width` in screen pixels when the drawing is stretched. */
  fixedWidth?: boolean;
}) {
  return (
    <path
      d={d}
      pathLength={1}
      strokeWidth={width}
      vectorEffect={fixedWidth ? 'non-scaling-stroke' : undefined}
      className={`fairuz-ink-stroke ${tone === 'tutor' ? '' : `fairuz-ink-${tone}`} ${draw ? 'fairuz-ink-draw' : ''}`}
      style={draw ? ({ '--ink-delay': `${delay}ms` } as CSSProperties) : undefined}
    />
  );
}

const TICK = 'M4 21 C 8 25, 11 29, 14 33 C 19 21, 27 10, 40 3';
const CROSS_A = 'M7 7 C 15 15, 24 24, 33 34';
const CROSS_B = 'M33 6 C 24 15, 15 25, 6 33';

/** A hand-drawn tick as a small glyph in the text colour, e.g. beside "Check answer". */
export function TickGlyph({ className }: { className?: string }) {
  return (
    <Ink viewBox="0 0 44 38" className={`overflow-visible ${className ?? ''}`}>
      <InkStroke d={TICK} width={5} draw={false} tone="current" />
    </Ink>
  );
}

/** A hand-drawn cross as a small glyph in the text colour. Decorative. */
export function CrossGlyph({ className }: { className?: string }) {
  return (
    <Ink viewBox="0 0 40 40" className={`overflow-visible ${className ?? ''}`}>
      <InkStroke d={CROSS_A} width={5} draw={false} tone="current" />
      <InkStroke d={CROSS_B} width={5} draw={false} tone="current" />
    </Ink>
  );
}

/** The learner's pencil loop around a word they picked. Fills a `relative` parent, with overhang. */
export function PencilLoop({ draw }: { draw: boolean }) {
  return (
    <Ink
      viewBox="0 0 100 40"
      stretch
      className="pointer-events-none absolute -inset-x-1.5 -inset-y-1 h-[calc(100%+0.5rem)] w-[calc(100%+0.75rem)] overflow-visible"
    >
      <InkStroke
        d="M60 4 C 28 1, 3 9, 3 21 C 3 33, 36 39, 68 36 C 92 34, 99 24, 96 14 C 92 4, 70 1, 42 6"
        width={1.4}
        fixedWidth
        tone="pencil"
        draw={draw}
      />
    </Ink>
  );
}

/** A score with a hand-drawn ring around it. */
export function InkScore({
  children,
  label,
  draw,
}: {
  children: ReactNode;
  label: string;
  draw: boolean;
}) {
  return (
    <div className="relative shrink-0 px-6 py-3.5">
      <Ink viewBox="0 0 120 60" className="absolute inset-0 h-full w-full overflow-visible">
        <InkStroke
          d="M70 6 C 30 2, 4 16, 7 33 C 10 52, 78 60, 106 42 C 124 29, 108 6, 64 5"
          width={2.4}
          draw={draw}
          delay={150}
        />
      </Ink>
      <p
        className="relative text-[2rem] leading-none font-semibold text-indigo-600 tabular-nums"
        aria-label={label}
      >
        {children}
      </p>
    </div>
  );
}
