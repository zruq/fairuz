import { Dialog } from '@base-ui/react/dialog';
import { Trans, useLingui } from '@lingui/react/macro';
import { useSearch } from '@tanstack/react-router';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { copyOf } from '../../../plugins/items/item-content.ts';
import { useTutor } from '../../../plugins/items/use-tutor.tsx';
import { PluginPart } from '../../../plugins/plugin-part.tsx';
import type { Item, ItemData } from '../../../plugins/plugin.ts';
import type { NamedKind } from '../../../plugins/plugins.ts';
import { Button } from '../../ui/button.tsx';

/**
 * Drawing an answer to a quiz question, in a large dialog: in the view that a plugin has for
 * drawing by hand, with an item that is saved nowhere. Closing it keeps the drawing.
 */
export function DrawDialog({
  drawing,
  open,
  onOpenChange,
  title,
  data,
  onDataChange,
  onAttach,
}: {
  drawing: NamedKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** The drawing so far, as `onDataChange` gave it. */
  data: ItemData | null;
  onDataChange: (data: ItemData) => void;
  onAttach: (picture: Blob) => Promise<void>;
}) {
  const { t } = useLingui();
  /** What is on the canvas, once anything was drawn on it. */
  const read = useRef<(() => ItemData) | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  async function attach() {
    if (isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      const drawn = read.current?.() ?? data;
      const picture = drawn && (await drawing.is.toImage?.(copyOf(drawn)));
      if (!picture) {
        setError(t`Draw something first.`);
        return;
      }
      await onAttach(picture);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t`The sketch could not be attached.`);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next || !isSaving) && onOpenChange(next)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-scrim" />
        <div className="fixed inset-0 z-40 flex items-center justify-center p-6">
          <Dialog.Popup className="flex h-[min(44rem,calc(100vh-3rem))] w-[min(72rem,calc(100vw-3rem))] flex-col fairuz-sheet is-dialog overflow-hidden">
            <div className="flex items-center gap-3 border-b border-stone-200 px-4 py-2.5">
              <Dialog.Title className="min-w-0 flex-1 truncate text-sm font-semibold text-stone-900">
                {title}
              </Dialog.Title>
              {error ? (
                <p className="text-xs text-red-700" role="alert">
                  {error}
                </p>
              ) : null}
              <Button variant="ghost" disabled={isSaving} onClick={() => onOpenChange(false)}>
                <Trans context="close a dialog">Close</Trans>
              </Button>
              <Button
                variant="primary"
                busy={isSaving}
                disabled={isSaving}
                onClick={() => void attach()}
              >
                {isSaving ? <Trans>Attaching…</Trans> : <Trans>Attach sketch</Trans>}
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              <PluginPart pluginId={drawing.pluginId}>
                <Suspense fallback={null}>
                  <Canvas
                    drawing={drawing}
                    title={title}
                    data={data}
                    onChange={(next) => {
                      read.current = next;
                    }}
                    onLeave={() => {
                      if (read.current) onDataChange(read.current());
                      read.current = null;
                    }}
                  />
                </Suspense>
              </PluginPart>
            </div>
          </Dialog.Popup>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const NOTHING = () => undefined;

function Canvas({
  drawing: { pluginId, kind, is },
  title,
  data,
  onChange,
  onLeave,
}: {
  drawing: NamedKind;
  title: string;
  data: ItemData | null;
  onChange: (read: () => ItemData) => void;
  onLeave: () => void;
}) {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId }) ?? '';
  const { tutor, watch, notice } = useTutor({ pluginId, projectId, item: null });
  const item = useMemo((): Item => {
    const now = new Date().toISOString();
    // As one in a note, whose drawing is brought into view: it was left in another window size.
    return { id: '', kind, projectId, title, inNote: true, createdAt: now, updatedAt: now };
  }, [kind, projectId, title]);
  const [start] = useState(() => copyOf(data));
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;
  useEffect(() => () => onLeaveRef.current(), []);
  return (
    <div className="relative h-full" data-own-find={is.hasFind || undefined} {...watch}>
      <is.View
        item={item}
        data={start}
        place="tab"
        readOnly={false}
        onChange={onChange}
        onReady={NOTHING}
        header={null}
        subtitle={null}
        tutor={tutor}
      />
      {notice}
    </div>
  );
}
