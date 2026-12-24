import { Button as BaseButton } from '@base-ui/react/button';
import type { ComponentProps, ReactNode } from 'react';
import { mergeBaseUiClassName } from './cn.ts';
import { Stone } from './stone.tsx';

/**
 * primary: what to do next, one in a view. secondary: the other things to do. ghost: tool bars, and
 * the way out. danger: the press that deletes. danger-soft: opens the question before it.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft';

/** Pass `focusableWhenDisabled` when a press disables the button, so the keyboard keeps its place. */
export interface ButtonProps extends ComponentProps<typeof BaseButton> {
  variant?: ButtonVariant;
  /** Before the words, or alone: then the button needs an `aria-label`. */
  icon?: ReactNode;
  /** After the words: the chevron of a menu. */
  more?: ReactNode;
  /** At work: keeps its pressed color, and the stone swings in it unless it deletes. */
  busy?: boolean;
}

/** The look of a button (styles/controls.css), for a part that has to be its own element. */
export function buttonLook({
  variant = 'secondary',
  icon = false,
  more = false,
  alone = false,
}: {
  variant?: ButtonVariant;
  icon?: boolean;
  more?: boolean;
  alone?: boolean;
}) {
  return {
    'data-variant': variant,
    'data-icon': icon ? '' : undefined,
    'data-more': more ? '' : undefined,
    'data-only-icon': alone ? '' : undefined,
  };
}

export function Button({
  variant = 'secondary',
  icon,
  more,
  busy = false,
  className,
  children,
  ...props
}: ButtonProps) {
  const lead = busy && variant !== 'danger' ? <Stone /> : icon;
  const hasWords = children !== undefined && children !== null && children !== false;
  return (
    <BaseButton
      {...buttonLook({ variant, icon: hasWords && !!lead, more: !!more, alone: !hasWords })}
      aria-busy={busy || undefined}
      className={mergeBaseUiClassName('fairuz-btn', className)}
      {...props}
    >
      {lead}
      {hasWords ? <span className="min-w-0 truncate">{children}</span> : null}
      {more}
    </BaseButton>
  );
}
