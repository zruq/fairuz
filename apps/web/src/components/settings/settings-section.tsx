import { Trans } from '@lingui/react/macro';
import { type ReactNode, useId } from 'react';
import '../overview/overview.css';
import './settings.css';

/** What belongs together on a page of Settings, under its name, which the keyboard can go on from. */
export function SettingsCard({
  id,
  title,
  end,
  className = '',
  children,
}: {
  id?: string;
  title: ReactNode;
  /** At the end of its line. */
  end?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section id={id} aria-labelledby={titleId} className={`ov-card ${className}`}>
      <header>
        <h2 id={titleId} tabIndex={-1} className="rounded-sm outline-offset-4">
          {title}
        </h2>
        {end ? <div>{end}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** One setting: what it changes at the start, its control at the end. In a `set-rows`. */
export function SettingRow({
  label,
  hint,
  saveFailed = false,
  error,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  saveFailed?: boolean;
  /** What else went wrong. */
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="set-row">
      <div className="min-w-34 flex-1">
        <div className="text-[13.5px] leading-5 text-stone-950">{label}</div>
        {hint ? <p className="text-xs leading-4.5 text-pretty text-stone-600">{hint}</p> : null}
        {saveFailed ? <SaveFailed /> : null}
        {error ? (
          <p role="alert" className="mt-1 text-xs text-red-700">
            {error}
          </p>
        ) : null}
      </div>
      {children}
    </div>
  );
}

/** A choice went back to what it was, because it could not be saved. */
export function SaveFailed() {
  return (
    <p role="alert" className="mt-1 text-xs text-red-700">
      <Trans>Couldn’t save that. Try again.</Trans>
    </p>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** Marks a label written in another language (e.g. a language's own name). */
  lang?: string;
}

/** A choice between a few short options, all in view. Real radios, so the arrow keys work. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  disabled = false,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="-mx-1 inline-flex max-w-full flex-wrap gap-0.5"
    >
      {options.map((option) => (
        <label
          key={option.value}
          className="fairuz-tab relative has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-nuqta"
        >
          <input
            type="radio"
            name={name}
            checked={value === option.value}
            disabled={disabled}
            onChange={() => onChange(option.value)}
            className="absolute inset-0 cursor-pointer appearance-none outline-none"
          />
          <span lang={option.lang}>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
