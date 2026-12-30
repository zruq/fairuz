import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { PluginItem, PluginItemDetail } from '@fairuz/contracts';
import {
  type FocusEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useFindShortcut } from '../../components/pdf/use-find-shortcut.ts';
import { useItemServer, usePluginItemOpening } from '../../state/plugin-items.ts';
import type { ItemData, ItemKind, ItemViewHandle, ItemViewProps } from '../plugin.ts';
import { writeDown } from '../added/errors.ts';
import { PluginPart } from '../plugin-part.tsx';
import { isAdded } from '../plugins.ts';
import { usePluginName } from '../use-plugins.ts';
import { copyOf, itemForPlugin, savedData } from './item-content.ts';
import { ItemPicture } from './item-picture.tsx';
import { ItemSaver, said, type SaveStatus, unsavedOf } from './item-saver.ts';
import { handleTheirChanges, useLeaveOutUndo } from './own-undo.ts';
import { useItemTutor } from './use-tutor.tsx';
import { useHoldsPage } from '../../components/held-page.tsx';
import { Opening } from '../../components/ui/opening.tsx';

/** Between two looks at whether somebody is still at it. */
const RESTART_DELAY_MS = 250;

/** What the tab or the note around an open item can ask of it. */
export interface ItemEditorHandle {
  saver: ItemSaver;
  /** The data when it was opened, null when there was none. */
  start: () => ItemData | null;
  usesEscape: () => boolean;
}

interface ItemEditorProps {
  item: PluginItem;
  kind: ItemKind;
  /** Another name each time it is opened, so that it starts from what is saved by then. */
  opening: string;
  place: 'tab' | 'note';
  readOnly?: boolean;
  onStatus: (status: SaveStatus) => void;
  /** The learner did something in it, whether or not that changed what is saved. */
  onUsed?: () => void;
  /** Its view is there, when it is opened and each time it starts again. */
  onShown?: () => void;
  /** The view goes: it starts again, or is taken down. */
  onGone?: () => void;
  header?: HTMLElement | null;
  subtitle?: HTMLElement | null;
  controls?: ReactNode;
  expanded?: boolean;
  /** Null until it is open. */
  ref?: Ref<ItemEditorHandle | null>;
}

/** An item in the view of its plugin. Core does everything else, such as loading and saving. */
export function ItemEditor(props: ItemEditorProps) {
  const { t } = useLingui();
  const pluginName = usePluginName();
  const { item, kind, opening } = props;
  const { detail, isError } = usePluginItemOpening(item.id, opening);
  const isNewer = (detail?.item.dataVersion ?? 0) > kind.version;
  useLeaveOutUndo(item.id, !detail && !isError && handleTheirChanges.has(kind));

  if (detail && !isNewer) {
    return (
      // `OpenItem` has one for the view. This is for a plugin that can't read what was saved.
      <PluginPart key={opening} pluginId={item.pluginId} controls={props.controls}>
        <OpenItem {...props} detail={detail} />
      </PluginPart>
    );
  }
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-4 text-center text-xs text-stone-500">
      {isNewer ? <ItemPicture item={item} className="max-h-[70%]" /> : null}
      <p>
        {isNewer ? (
          isAdded(item.pluginId) ? (
            t({
              message: `Update “${ph({ name: pluginName(item.pluginId) })}” to edit this. It was made with a newer version.`,
              comment: '{name} is a plugin of the app that somebody else made',
            })
          ) : (
            t`Update Fairuz to edit this. It was made with a newer version.`
          )
        ) : isError ? (
          t`Could not open this.`
        ) : (
          <Opening />
        )}
      </p>
    </div>
  );
}

