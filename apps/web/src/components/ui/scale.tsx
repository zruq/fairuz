import { Slider } from '@base-ui/react/slider';
import type { CSSProperties } from 'react';

interface ScaleProps {
  /** Said by screen readers, followed by the name of where it stands. */
  label: string;
  /** Names of the stops, from the least to the most. Two or more, or one beside `unset`. */
  stops: readonly string[];
  /** The stop that is meant unless somebody chooses: it is larger. Its name has to say so too. */
  usual?: number | undefined;
  /** The stop it stands at; null for none of them. */
  value: number | null;
  /** Names the place beside the scale, for a value that can be left open. */
  unset?: string | undefined;
  disabled?: boolean | undefined;
  /** On the way, while the knob is dragged. */
  onMove: (value: number | null) => void;
  /** Where it was let go, or put with a key or a click. */
  onChange: (value: number | null) => void;
}

/** How much of something: a line with a stop for each step, and the knob on one of them. */
export function Scale({
  label,
  stops,
  usual,
  value,
  unset,
  disabled,
  onMove,
  onChange,
}: ScaleProps) {
  // What is left open is not less than the least: its place is before the line, not on it.
  const min = unset === undefined ? 0 : -1;
  const max = stops.length - 1;
  const at = value ?? min;
  const percent = (stop: number) => `${(100 * (stop - min)) / (max - min)}%`;
  const valueOf = (place: number) => (place < 0 ? null : place);
  return (
    <Slider.Root
      min={min}
      max={max}
      largeStep={1}
      value={at}
      disabled={disabled}
      onValueChange={(place) => onMove(valueOf(place))}
      onValueCommitted={(place) => onChange(valueOf(place))}
    >
      <Slider.Control
        className="fairuz-scale"
        style={{ '--from': percent(0), '--at': percent(at) } as CSSProperties}
      >
        <Slider.Track className="fairuz-scale-line" data-unset={value === null || undefined}>
          {unset === undefined ? null : <span className="fairuz-scale-unset" title={unset} />}
          {stops.map((name, stop) => (
            <span
              key={name}
              title={name}
              className="fairuz-scale-stop"
              data-usual={stop === usual || undefined}
              data-passed={stop < at || undefined}
              style={{ insetInlineStart: percent(stop) }}
            />
          ))}
          <Slider.Thumb
            className="fairuz-scale-knob"
            getAriaLabel={() => label}
            getAriaValueText={(_, place) => (place < 0 ? unset : stops[place]) ?? ''}
          />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
}
