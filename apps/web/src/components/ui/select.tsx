import { Select as BaseSelect } from '@base-ui/react/select';
import type { ReactNode } from 'react';
import { CheckIcon, ChevronDownIcon } from './icons.tsx';

interface SelectProps<T extends string> {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Said by screen readers; leave it out inside a `<label>` with words. */
  label?: string;
  disabled?: boolean;
  /** Before what is chosen. */
  icon?: ReactNode;
  className?: string;
}

/** A field that opens a menu to choose from, as wide as itself or wider. */
export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled = false,
  icon,
  className = '',
}: SelectProps<T>) {
  return (
    <BaseSelect.Root
      items={options}
      value={value}
      onValueChange={(next: T | null) => {
        if (next !== null) onChange(next);
      }}
      disabled={disabled}
    >
      <BaseSelect.Trigger
        aria-label={label}
        className={`fairuz-field inline-flex cursor-pointer items-center gap-2 pe-2.25 text-start whitespace-nowrap data-disabled:cursor-default ${className}`}
      >
        {icon}
        <BaseSelect.Value className="min-w-0 flex-1 truncate" />
        <ChevronDownIcon size={11} className="shrink-0 text-tool" />
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          sideOffset={6}
          align="start"
          alignItemWithTrigger={false}
          className="z-60 outline-none"
        >
          <BaseSelect.Popup className="fairuz-sheet fairuz-menu max-h-(--available-height) max-w-80 min-w-(--anchor-width) origin-(--transform-origin) overflow-y-auto transition-[scale,opacity] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none">
            {options.map((option) => (
              <BaseSelect.Item
                key={option.value}
                value={option.value}
                className="fairuz-row is-ticked data-selected:font-medium data-selected:text-stone-950"
              >
                <BaseSelect.ItemText className="min-w-0 flex-1 truncate">
                  <bdi className="fairuz-title-line">{option.label}</bdi>
                </BaseSelect.ItemText>
                <span className="fairuz-tick">
                  <BaseSelect.ItemIndicator>
                    <CheckIcon size={15} />
                  </BaseSelect.ItemIndicator>
                </span>
              </BaseSelect.Item>
            ))}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
