import { Trans } from '@lingui/react/macro';
import type { ReactNode } from 'react';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';

/** What the tutor goes by, or knows, for the learner to read and change. */
export function AboutDialog({
  title,
  description,
  error,
  isSaving,
  onSave,
  onClose,
  children,
}: {
  title: string;
  description?: ReactNode;
  error: Error | null;
  isSaving: boolean;
  onSave: () => void;
  onClose: () => void;
  /** Its fields. */
  children: ReactNode;
}) {
  return (
    <DialogRoot open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent title={title} description={description}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave();
          }}
        >
          {children}
          {error ? (
            <p role="alert" className="mt-1 text-xs text-red-700">
              {error.message}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose
              render={
                <Button variant="ghost">
                  <Trans>Cancel</Trans>
                </Button>
              }
            />
            <Button type="submit" variant="primary" disabled={isSaving}>
              <Trans>Save</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </DialogRoot>
  );
}

export function AboutField({
  label,
  value,
  onChange,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows: number;
  maxLength: number;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="mb-4 block last-of-type:mb-0">
      <span className="mb-1.5 block text-xs font-medium text-stone-700">{label}</span>
      <textarea
        {...rest}
        dir="auto"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.key !== 'Enter' || e.shiftKey) return;
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }}
        className="fairuz-field block field-sizing-content max-h-52 w-full resize-none py-1.5"
      />
    </label>
  );
}
