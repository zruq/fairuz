import type { ReactNode } from 'react';

/** Drawn like those of Fairuz, for what it has none for. */
function Line({
  size,
  className,
  children,
}: {
  size: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {children}
    </svg>
  );
}
interface IconProps {
  size: number;
  className?: string;
}

export const ChevronIcon = (props: IconProps) => (
  <Line {...props}>
    <path d="m4 6 4 4 4-4" />
  </Line>
);
export const BookIcon = (props: IconProps) => (
  <Line {...props}>
    <path d="M8 4.5C6.8 3.5 5 3 2.5 3v9c2.5 0 4.3.5 5.5 1.5 1.2-1 3-1.5 5.5-1.5V3C11 3 9.2 3.5 8 4.5zM8 4.5v9" />
  </Line>
);
export const FlagIcon = (props: IconProps) => (
  <Line {...props}>
    <path d="M3.5 14V2.5M3.5 3h8l-1.75 3 1.75 3h-8" />
  </Line>
);
export const WatchIcon = (props: IconProps) => (
  <Line {...props}>
    <circle cx="8" cy="9" r="5" />
    <path d="M8 9V6.25M6.5 1.75h3M12.25 3.75l1 1" />
  </Line>
);
export const CalendarIcon = (props: IconProps) => (
  <Line {...props}>
    <rect x="2.5" y="3" width="11" height="10.5" rx="1.5" />
    <path d="M2.5 6.5h11M5.5 1.75v2.5M10.5 1.75v2.5M5 9h2M5 11h4" />
  </Line>
);

/** Drawn by hand, on what is done. */
export function Tick({ label, className }: { label: string; className: string }) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 44 38"
      className={`study-plan-tick ${className}`}
    >
      <path d="M4 21 C 8 25, 11 29, 14 33 C 19 21, 27 10, 40 3" />
    </svg>
  );
}
