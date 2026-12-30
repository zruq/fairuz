import type { ReactNode } from 'react';

/** `full` is white, `wanted` asks for something, `open` is still to come. */
export type MapTone = 'full' | 'good' | 'half' | 'bad' | 'wanted' | 'open';

export interface MapEntry {
  id: string;
  /** Read aloud, and shown under the pointer. */
  label: string;
  /** What stands on it, such as its number. */
  face: ReactNode;
  tone: MapTone;
}

/** More than this are dashes: numbers would take several rows of what stays at the top. */
const MOST_NUMBERED = 20;

/** The parts of an item in order, such as questions: how each stands, and the way to it. */
export function ItemMap({
  label,
  entries,
  onGo,
}: {
  label: string;
  entries: readonly MapEntry[];
  /** Not given while the parts are out of sight: then it only says how they stand. */
  onGo?: (id: string) => void;
}) {
  return (
    <nav
      aria-label={label}
      data-dashes={entries.length > MOST_NUMBERED || undefined}
      className="item-map"
    >
      {entries.map(({ id, label: name, face, tone }) => (
        <span key={id}>
          <button
            type="button"
            data-tone={tone}
            aria-label={name}
            title={name}
            disabled={!onGo}
            onClick={() => onGo?.(id)}
          >
            <span>{face}</span>
          </button>
        </span>
      ))}
    </nav>
  );
}
