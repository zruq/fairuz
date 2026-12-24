import type { InkStroke } from '@fairuz/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { letterOf } from '../../lib/shortcuts.ts';
import type { FileInk } from '../../state/ink.ts';
import { Hands } from './hands.ts';

/** Strokes as they were before something was done, and as they are after it. */
interface Step {
  before: readonly InkStroke[];
  after: readonly InkStroke[];
  /** Drawings of the tutor that it took off. */
  drawings?: readonly string[];
}

export interface Pen {
  isOn: boolean;
  turnOn: () => void;
  putAway: () => void;
  tool: 'pen' | 'eraser';
  setTool: (tool: 'pen' | 'eraser') => void;
  /** With `tidied`, the first Undo gives back the stroke as the hand drew it. */
  draw: (stroke: InkStroke, tidied?: InkStroke) => void;
  /** `drawings`: those of the tutor, by their ids. */
  erase: (strokes: readonly InkStroke[], drawings?: readonly string[]) => void;
  undo: (() => void) | null;
  redo: (() => void) | null;
  /** What touches the pages of this reader. */
  hands: Hands;
  /** Whether it draws on dark text, where the inks have other tones. */
  onDark: boolean;
}

/** Takes drawings of the tutor off, or brings them back. */
export type ChangeDrawings = (ids: readonly string[], to: 'kept' | 'removed') => void;

/** The pen of one reader. Undo goes back to when it was turned on. */
export function usePen(ink: FileInk, onDark = false, changeDrawings?: ChangeDrawings): Pen {
  const [isOn, setIsOn] = useState(false);
  const [tool, setTool] = useState<Pen['tool']>('pen');
  const [past, setPast] = useState<readonly Step[]>([]);
  const [future, setFuture] = useState<readonly Step[]>([]);
  const [hands] = useState(() => new Hands());
  const latest = useRef(ink);
  latest.current = ink;
  const latestDrawings = useRef(changeDrawings);
  latestDrawings.current = changeDrawings;

  const turnOn = useCallback(() => {
    hands.clear();
    setIsOn(true);
    setTool('pen');
    setPast([]);
    setFuture([]);
  }, [hands]);
  const putAway = useCallback(() => setIsOn(false), []);

  const go = useCallback((from: readonly InkStroke[], to: readonly InkStroke[]) => {
    if (from.length === 0 && to.length === 0) return;
    const { onPage, change } = latest.current;
    const stays = new Set(to.map(({ id }) => id));
    const was = new Set(from.map(({ id }) => id));
    change({
      remove: from.filter(({ id }) => !stays.has(id)).map(({ id }) => id),
      // One that only changes its shape is left alone once another window has erased it.
      add: to.filter(
        ({ id, pageNum }) => !was.has(id) || onPage(pageNum).some((stroke) => stroke.id === id),
      ),
    });
  }, []);
  const take = useCallback((...steps: Step[]) => {
    setPast((all) => [...all, ...steps]);
    setFuture([]);
  }, []);

  const draw = useCallback(
    (stroke: InkStroke, tidied?: InkStroke) => {
      latest.current.change({ add: [tidied ?? stroke] });
      const drawn: Step = { before: [], after: [stroke] };
      take(drawn, ...(tidied ? [{ before: [stroke], after: [tidied] }] : []));
    },
    [take],
  );
  const erase = useCallback(
    (strokes: readonly InkStroke[], drawings: readonly string[] = []) => {
      if (strokes.length === 0 && drawings.length === 0) return;
      if (strokes.length > 0) latest.current.change({ remove: strokes.map(({ id }) => id) });
      if (drawings.length > 0) latestDrawings.current?.(drawings, 'removed');
      take({ before: strokes, after: [], drawings });
    },
    [take],
  );

  const undo = useMemo(() => {
    const last = past.at(-1);
    if (!last) return null;
    return () => {
      go(last.after, last.before);
      if (last.drawings?.length) latestDrawings.current?.(last.drawings, 'kept');
      setPast(past.slice(0, -1));
      setFuture([last, ...future]);
    };
  }, [past, future, go]);
  const redo = useMemo(() => {
    const [next, ...others] = future;
    if (!next) return null;
    return () => {
      go(next.before, next.after);
      if (next.drawings?.length) latestDrawings.current?.(next.drawings, 'removed');
      setPast([...past, next]);
      setFuture(others);
    };
  }, [past, future, go]);

  const keys = useRef({ undo, redo });
  keys.current = { undo, redo };
  useEffect(() => {
    if (!isOn) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || !(e.ctrlKey || e.metaKey)) return;
      const target = e.target instanceof Element ? e.target : null;
      // What is being written has an Undo of its own.
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      const letter = letterOf(e);
      if (letter !== 'z' && letter !== 'y') return;
      e.preventDefault();
      if (letter === 'z' && !e.shiftKey) keys.current.undo?.();
      else keys.current.redo?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOn]);

  return useMemo(
    () => ({ isOn, turnOn, putAway, tool, setTool, draw, erase, undo, redo, hands, onDark }),
    [isOn, turnOn, putAway, tool, draw, erase, undo, redo, hands, onDark],
  );
}
