import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, Selection, type EditorState, type Transaction } from '@tiptap/pm/state';
import {
  type Editor,
  InputRule,
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
  mergeAttributes,
} from '@tiptap/react';
import katex from 'katex';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Point } from '../../formula/formula-drawing.tsx';
import { FormulaEditor } from '../../formula/formula-editor.tsx';
import type { Leaving } from '../../formula/formula-source.tsx';

const OPEN_EVENT = 'fairuz-open-formula';

/** On a change that is made while a formula is being written, though undo passes over most of them. */
export const FORMULA_WRITING = 'fairuzFormulaWriting';

/** The formula that is selected as a whole, as after going over it with the arrow keys. */
export function selectedFormula({ selection }: EditorState): ProseMirrorNode | null {
  if (!(selection instanceof NodeSelection)) return null;
  const { name } = selection.node.type;
  return name === 'inlineMath' || name === 'blockMath' ? selection.node : null;
}

/** Enter opens a selected formula. */
function openSelected({ editor }: { editor: Editor }): boolean {
  if (!editor.isEditable || !selectedFormula(editor.state)) return false;
  const dom = editor.view.nodeDOM(editor.state.selection.from);
  const formula = dom instanceof Element ? dom.querySelector('[data-formula]') : null;
  return formula ? !formula.dispatchEvent(new Event(OPEN_EVENT, { cancelable: true })) : false;
}

/** While a formula is edited, what happens in it is not the editor's. */
function stopEvent({ event }: { event: Event }): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('[data-formula-editing]')) return true;
  // A click opens it.
  return Boolean(target?.closest('button')) && !event.type.startsWith('drag');
}

function MathView({ node, selected, editor, getPos }: ReactNodeViewProps) {
  const display = node.type.name === 'blockMath';
  const latex = typeof node.attrs.latex === 'string' ? node.attrs.latex : '';
  const [isEditing, setIsEditing] = useState(!latex.trim());
  const [openedAt, setOpenedAt] = useState<Point | null>(null);
  const placeRef = useRef<HTMLElement | null>(null);
  /** What it was when it was opened. */
  const openedRef = useRef(latex);
  /** The same, or what it was at its last step to undo since then. */
  const beforeRef = useRef(latex);
  const html = useMemo(() => {
    if (!latex.trim() || isEditing) return '';
    try {
      return katex.renderToString(latex, {
        displayMode: display,
        throwOnError: false,
        strict: false,
        output: 'htmlAndMathml',
      });
    } catch {
      // Some mistakes it throws all the same. The source is shown, and opens like any formula.
      return null;
    }
  }, [latex, display, isEditing]);

  function open(point: Point | null) {
    if (!editor.isEditable) return;
    openedRef.current = latex;
    beforeRef.current = latex;
    setOpenedAt(point);
    setIsEditing(true);
  }
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    const place = placeRef.current;
    const onOpen = (e: Event) => {
      e.preventDefault();
      openRef.current(null);
    };
    place?.addEventListener(OPEN_EVENT, onOpen);
    return () => place?.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  /** Where the formula is now; null when it is gone, as after sending the message it was in. */
  function place(): number | null {
    const pos = editor.isDestroyed ? undefined : getPos();
    if (typeof pos !== 'number') return null;
    return editor.state.doc.nodeAt(pos)?.type === node.type ? pos : null;
  }

  function dispatch(tr: Transaction, isStep: boolean) {
    // A step of its own, however soon it comes after the one before.
    if (isStep) closeHistory(tr);
    else tr.setMeta('addToHistory', false);
    editor.view.dispatch(tr.setMeta(FORMULA_WRITING, true));
  }

  const latexAt = (pos: number): string => editor.state.doc.nodeAt(pos)?.attrs.latex ?? '';

  function put(next: string, isStep: boolean) {
    const pos = place();
    if (pos === null || latexAt(pos) === next) return;
    dispatch(editor.state.tr.setNodeAttribute(pos, 'latex', next), isStep);
  }

  /** What is being written is in the text at once, so that it is saved whatever happens next. */
  function write(next: string) {
    put(next, false);
  }

  /** Makes one step to undo of all that was written. A new formula has the one that put it there. */
  function keep(next: string) {
    const before = beforeRef.current;
    if (!next) return;
    beforeRef.current = next;
    const isStep = before !== '' && before !== next;
    if (isStep) put(before, false);
    put(next, isStep);
  }

  function close(leaving: Leaving | null, isDropped = false) {
    setIsEditing(false);
    const pos = place();
    if (pos === null) return;
    const written = () => latexAt(pos) !== '';
    const isGone = isDropped || !written();
    if (isGone) {
      if (!written()) put(beforeRef.current, false);
      const { tr, schema } = editor.state;
      // Its line stays.
      if (display) tr.replaceWith(pos, pos + 1, schema.nodes.paragraph!.create());
      else tr.delete(pos, pos + 1);
      dispatch(tr, written());
    }
    if (leaving) focusText(leaving === 'after' && !isGone ? pos + 1 : pos, leaving);
  }

  /** Puts back what was there. Undo still has what was written, and before that what was there. */
  function cancel() {
    const pos = place();
    if (pos !== null && openedRef.current) {
      keep(latexAt(pos) || beforeRef.current);
      put(openedRef.current, true);
    }
    close('after', !openedRef.current);
  }

  /** Puts the caret back in the text, on this side of `pos`. */
  function focusText(pos: number, leaving: Leaving) {
    if (editor.isDestroyed) return;
    const { doc } = editor.state;
    const at = doc.resolve(Math.min(pos, doc.content.size));
    const selection = Selection.near(at, leaving === 'after' ? 1 : -1);
    editor.view.dispatch(editor.state.tr.setSelection(selection).scrollIntoView());
    editor.view.focus();
  }

  return (
    <NodeViewWrapper
      as={display ? 'div' : 'span'}
      ref={placeRef}
      data-formula=""
      dir="ltr"
      contentEditable={false}
      className={display ? 'formula-block' : 'fairuz-math-inline'}
    >
      {isEditing ? (
        <FormulaEditor
          latex={latex}
          display={display}
          openedAt={openedAt}
          onWrite={write}
          onKeep={keep}
          onClose={close}
          onCancel={cancel}
        />
      ) : (
        <button
          type="button"
          data-words=""
          // The caret goes to where the formula was clicked; the keyboard has no such place.
          onClick={(e) => open(e.detail > 0 ? { x: e.clientX, y: e.clientY } : null)}
          data-selected={selected || undefined}
          className={`formula-closed ${display ? 'fairuz-math-display' : ''}`}
        >
          {html === null ? (
            <code>{latex}</code>
          ) : (
            <span dangerouslySetInnerHTML={{ __html: html }} />
          )}
        </button>
      )}
    </NodeViewWrapper>
  );
}

