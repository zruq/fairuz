import { useLingui } from '@lingui/react/macro';
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Floating } from './floating.tsx';
import './formula.css';
import { FormulaDrawing, type Point } from './formula-drawing.tsx';
import { FormulaSource, type FormulaSourceHandle, type Leaving } from './formula-source.tsx';
import { commandBefore, type Selected } from './latex-edit.ts';
import { finishedLatex, readLatex } from './latex-reading.ts';
import { rowsOnLines } from './latex-source.ts';

/**
 * A formula while it is edited: drawn where it stands, with its source under it. In a sentence the
 * source floats, so that the text around stays as it is.
 */
export function FormulaEditor({
  latex,
  display,
  openedAt,
  onWrite,
  onKeep,
  onClose,
  onCancel,
}: {
  /** As it was when it was opened: what is written comes back here too. */
  latex: string;
  /** On a line of its own. */
  display: boolean;
  /** The click that opened it. */
  openedAt: Point | null;
  /** At every change, with what was missing filled in. */
  onWrite: (latex: string) => void;
  /** Something else is next: this is what it is now. */
  onKeep: (latex: string) => void;
  /** `leaving` is null when the focus went somewhere else already. */
  onClose: (leaving: Leaving | null) => void;
  onCancel: () => void;
}) {
  const { t } = useLingui();
  const [first] = useState(() => ({ latex, source: display ? latex : rowsOnLines(latex) }));
  const [draft, setDraft] = useState(first.source);
  /** Where a `\` was typed that has no name yet: only as long as the caret is right behind it. */
  const [slash, setSlash] = useState<number | null>(null);
  const end = first.source.length;
  const [selected, setSelected] = useState<Selected>({ start: end, end });
  const rootRef = useRef<HTMLSpanElement>(null);
  const sourceRef = useRef<FormulaSourceHandle>(null);
  // Done or cancelled: the focus that goes with it must not end it a second time.
  const isOverRef = useRef(false);
  /** The click that opened it has put the caret somewhere. */
  const isPlacedRef = useRef(false);
  const isPressedRef = useRef(false);
  const hasLeftRef = useRef(false);
  const keptRef = useRef(draft);
  const written = useMemo(() => ({ latex: draft, slash }), [draft, slash]);
  const toRead = useDeferredValue(written);
  const reading = useMemo(() => readLatex(toRead.latex, display, toRead.slash), [toRead, display]);
  const anchor = `--formula${useId().replace(/[^\w-]/g, '')}`;

  useEffect(() => {
    isOverRef.current = false;
    rootRef.current?.scrollIntoView({ block: 'nearest' });
    if (!isPlacedRef.current) sourceRef.current?.select({ start: end, end });
    // Only as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSelect = useCallback((next: Selected) => {
    setSelected((now) => (now.start === next.start && now.end === next.end ? now : next));
    setSlash((at) => (at === next.start && at === next.end ? at : null));
  }, []);
  const selectInSource = useCallback((next: Selected) => {
    isPlacedRef.current = true;
    sourceRef.current?.select(next);
  }, []);

  /** Opened and left alone, it stays exactly what it was. */
  const finished = (source: string) =>
    source === first.source ? first.latex : finishedLatex(source, display);

  function write(next: string, caret: number) {
    setDraft(next);
    setSlash(commandBefore(next, caret)?.name === '\\' ? caret : null);
    onWrite(finished(next));
  }

  function close(leaving: Leaving | null) {
    if (isOverRef.current) return;
    isOverRef.current = true;
    onClose(leaving);
  }

  function keep() {
    if (keptRef.current === draft) return;
    keptRef.current = draft;
    onKeep(finished(draft));
  }

  function finish(leaving: Leaving) {
    keep();
    close(leaving);
  }

  function cancel() {
    isOverRef.current = true;
    onCancel();
  }

  /** The focus went elsewhere. */
  function leave() {
    if (isOverRef.current) return;
    keep();
    // What is being clicked must not move away before the click is over.
    if (isPressedRef.current) hasLeftRef.current = true;
    else close(null);
  }

  const latestRef = useRef({ keep, close });
  latestRef.current = { keep, close };
  useEffect(() => {
    let timer: number | undefined;
    const press = (e: PointerEvent) => {
      isPressedRef.current = e.button === 0;
      // An undo button takes back what was written here, and not what was done before.
      if (!rootRef.current?.contains(e.target as Node)) latestRef.current.keep();
    };
    const release = () => {
      isPressedRef.current = false;
      // The click itself comes right after this.
      if (hasLeftRef.current) timer = window.setTimeout(() => latestRef.current.close(null));
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
  }, []);

  const source = (
    <FormulaSource
      ref={sourceRef}
      value={draft}
      slash={slash}
      selected={selected}
      problem={toRead === written ? reading.problem : null}
      label={display ? t`Block LaTeX equation` : t`Inline LaTeX equation`}
      placeholder={display ? '\\int_0^1 x\\,dx = \\frac{1}{2}' : 'x^2'}
      onChange={write}
      onSelect={onSelect}
      onDone={finish}
      onCancel={cancel}
    />
  );

  return (
    <span
      ref={rootRef}
      data-formula-editing=""
      data-display={display || undefined}
      className="formula-editor"
      // The source keeps the focus, whatever else is clicked in here.
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
      }}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        // In another window there may be LaTeX to copy.
        if (document.hasFocus()) leave();
      }}
    >
      <span
        className={display ? 'fairuz-math-display formula-place' : 'formula-place'}
        style={{ anchorName: anchor }}
      >
        <FormulaDrawing
          reading={reading}
          selected={selected}
          display={display}
          openedAt={openedAt}
          onSelect={selectInSource}
        />
      </span>
      {display ? (
        source
      ) : (
        <Floating anchor={anchor} className="formula-sheet">
          {source}
        </Floating>
      )}
    </span>
  );
}
