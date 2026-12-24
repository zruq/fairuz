import type { ReactNode } from 'react';
import { Button } from './button.tsx';
import { ChevronDownIcon } from './icons.tsx';
import { MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRoot, MenuTrigger } from './menu.tsx';

/** Where the words of the button begin: after its icon, or at once. */
const WORDS_AT = { withIcon: 30, alone: 12 };

/** A button that says what is chosen. It is as wide as its longest choice, so nothing beside it moves. */
export function ChoiceMenu<Value extends string>({
  label,
  value,
  options,
  icon,
  onChange,
}: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  icon?: ReactNode;
  onChange: (value: Value) => void;
}) {
  const chosen = options.find((option) => option.value === value);
  return (
    <MenuRoot>
      <MenuTrigger
        aria-label={chosen ? `${label}: ${chosen.label}` : label}
        render={<Button variant="ghost" icon={icon} more={<ChevronDownIcon size={9} />} />}
      >
        <span className="grid text-start *:[grid-area:1/1]">
          {options.map((option) => (
            <span key={option.value} className={option.value === value ? undefined : 'invisible'}>
              {option.label}
            </span>
          ))}
        </span>
      </MenuTrigger>
      <MenuPopup wordsAt={icon ? WORDS_AT.withIcon : WORDS_AT.alone}>
        <MenuRadioGroup value={value} onValueChange={(next: Value) => onChange(next)}>
          {options.map((option) => (
            <MenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </MenuRoot>
  );
}
