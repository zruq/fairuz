/** Those that `Icon` does not have. */

const Drawn = ({ size, d, isFilled }: { size: number; d: string; isFilled?: boolean }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill={isFilled ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth={isFilled ? 1 : 1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d={d} />
  </svg>
);

/** What lies under a line of a list. */
export const DownIcon = ({ size }: { size: number }) => <Drawn size={size} d="m4 6 4 4 4-4" />;

/** The stone that stands beside a passage with a note, in a square of 16. */
export const STONE = 'M9.11 12.82 12.82 6.89 6.89 3.18 3.18 9.11z';
export const StoneIcon = ({ size }: { size: number }) => <Drawn size={size} isFilled d={STONE} />;

/** Opens something larger. */
export const LargerIcon = ({ size }: { size: number }) => (
  <Drawn size={size} d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
);

export const MinusIcon = ({ size }: { size: number }) => <Drawn size={size} d="M3.5 8h9" />;
