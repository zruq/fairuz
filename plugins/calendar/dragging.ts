import type { DaySource, ShownDayEntry } from 'fairuz/next';
import { createContext, type DragEvent, useContext, useEffect, useMemo, useState } from 'react';
import { useCalendar } from './calendar-context';
import { canGoTo, type DayInfo, minutesOf, roomAfter } from './days';
import { useRoomText } from './parts';

/** Work picked up with the mouse. */
interface Dragged {
  source: DaySource;
  entries: ShownDayEntry[];
  from: string;
}

interface Dragging {
  dragged: Dragged | null;
  setDragged: (dragged: Dragged | null) => void;
}

/** Around the calendar's page. On Projects Home nothing can be picked up, so its days do without. */
export const DraggingContext = createContext<Dragging>({ dragged: null, setDragged: () => {} });

export const useDragged = () => useContext(DraggingContext).dragged;

export function useDraggingState(): Dragging {
  const [dragged, setDragged] = useState<Dragged | null>(null);

  // Work whose day went out of sight while dragged never reports the end of the drag. The mouse
  // only moves for the page again once it is over.
  useEffect(() => {
    if (!dragged) return;
    const end = () => setDragged(null);
    window.addEventListener('mousemove', end);
    return () => window.removeEventListener('mousemove', end);
  }, [dragged]);

  return useMemo(() => ({ dragged, setDragged }), [dragged]);
}

/** Lets work be dragged to another day. */
export function useDragItems(source: DaySource, entries: readonly ShownDayEntry[], day: string) {
  const { today, format } = useCalendar();
  const { dragged, setDragged } = useContext(DraggingContext);
  const isInHand = ({ id }: DaySource, some: readonly ShownDayEntry[]) =>
    dragged?.source.id === id && some.every((e) => dragged.entries.some((one) => one.id === e.id));
  // What can't be moved stays where it is.
  const open = entries.filter((e) => e.canMove);
  const canDrag = day >= today && open.length > 0;
  return {
    canDrag,
    isDragged: open.length > 0 && isInHand(source, open),
    drag: {
      draggable: canDrag,
      onDragStart: (e: DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', format.names(open.map((e) => e.title)));
        // After the browser has taken its picture of the work.
        setTimeout(() => setDragged({ source, entries: open, from: day }));
      },
      onDragEnd: () => setDragged(null),
    },
  };
}

/** Lets a day be dropped on, and says what that would do to it. */
export function useDropDay(info: DayInfo) {
  const { day } = info;
  const { today, format, move } = useCalendar();
  const { dragged, setDragged } = useContext(DraggingContext);
  const text = useRoomText();
  const [inside, setInside] = useState(false);
  const elsewhere = dragged !== null && dragged.from !== day;
  const takes = elsewhere && canGoTo(dragged.entries, day, today);
  const over = inside && takes;
  const incoming = over ? minutesOf(dragged.entries) : 0;
  const room = takes ? roomAfter(dragged.source, info, incoming) : null;
  const says =
    room === null
      ? null
      : room === 'kept_free'
        ? text.keptFree
        : room === 'day_off'
          ? text.dayOff
          : room < 0
            ? text.over(format.shortDuration(-room))
            : over
              ? text.fits
              : room > 0
                ? text.room(format.shortDuration(room))
                : text.full;
  return {
    over,
    /** Cannot take what is being dragged. */
    shut: elsewhere && !takes,
    incoming,
    says,
    /** What a drop would do, in the colour of the answer. */
    tone: !over
      ? 'text-stone-600'
      : typeof room === 'number' && room < 0
        ? 'font-semibold text-amber-800'
        : 'font-semibold text-stone-950',
    drop: {
      onDragEnter: () => setInside(true),
      onDragOver: (e: DragEvent) => {
        if (!takes) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setInside(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInside(false);
      },
      onDrop: (e: DragEvent) => {
        setInside(false);
        if (!takes) return;
        e.preventDefault();
        move(dragged.source, dragged.entries, day);
        setDragged(null);
      },
    },
  };
}