const latexAttribute = {
  latex: {
    default: '',
    parseHTML: (el: HTMLElement) => el.getAttribute('data-latex') ?? '',
    renderHTML: (attrs: Record<string, string>) => ({ 'data-latex': attrs.latex ?? '' }),
  },
};

export const InlineMath = Node.create({
  name: 'inlineMath',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return latexAttribute;
  },

  parseHTML() {
    return [{ tag: 'span[data-inline-math]' }];
  },

  // With its source, for programs without formulas that it is copied to.
  renderHTML({ node, HTMLAttributes }) {
    const attributes = mergeAttributes(HTMLAttributes, { 'data-inline-math': 'true' });
    return ['span', attributes, `$${node.attrs.latex}$`];
  },

  renderText({ node }) {
    return `$${node.attrs.latex}$`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathView, { stopEvent });
  },

  addKeyboardShortcuts() {
    return { Enter: openSelected };
  },

  addInputRules() {
    return [
      new InputRule({
        // Typing `$x^2$` turns into an inline math node.
        find: /(?:^|[^$\\])\$([^$\n]+?)\$$/,
        handler: ({ state, range, match }) => {
          const latex = (match[1] ?? '').trim();
          if (!latex) return;
          const full = match[0] ?? '';
          const offset = full.startsWith('$') ? 0 : 1;
          const from = range.from + offset;
          const node = this.type.create({ latex });
          state.tr.replaceWith(from, range.to, node);
        },
      }),
    ];
  },
});

export const BlockMath = Node.create({
  name: 'blockMath',
  group: 'block',
  atom: true,

  addAttributes() {
    return latexAttribute;
  },

  parseHTML() {
    return [{ tag: 'div[data-block-math]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const attributes = mergeAttributes(HTMLAttributes, { 'data-block-math': 'true' });
    return ['div', attributes, `$$${node.attrs.latex}$$`];
  },

  renderText({ node }) {
    return `$$${node.attrs.latex}$$`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathView, { stopEvent });
  },

  addKeyboardShortcuts() {
    return { Enter: openSelected };
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^\$\$\s$/,
        handler: ({ state, range }) => {
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex: '' }));
        },
      }),
    ];
  },
});
