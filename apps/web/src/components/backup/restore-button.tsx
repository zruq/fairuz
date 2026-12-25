import { Trans } from '@lingui/react/macro';
import { useRef } from 'react';
import { chooseBackup } from '../../state/backup.ts';
import { Button, type ButtonProps } from '../ui/button.tsx';

/** Asks for a backup. What is in it, and what it would replace, is in the window that comes then. */
export function RestoreButton({ variant, children }: Pick<ButtonProps, 'variant' | 'children'>) {
  const picker = useRef<HTMLInputElement>(null);
  // Only the desktop app can say where a file is.
  if (!window.fairuz?.giveFile) return null;
  return (
    <>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".zip"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void chooseBackup(file);
          // Choosing the same file again counts as a change.
          e.target.value = '';
        }}
      />
      <Button variant={variant} onClick={() => picker.current?.click()}>
        {children ?? <Trans>Restore a backup</Trans>}
      </Button>
    </>
  );
}
