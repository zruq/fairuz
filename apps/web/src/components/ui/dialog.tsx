import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { type ComponentPropsWithoutRef, type ReactNode, type RefObject, useState } from 'react';

export const DialogRoot = BaseDialog.Root;
export const DialogClose = BaseDialog.Close;

export function DialogContent({
  title,
  description,
  wide = false,
  narrow = false,
  large = false,
  initialFocus,
  children,
}: {
  title: string;
  description?: ReactNode;
  wide?: boolean;
  /** As wide as a month to pick a day from. */
  narrow?: boolean;
  /** As the window has room for. What is in it fills it, and the title is only read aloud. */
  large?: boolean;
  /** What gets the keyboard when it opens, if not the first thing in it. */
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  // Over the cover of a server that stopped, when it comes from there (`BootGate`). One that was open
  // before stays under it.
  const [container] = useState(
    () => document.querySelector<HTMLElement>('dialog[open]') ?? document.body,
  );
  return (
    <BaseDialog.Portal container={container}>
      <BaseDialog.Backdrop className="fixed inset-0 bg-scrim transition-opacity" />
      <div className="fixed inset-0 flex overflow-y-auto p-4">
        <BaseDialog.Popup
          initialFocus={initialFocus}
          className={`fairuz-sheet is-dialog m-auto w-full ${large ? 'relative h-full max-h-200 max-w-6xl overflow-clip' : `p-5 ${wide ? 'max-w-xl' : narrow ? 'max-w-73' : 'max-w-md'}`}`}
        >
          <BaseDialog.Title className={large ? 'sr-only' : 'text-sm font-semibold text-stone-900'}>
            {title}
          </BaseDialog.Title>
          {description ? (
            <BaseDialog.Description className={large ? 'sr-only' : 'mt-1 text-xs text-stone-600'}>
              {description}
            </BaseDialog.Description>
          ) : null}
          {large ? children : <div className="mt-4">{children}</div>}
        </BaseDialog.Popup>
      </div>
    </BaseDialog.Portal>
  );
}

export function DialogFooter({ className = '', ...props }: ComponentPropsWithoutRef<'div'>) {
  return (
    <div className={`fairuz-end mt-5 flex flex-wrap justify-end gap-1.5 ${className}`} {...props} />
  );
}
