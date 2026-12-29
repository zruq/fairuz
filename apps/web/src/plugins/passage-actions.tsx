import { Popover } from '@base-ui/react/popover';
import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { NormalizedBBox } from '@fairuz/contracts';
import type { PassageViewProps } from 'fairuz';
import {
  type ComponentType,
  type Ref,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePlaceBeside } from '../components/pdf/use-place-beside.ts';
import { Button } from '../components/ui/button.tsx';
import { CheckIcon, CloseIcon } from '../components/ui/icons.tsx';
import { RpcError } from '../lib/server-messages.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import { writeDown } from './added/errors.ts';
import { useTutor } from './items/use-tutor.tsx';
import type { AnyPassage, Passage, PassageButton } from './plugin.ts';
import { PluginPart } from './plugin-part.tsx';
import { usePluginName } from './use-plugins.ts';
import type { Place } from './words-view.ts';

const DONE_MS = 1_500;

/** The view a button opened, and what it is about. */
export interface OpenedPassage {
  pluginId: string;
  label: string;
  passage: AnyPassage;
  View: ComponentType<PassageViewProps>;
}

type RunAction = Extract<PassageButton['action'], { run: unknown }>['run'];

/** Runs what a button does. False when it failed, which is said then. */
export function usePassageRun(): (
  pluginId: string,
  run: RunAction,
  passage: AnyPassage,
) => Promise<boolean> {
  const { t } = useLingui();
  const pluginName = usePluginName();
  return async (pluginId, run, passage) => {
    try {
      // Without a file only where its button says that it takes that.
      await run(passage as Passage);
      return true;
    } catch (err) {
      console.error('[fairuz] a plugin could not use a passage:', err);
      writeDown(err, { pluginId });
      const name = pluginName(pluginId);
      workbenchStore.getState().setGlobalError(
        err instanceof RpcError
          ? err.message
          : t({
              message: `“${ph({ name })}” stopped working.`,
              comment: '{name} is a plugin of the app, e.g. “Whiteboards”',
            }),
      );
      return false;
    }
  };
}

/** A plugin's button beside a passage that is selected. Nothing of it runs before it is pressed. */
export function PassageActionButton({
  button: { pluginId, label, icon: Icon, done, action },
  passageOf,
  onOpen,
}: {
  button: PassageButton & { pluginId: string };
  /** Null when nothing is selected any more. */
  passageOf: () => AnyPassage | null;
  onOpen: (opened: OpenedPassage) => void;
}) {
  const { t } = useLingui();
  const run = usePassageRun();
  const [isBusy, setIsBusy] = useState(false);
  const [isDone, setIsDone] = useState(false);
  useEffect(() => {
    if (!isDone) return;
    const timer = window.setTimeout(() => setIsDone(false), DONE_MS);
    return () => window.clearTimeout(timer);
  }, [isDone]);

  const press = async () => {
    const passage = passageOf();
    if (!passage) return;
    if ('View' in action) {
      onOpen({ pluginId, label: t(label), passage, View: action.View });
      return;
    }
    setIsBusy(true);
    setIsDone(await run(pluginId, action.run, passage));
    setIsBusy(false);
  };
  return (
    <Button
      variant="ghost"
      icon={isDone ? <CheckIcon size={16} /> : <Icon size={16} />}
      aria-disabled={isBusy || undefined}
      onClick={() => {
        if (!isBusy) void press();
      }}
    >
      {isDone && done ? t(done) : t(label)}
    </Button>
  );
}

/** A small view of a plugin's in the place of the bar, until it is closed. */
export function PassageCard({
  bbox,
  lastLine,
  viewport,
  ...opened
}: OpenedPassage & {
  bbox: NormalizedBBox;
  lastLine: NormalizedBBox | undefined;
  viewport: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const { ref, style } = usePlaceBeside(bbox, lastLine, viewport);
  const card = useRef<HTMLDivElement | null>(null);
  // Once it is in place: until then it is hidden, and can't take the focus.
  const isReady = style.visibility === 'visible';
  useEffect(() => {
    if (!isReady || card.current?.contains(document.activeElement)) return;
    startOf(card.current)?.focus({ preventScroll: true });
  }, [isReady]);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={opened.label}
      style={style}
      className={`${CARD} absolute z-20`}
    >
      <InCard ref={card} {...opened} />
    </div>
  );
}

const CARD = 'fairuz-sheet w-80 p-3 text-sm';

/** What has the focus at first in a small view. */
const startOf = (view: HTMLElement | null) =>
  view?.querySelector<HTMLElement>('[data-autofocus]') ??
  view?.querySelector<HTMLElement>('input, textarea, button');

/** The same beside a place in the window, for words outside of files. */
export function PassagePopover({
  at,
  onClose,
  ...opened
}: OpenedPassage & { at: Place; onClose: () => void }) {
  const card = useRef<HTMLDivElement | null>(null);
  const anchor = useMemo(
    () => ({ getBoundingClientRect: () => new DOMRect(at.x, at.y, at.width) }),
    [at.x, at.y, at.width],
  );
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side="bottom"
          align="start"
          sideOffset={12}
          collisionPadding={8}
          className="z-50 outline-none"
        >
          <Popover.Popup
            aria-label={opened.label}
            initialFocus={() => startOf(card.current) ?? true}
            className={CARD}
          >
            <InCard ref={card} onClose={onClose} {...opened} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function InCard({
  ref,
  pluginId,
  label,
  passage,
  View,
  onClose,
}: OpenedPassage & { ref: Ref<HTMLDivElement>; onClose: () => void }) {
  const { t } = useLingui();
  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="min-w-0 truncate font-medium text-stone-800">{label}</p>
        <Button
          variant="ghost"
          icon={<CloseIcon size={16} />}
          aria-label={t`Close`}
          title={t`Close`}
          onClick={onClose}
        />
      </div>
      <div ref={ref} className="max-h-96 overflow-y-auto">
        <PluginPart pluginId={pluginId}>
          <WithTutor pluginId={pluginId} passage={passage} View={View} onClose={onClose} />
        </PluginPart>
      </div>
    </>
  );
}

function WithTutor({
  pluginId,
  passage,
  View,
  onClose,
}: Pick<OpenedPassage, 'pluginId' | 'passage' | 'View'> & { onClose: () => void }) {
  const { projectId } = passage;
  const { tutor, watch, notice } = useTutor({ pluginId, projectId, item: null });
  return (
    <>
      <div className="contents" {...watch}>
        <View passage={passage as Passage} tutor={tutor} close={onClose} />
      </div>
      {/* It lies over a tab. There is no room for that here. */}
      {notice ? <div className="relative h-14">{notice}</div> : null}
    </>
  );
}