function OpenItem({
  item,
  kind,
  detail: openedWith,
  place,
  readOnly = false,
  onStatus,
  onUsed,
  onShown,
  onGone,
  header = null,
  subtitle = null,
  controls,
  expanded,
  ref,
}: ItemEditorProps & { detail: PluginItemDetail }) {
  const [detail] = useState(openedWith);
  const [view, setView] = useState<ItemViewHandle | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  /** It threw, or has said that what it has is on the screen. */
  const [isThereNow, setIsThereNow] = useState(false);
  // Only a view with a search of its own says so for sure.
  useHoldsPage(kind.hasFind === true && !isThereNow);
  const server = useItemServer(item.projectId);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  const onUsedRef = useRef(onUsed);
  onUsedRef.current = onUsed;
  // What a view gets stays the same while it is open: it may say something each time that changes.
  const happened = useCallback(() => onUsedRef.current?.(), []);
  const [saved] = useState(() => savedData(kind, detail.data, detail.item.dataVersion));
  const [saver] = useState(
    () =>
      new ItemSaver({
        itemId: item.id,
        kind,
        data: saved,
        tutorChange: detail.item.tutorChange,
        server,
        onStatus: (status) => onStatusRef.current(status),
      }),
  );

  /** What of the last time could not be saved. It is still theirs. */
  const [unsaved] = useState(() => (readOnly ? null : unsavedOf(item.id)));
  const isUnsavedTaken = useRef(false);
  const { start, isCurrent, restart, watch, wasUsed, onceUsedInFrame } = useStart(
    copyOf(unsaved ?? saved),
    saver,
    setView,
  );

  useFindShortcut(watch.ref, () => {
    try {
      viewRef.current?.find?.();
    } catch (err) {
      console.error('[fairuz] a view could not go to its search:', err);
      writeDown(err, { pluginId: item.pluginId });
    }
  });

  const isThere = useRef({ onShown, onGone });
  isThere.current = { onShown, onGone };
  useLayoutEffect(() => {
    if (!start) return;
    isThere.current.onShown?.();
    return () => isThere.current.onGone?.();
  }, [start]);

  /** The one that is up by now, and has said what it has. */
  const [up, setUp] = useState<object | null>(null);
  useEffect(() => setUp(start), [start]);
  const isOpening = start === null || up !== start;
  const handlesChange = view?.next?.handlesTutorChange === true;
  useLeaveOutUndo(
    item.id,
    !readOnly && (handlesChange || (isOpening && handleTheirChanges.has(kind))),
  );

  /** What it said before anybody did something in it, until it says something else. */
  const early = useRef<{ by: object | null; json: string | null } | null>(null);

  // At once, so that the tutor never changes a saved item that is on screen already.
  useLayoutEffect(() => {
    if (readOnly) return;
    const close = saver.open({
      show: (after, before) => {
        const shown = viewRef.current?.show?.(after, before) ?? null;
        // It has something else now, so the same as before that is a change.
        if (shown) early.current = null;
        return shown;
      },
      restart,
    });
    if (unsaved && !isUnsavedTaken.current) saver.changed(() => unsaved);
    isUnsavedTaken.current = true;
    saver.complete(detail.item);
    return close;
  }, [readOnly, saver, detail, unsaved, restart]);

  useImperativeHandle(
    ref,
    () => ({
      saver,
      start: () => copyOf(unsaved ?? saved),
      usesEscape: () => {
        try {
          return view?.usesEscape?.() ?? false;
        } catch (err) {
          console.error('[fairuz] a view could not say whether it uses Escape:', err);
          writeDown(err, { pluginId: item.pluginId });
          return false;
        }
      },
    }),
    [saver, saved, unsaved, view, item.pluginId],
  );

  /** Which time it threw. Whatever it says after that is not work of the learner's. */
  const stopped = useRef<object | null>(null);
  const change = useCallback(
    (read: () => ItemData) => {
      // One that started again since would go over what the new one has.
      if (readOnly || !isCurrent(start) || (start && stopped.current === start)) return;
      const save = () => {
        early.current = null;
        saver.changed(read);
        happened();
      };
      // Nobody did anything in it yet, so this is no work of theirs. A view that can't read what is
      // saved may take it for empty and say so, and then fall over it a while later.
      if (!wasUsed()) {
        const first = { by: start, json: said(read, kind) };
        early.current = first;
        // They may have in a frame, and that is known later.
        onceUsedInFrame(() => {
          if (early.current === first && isCurrent(start)) save();
        });
        return;
      }
      if (early.current?.by === start && early.current?.json === said(read, kind)) return;
      save();
    },
    [readOnly, saver, kind, happened, start, isCurrent, wasUsed, onceUsedInFrame],
  );
  const ready = useCallback(
    (handle: ItemViewHandle | null) => {
      if (!isCurrent(start)) return;
      if (handle?.next?.handlesTutorChange === true) handleTheirChanges.add(kind);
      setView(handle);
      setIsThereNow(true);
    },
    [start, isCurrent, kind],
  );

  return (
    <PluginPart
      pluginId={item.pluginId}
      controls={controls}
      resetKey={start?.times}
      onRetry={restart}
      onFailing={() => {
        stopped.current = start;
      }}
      onError={() => {
        setView(null);
        setIsThereNow(true);
        if (!readOnly) void saver.viewStopped().catch(() => undefined);
      }}
      fallback={
        <p className="flex h-full w-full items-center justify-center text-xs text-stone-500">
          <Opening />
        </p>
      }
    >
      {/* What a view shows outside its own element, such as a dialog, counts here as well. */}
      <div
        className="contents"
        data-own-find={kind.hasFind || undefined}
        data-has-find={view?.find ? '' : undefined}
        {...watch}
      >
        {start ? (
          <ItemView
            key={start.times}
            View={kind.View}
            item={item}
            data={start.data}
            place={place}
            readOnly={readOnly}
            onChange={change}
            onHappened={happened}
            onReady={ready}
            header={header}
            subtitle={subtitle}
            controls={controls}
            expanded={expanded}
          />
        ) : null}
      </div>
    </PluginPart>
  );
}

