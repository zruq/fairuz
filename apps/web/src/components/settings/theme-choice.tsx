import type { ThemePreference } from '@fairuz/contracts';
import { useId } from 'react';

/** What a window looks like with each; with the one that goes by the system, half of both. */
const LOOKS: Record<ThemePreference, readonly ('light' | 'dark')[]> = {
  system: ['light', 'dark'],
  light: ['light'],
  dark: ['dark'],
};

/** This app, small, in each theme. Real radios, so the arrow keys work. */
export function ThemeChoice({
  label,
  names,
  value,
  onChange,
}: {
  label: string;
  names: Record<ThemePreference, string>;
  value: ThemePreference;
  onChange: (value: ThemePreference) => void;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="set-themes">
      {(['system', 'light', 'dark'] as const).map((theme) => (
        <label key={theme}>
          <input
            type="radio"
            name={name}
            checked={value === theme}
            onChange={() => onChange(theme)}
          />
          <span aria-hidden className="set-window">
            {LOOKS[theme].map((look) => (
              <span key={look} data-look={look}>
                <i />
                <i />
                <i />
                <i />
              </span>
            ))}
          </span>
          <span>{names[theme]}</span>
        </label>
      ))}
    </div>
  );
}
