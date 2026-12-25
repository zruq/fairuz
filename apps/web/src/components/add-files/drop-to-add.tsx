import { Trans } from '@lingui/react/macro';
import { type ReactNode, useRef } from 'react';
import { useWorkbenchDialogs } from '../workbench-dialogs-context.tsx';
import { useFileDrop } from './use-file-drop.ts';

/** A part of the workbench that files can be dropped on, to add them to the project. */
export function DropToAdd({
  className = '',
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const { openAddFiles } = useWorkbenchDialogs();
  const over = useFileDrop(ref, openAddFiles);

  return (
    <div ref={ref} className={`relative ${className}`}>
      {children}
      {over ? (
        <div
          data-over=""
          className="fairuz-drop pointer-events-none absolute inset-1 z-40 grid place-items-center bg-chosen-place/90 p-2 text-center text-sm font-medium"
        >
          <Trans>Drop to add to this project</Trans>
        </div>
      ) : null}
    </div>
  );
}
