import type { ScaleProps } from 'fairuz/next';
import * as ui from '../../components/ui/scale.tsx';

/** The app's own, which a plugin uses without a place for what is left open. */
export function Scale({ label, stops, value, disabled, onChange }: ScaleProps) {
  const move = (place: number | null) => {
    if (place !== null && place !== value) onChange(place);
  };
  return (
    <ui.Scale
      label={label}
      stops={stops}
      value={value}
      disabled={disabled}
      onMove={move}
      onChange={move}
    />
  );
}
