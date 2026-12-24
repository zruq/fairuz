import { type RefObject, useRef } from 'react';

/** A name changed where it stands: Enter or leaving it saves, Escape keeps the old one. */
export function NameInput({
  name,
  label,
  maxLength,
  inputRef,
  onDone,
  className,
}: {
  name: string;
  label: string;
  maxLength: number;
  /** For the menu that asked for the change, so that closing it leaves the focus here. */
  inputRef: RefObject<HTMLInputElement | null>;
  /** `name` is null when nothing changed; `byKey` when the focus has nowhere else to go. */
  onDone: (name: string | null, byKey: boolean) => void;
  className: string;
}) {
  const isDone = useRef(false);
  const finish = (typed: string | null, byKey: boolean) => {
    // Taking the field away also makes it lose the focus.
    if (isDone.current) return;
    isDone.current = true;
    const next = typed?.trim();
    onDone(next && next !== name ? next : null, byKey);
  };
  return (
    <input
      ref={inputRef}
      autoFocus
      dir="auto"
      defaultValue={name}
      maxLength={maxLength}
      aria-label={label}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => finish(e.currentTarget.value, false)}
      // Not for the menu of the row it stands in, which would take the focus.
      onContextMenu={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // Enter also ends a word being composed.
        if (e.nativeEvent.isComposing) return;
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        finish(e.key === 'Enter' ? e.currentTarget.value : null, true);
      }}
      className={className}
    />
  );
}
