import { useLingui } from '@lingui/react/macro';
import { type DragEvent, useRef, useState } from 'react';
import { useSaveDrawingMutation } from '../../state/use-workbench-data.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { filesDropped } from '../../lib/incoming-files.ts';
import { useWorkbenchDialogs } from '../workbench-dialogs-context.tsx';
import { bringsFiles } from '../add-files/use-file-drop.ts';
import { isAttachableImage, readImageFile } from '../composer/image-utils.ts';

/**
 * Lets things be dropped anywhere on a chat, its message box included: images go in the message like
 * attached images, and files or a link into the project.
 */
export function usePaneImageDrop(projectId: string | null, chatKey: string) {
  const { t } = useLingui();
  const saveDrawing = useSaveDrawingMutation();
  const { openAddFiles } = useWorkbenchDialogs();
  const addComposerDrawing = useWorkbenchStore((s) => s.addComposerDrawing);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const depth = useRef(0);

  const enabled = Boolean(projectId);

  async function attach(files: readonly File[]) {
    if (!projectId) return;
    setError(null);
    // One that does not work leaves the others alone.
    for (const file of files) {
      try {
        const img = await readImageFile(file);
        const saved = await saveDrawing.mutateAsync({
          projectId,
          kind: 'attachment',
          mimeType: img.mimeType,
          fileBase64: img.fileBase64,
          width: img.width,
          height: img.height,
        });
        addComposerDrawing(saved, chatKey);
      } catch (err) {
        setError(err instanceof Error ? err.message : t`Could not attach this image.`);
      }
    }
  }

  const handlers = {
    onDragEnter(e: DragEvent<HTMLElement>) {
      if (!enabled || !bringsFiles(e.dataTransfer)) return;
      depth.current += 1;
      setDragging(true);
    },
    onDragOver(e: DragEvent<HTMLElement>) {
      if (!enabled || !bringsFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave(e: DragEvent<HTMLElement>) {
      if (!enabled || !bringsFiles(e.dataTransfer)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    },
    /** Before the message box, which knows only pictures, and takes one at a time. */
    onDropCapture(e: DragEvent<HTMLElement>) {
      depth.current = 0;
      setDragging(false);
      if (!enabled || !bringsFiles(e.dataTransfer)) return;
      const files = [...e.dataTransfer.files];
      // A link dropped in the text belongs there.
      if (files.length === 0 && (e.target as Element).closest('[contenteditable]')) return;
      e.preventDefault();
      // Pictures go in the message. With anything else among them, it is all for the project.
      if (files.length > 0 && files.every(isAttachableImage)) void attach(files);
      else openAddFiles(filesDropped(e.dataTransfer));
    },
  };

  return {
    dragging,
    error,
    clearError: () => setError(null),
    handlers,
    saving: saveDrawing.isPending,
  };
}