/** Each time the view starts, so does what it tells the tutor and asks it. */
function ItemView({
  View,
  item,
  onHappened,
  ...props
}: {
  View: ItemKind['View'];
  item: PluginItem;
  onHappened: (() => void) | undefined;
} & Omit<ItemViewProps, 'item' | 'tutor'>) {
  const { tutor, watch, notice } = useItemTutor(item, props.place, onHappened);
  const itsItem = useMemo(() => itemForPlugin(item), [item]);
  return (
    <>
      <div className="contents" {...watch}>
        <View {...props} item={itsItem} tutor={tutor} />
      </div>
      {notice}
    </>
  );
}

const TEXT_FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** For this long, the browser counts a click or a key as just done (`userActivation`). */
const JUST_DONE_MS = 5_000;
/** Between two looks at whether somebody uses a frame. */
const FRAME_LOOK_MS = 1_000;

/** Whether a key is for something else, though a view that listens on the window hears it too. */
const isKeyForOther = (target: EventTarget | null) =>
  target instanceof Element &&
  (target.matches(TEXT_FIELD) || target.closest('[role="menu"], [role="dialog"]') !== null);

/**
 * What the view starts from, and starting it again when the tutor changed that. Not while somebody
 * types or holds something in it: that may not be in the data yet.
 */
