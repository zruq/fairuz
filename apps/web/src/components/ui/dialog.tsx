import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { type ComponentPropsWithoutRef, type ReactNode, type RefObject, useState } from 'react';

export const DialogRoot = BaseDialog.Root;
export const DialogClose = BaseDialog.Close;

export function DialogContent({
  title,
  description,
  wide = false,
  narrow = false,
  initialFocus,
  children,
}: {
  title: string;
  description?: ReactNode;
  wide?: boolean;
  /** As wide as a month to pick a day from. */
  narrow?: boolean;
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
          className={`fairuz-sheet is-dialog m-auto w-full p-5 ${wide ? 'max-w-xl' : narrow ? 'max-w-73' : 'max-w-md'}`}
        >
          <BaseDialog.Title className="text-sm font-semibold text-stone-900">
            {title}
          </BaseDialog.Title>
          {description ? (
            <BaseDialog.Description className="mt-1 text-xs text-stone-600">
              {description}
            </BaseDialog.Description>
          ) : null}
          <div className="mt-4">{children}</div>
        </BaseDialog.Popup>
      </div>
    </BaseDialog.Portal>
  );
}

export function DialogFooter({ className = '', ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={`mt-4 flex justify-end gap-2 ${className}`} {...props} />;
}
