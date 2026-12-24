/** Two that `Icon` does not have. */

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

/** The stone that stands beside a passage with a note. */
export const StoneIcon = ({ size }: { size: number }) => (
  <Drawn size={size} isFilled d="M9.11 12.82 12.82 6.89 6.89 3.18 3.18 9.11z" />
);
