import { Stone } from './stone.tsx';

/** How far something is, 0 to 1. The stone swings instead when that cannot be told. */
export function ProgressBar({
  fraction,
  unknown = false,
}: {
  fraction: number;
  unknown?: boolean;
}) {
  if (unknown) return <Stone />;
  return (
    <span className="h-1 max-w-40 min-w-16 flex-1 overflow-hidden rounded-full bg-tint">
      <span
        className="block h-full rounded-full bg-indigo-600 transition-[width]"
        style={{ width: `${Math.round(fraction * 100)}%` }}
      />
    </span>
  );
}
