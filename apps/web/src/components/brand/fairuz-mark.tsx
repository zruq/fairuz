import type { SVGProps } from 'react';
import { type Cut, MARK_CUTS } from '@fairuz/brand';

/**
 * The Fairuz mark: an arc drawn with a broad pen over the nuqta, the square dot the same pen
 * leaves. Together they are a fermata, the sign that lets a musician stay on a note as long as they
 * need. The arc takes the text colour; the nuqta is turquoise, like the stone, and is the tutor.
 *
 * Two cuts of one drawing, both on a 24-unit square:
 * - `text` (default below 40px): a heavier arc and a larger nuqta, for 16–18px.
 * - `display`: the full pen contrast, for large sizes.
 *
 * `working` swings the nuqta under the arc (see `nuqta-swing` in app.css); it is the tutor's "busy"
 * state and stays still under reduced motion.
 */
export interface FairuzMarkProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  size?: number;
  cut?: Cut;
  /** The tutor is working: the nuqta swings. */
  working?: boolean;
  /** Colour of the nuqta; defaults to the brand turquoise. Pass `currentColor` for a one-colour mark. */
  nuqtaColor?: string;
}

export function FairuzMark({
  size = 18,
  cut = size >= 40 ? 'display' : 'text',
  working = false,
  nuqtaColor = 'var(--color-nuqta)',
  className,
  ...props
}: FairuzMarkProps) {
  const shape = MARK_CUTS[cut];
  const classes = [working ? 'fairuz-mark-working' : '', className ?? ''].join(' ').trim();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      focusable="false"
      className={classes || undefined}
      {...props}
    >
      <path fill="currentColor" d={shape.arc} />
      <polygon className="fairuz-nuqta" fill={nuqtaColor} points={shape.nuqta} />
    </svg>
  );
}
