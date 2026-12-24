import { OPTICAL_SCALE, WORDMARKS } from '@fairuz/brand';
import { useLingui } from '@lingui/react';
import type { SVGProps } from 'react';

/**
 * The Fairuz wordmark (`WORDMARKS`). `height` is the cap height in pixels, which both scripts are
 * drawn to match; the letters take the text colour.
 */
export interface FairuzWordmarkProps extends Omit<SVGProps<SVGSVGElement>, 'children' | 'height'> {
  /** Follows the UI language unless given: Arabic letters in Arabic, Latin ones otherwise. */
  script?: keyof typeof WORDMARKS;
  /** Cap height in pixels. */
  height?: number;
}

export function FairuzWordmark({ script, height = 10, ...props }: FairuzWordmarkProps) {
  const { i18n } = useLingui();
  const shown = script ?? (i18n.locale === 'ar' ? 'arabic' : 'latin');
  const mark = WORDMARKS[shown];
  const scale = (height / 100) * OPTICAL_SCALE[shown];
  return (
    <svg
      role="img"
      aria-label={mark.name}
      width={mark.width * scale}
      height={mark.height * scale}
      viewBox={mark.viewBox}
      focusable="false"
      {...props}
      // The box is snapped to whole pixels, which would shave the outer edge of the letters.
      style={{ overflow: 'visible', ...props.style }}
    >
      <path fill="currentColor" d={mark.ink} />
      <path fill="var(--color-nuqta)" d={mark.stone} />
    </svg>
  );
}
