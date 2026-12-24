import { Switch as BaseSwitch } from '@base-ui/react/switch';

/** Something that is on or off. */
export function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <BaseSwitch.Root
      aria-label={label}
      checked={checked}
      onCheckedChange={(next) => onChange(next)}
      className="fairuz-switch"
    >
      <BaseSwitch.Thumb />
    </BaseSwitch.Root>
  );
}