function useStart(
  data: ItemData | null,
  saver: ItemSaver,
  setView: (view: ItemViewHandle | null) => void,
) {
  /** Null while the view goes: it can still say what changed last. */
  const [start, setStart] = useState<{ data: ItemData | null; times: number } | null>({
    data,
    times: 0,
  });
  const times = useRef(0);
  /** The one that is listened to: until the next one starts from it, what it says still counts. */
  const current = useRef(start);
  const root = useRef<HTMLDivElement>(null);
  /** The frame in the view that has the focus. */
  const focusedFrame = () => {
    const { activeElement } = document;
    return activeElement?.tagName === 'IFRAME' && root.current?.contains(activeElement)
      ? activeElement
      : null;
  };
  /** Whether the learner did anything in the view since it started. */
  const used = useRef(false);
  /** When they did something last that could be seen here. What they click to open it is before. */
  const lastSeen = useRef(performance.now());
  /**
   * What happens in a frame stays in there. All there is to see is that it has the focus, which it
   * can also have taken by itself, and that somebody just did something, in a frame or outside. So
   * they use the frame when they point at it, or once nothing that was seen here can be meant.
   */
  const isUsedInFrame = () => {
    const frame = focusedFrame();
    if (!frame || !navigator.userActivation.isActive) return false;
    return frame.matches(':hover') || performance.now() - lastSeen.current > JUST_DONE_MS;
  };
  const field = useRef<Element | null>(null);
  const isPressed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What to do once it is known that they use a frame in it. */
  const onFrameUsed = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const seen = () => {
      lastSeen.current = performance.now();
    };
    // A view can listen on the window, so that nobody has to click into it first.
    const onKey = ({ target }: KeyboardEvent) => {
      seen();
      if (!isKeyForOther(target)) used.current = true;
    };
    let looking: ReturnType<typeof setInterval> | undefined;
    const look = () => {
      if (used.current || !isUsedInFrame()) return;
      used.current = true;
      onFrameUsed.current?.();
    };
    // While a frame has the focus, the window does not.
    const onBlur = () => {
      clearInterval(looking);
      looking = setInterval(look, FRAME_LOOK_MS);
    };
    const onFocus = () => clearInterval(looking);
    window.addEventListener('pointerdown', seen, true);
    window.addEventListener('pointerup', seen, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(looking);
      window.removeEventListener('pointerdown', seen, true);
      window.removeEventListener('pointerup', seen, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    if (start !== null) return;
    used.current = false;
    onFrameUsed.current = null;
    lastSeen.current = performance.now();
    current.current = { data: saver.restarted(), times: ++times.current };
    setStart(current.current);
  }, [start, saver]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const restart = useCallback(() => {
    const isBusy = () =>
      isPressed.current ||
      focusedFrame() !== null ||
      (field.current !== null && document.activeElement === field.current);
    const go = () => {
      setView(null);
      setStart(null);
    };
    // Once more after they are done: the click that left a field has to land.
    const wait = (isLast: boolean) => {
      timer.current = setTimeout(() => {
        if (isBusy()) wait(false);
        else if (isLast) go();
        else wait(true);
      }, RESTART_DELAY_MS);
    };
    clearTimeout(timer.current);
    if (isBusy()) wait(false);
    else go();
  }, [setView]);

  const use = () => {
    used.current = true;
  };
  return {
    start,
    isCurrent: useCallback((one: object | null) => current.current === one, []),
    restart,
    wasUsed: useCallback(() => {
      used.current ||= isUsedInFrame();
      return used.current;
    }, []),
    onceUsedInFrame: useCallback((run: () => void) => {
      onFrameUsed.current = run;
    }, []),
    watch: {
      ref: root,
      onKeyDownCapture: use,
      // Without a pointer, as from a screen reader, there is only this.
      onClickCapture: use,
      // Dictated, or from a menu.
      onInputCapture: use,
      onCutCapture: use,
      onPasteCapture: use,
      onDropCapture: use,
      onFocusCapture: (e: FocusEvent) => {
        field.current = e.target.matches(TEXT_FIELD) ? e.target : null;
      },
      onPointerDownCapture: () => {
        use();
        isPressed.current = true;
        const release = () => {
          isPressed.current = false;
          window.removeEventListener('pointerup', release, true);
          window.removeEventListener('pointercancel', release, true);
        };
        window.addEventListener('pointerup', release, true);
        window.addEventListener('pointercancel', release, true);
      },
    },
  };
}
