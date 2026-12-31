import type {
  ButtonProps,
  DialogProps,
  IconName,
  MenuProps,
  SelectProps,
  TabsProps,
  TextFieldProps,
} from 'fairuz';
import type { ChangeEvent, ComponentProps, ComponentType } from 'react';
import { FairuzMark } from '../../components/brand/fairuz-mark.tsx';
import { Button as AppButton } from '../../components/ui/button.tsx';
import { ChoiceMenu } from '../../components/ui/choice-menu.tsx';
import { DialogContent, DialogFooter, DialogRoot } from '../../components/ui/dialog.tsx';
import {
  ArrowUpIcon,
  ChatIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  ExportIcon,
  FileIcon,
  FlagIcon,
  HiddenIcon,
  ImageIcon,
  MoreIcon,
  NoteIcon,
  OrderIcon,
  PauseIcon,
  PenIcon,
  PlayIcon,
  PlusIcon,
  QuizIcon,
  RetryIcon,
  SearchIcon,
  SettingsIcon,
  SoundIcon,
  TrashIcon,
} from '../../components/ui/icons.tsx';
import {
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRoot,
  MenuTrigger,
} from '../../components/ui/menu.tsx';
import { TabsList, TabsRoot, TabsTab } from '../../components/ui/tabs.tsx';

/**
 * Parts of the app for plugins. They have few settings, all in `fairuz.d.ts`, so that the app
 * can change how it looks without breaking a plugin.
 */

const ICONS: Record<IconName, ComponentType<{ size?: number; className?: string }>> = {
  add: PlusIcon,
  again: RetryIcon,
  back: ChevronLeftIcon,
  chat: ChatIcon,
  check: CheckIcon,
  close: CloseIcon,
  copy: CopyIcon,
  delete: TrashIcon,
  edit: PenIcon,
  file: FileIcon,
  forward: ChevronRightIcon,
  hide: HiddenIcon,
  mistake: FlagIcon,
  more: MoreIcon,
  note: NoteIcon,
  pause: PauseIcon,
  picture: ImageIcon,
  play: PlayIcon,
  quiz: QuizIcon,
  save: ExportIcon,
  search: SearchIcon,
  send: ArrowUpIcon,
  settings: SettingsIcon,
  sort: OrderIcon,
  sound: SoundIcon,
  tutor: FairuzMark,
};

export function Icon({
  name,
  size = 14,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const Shown = Object.hasOwn(ICONS, name) ? ICONS[name] : null;
  if (!Shown) {
    throw new Error(`There is no icon “${name}”. There are: ${Object.keys(ICONS).join(', ')}.`);
  }
  return <Shown size={size} className={className} />;
}

export function Button({ icon, ...props }: ButtonProps) {
  return (
    <AppButton
      {...props}
      icon={icon ? <Icon name={icon} size={16} /> : undefined}
      // The press that keeps it at work turns it off, and the keyboard keeps its place there.
      focusableWhenDisabled={props.busy}
    />
  );
}

export function TextField({
  label,
  value,
  onChange,
  lines = 1,
  className = '',
  style,
  ...props
}: TextFieldProps) {
  const field = {
    'aria-label': label,
    dir: 'auto',
    // For a view that is not in its place yet when React would give this the focus.
    'data-autofocus': props.autoFocus ? '' : undefined,
    ...props,
    value,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
  };
  if (lines > 1) {
    return (
      <textarea
        {...(field as ComponentProps<'textarea'>)}
        className={`fairuz-field field-sizing-content min-w-0 resize-none ${className}`}
        style={{ minHeight: `calc(${lines}lh + 12px)`, ...style }}
      />
    );
  }
  return <input {...field} className={`fairuz-field min-w-0 ${className}`} style={style} />;
}

export function Dialog({
  title,
  description,
  onClose,
  children,
  buttons,
  wide,
  next,
}: DialogProps) {
  return (
    <DialogRoot open onOpenChange={(isOpen) => !isOpen && onClose()}>
      {next?.cover ? (
        <DialogContent title={title} description={description} flush>
          <div className="fairuz-on-ink px-6 pt-5 pb-3">{next.cover}</div>
          <div className="px-6 pt-4 pb-5">
            {children}
            {buttons ? <DialogFooter>{buttons}</DialogFooter> : null}
          </div>
        </DialogContent>
      ) : (
        <DialogContent title={title} description={description} wide={wide} large={next?.isLarge}>
          {children}
          {buttons ? <DialogFooter>{buttons}</DialogFooter> : null}
        </DialogContent>
      )}
    </DialogRoot>
  );
}

export function Menu({ trigger, title, items }: MenuProps) {
  return (
    <MenuRoot>
      <MenuTrigger render={trigger} />
      <MenuPopup className="max-h-80 overflow-y-auto">
        <MenuGroup>
          {title ? <MenuGroupLabel>{title}</MenuGroupLabel> : null}
          {items.map(({ label, hint, icon, recommended, danger, disabled, onSelect }) => (
            <MenuItem key={label} danger={danger} disabled={disabled} onClick={onSelect}>
              {icon ? <Icon name={icon} /> : null}
              <span className="flex-1">{label}</span>
              {hint ? (
                <span className={`ps-3 ${recommended ? 'font-medium' : 'text-stone-500'}`}>
                  {hint}
                </span>
              ) : null}
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuPopup>
    </MenuRoot>
  );
}

export function Tabs<Value extends string>({
  label,
  value,
  onChange,
  tabs,
  className,
}: TabsProps<Value>) {
  return (
    <TabsRoot value={value} onValueChange={(next: Value) => onChange(next)} className={className}>
      <TabsList aria-label={label}>
        {tabs.map((tab) => (
          <TabsTab key={tab.value} value={tab.value} title={tab.title}>
            {tab.label}
          </TabsTab>
        ))}
      </TabsList>
    </TabsRoot>
  );
}

export function Select<Value extends string>({ icon, ...props }: SelectProps<Value>) {
  return <ChoiceMenu {...props} icon={icon ? <Icon name={icon} size={16} /> : undefined} />;
}
