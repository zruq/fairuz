import { t as tNow } from '@lingui/core/macro';
import { lineKey, type WorkMark, serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { type Editor, Extension, type JSONContent } from '@tiptap/react';

/** A line of the note, by the words its Markdown has. `pos` is where it starts. */
interface Line {
  pos: number;
  key: string;
}

const keyOf = (content: JSONContent[]): string =>
  lineKey(
    serializeProseMirrorToMarkdown({ type: 'doc', content: [{ type: 'paragraph', content }] }),
  );

/** The lines of a block of text; a line break in it starts another one. */
function linesIn(block: ProseMirrorNode, start: number): Line[] {
  const lines: { pos: number; content: JSONContent[] }[] = [{ pos: start, content: [] }];
  block.forEach((child, offset) => {
    const pos = start + offset;
    if (child.type.name === 'hardBreak') {
      lines.push({ pos: pos + child.nodeSize, content: [] });
      return;
    }
    if (!child.isText || !child.text) {
      lines.at(-1)?.content.push(child.toJSON() as JSONContent);
      return;
    }
    let at = pos;
    for (const [i, text] of child.text.split('\n').entries()) {
      if (i > 0) lines.push({ pos: at, content: [] });
      if (text) lines.at(-1)?.content.push({ ...(child.toJSON() as JSONContent), text });
      at += text.length + 1;
    }
  });
  return lines.map(({ pos, content }) => ({ pos, key: keyOf(content) }));
}

function linesOf(doc: ProseMirrorNode): Line[] {
  const lines: Line[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'tableRow') {
      const cells: string[] = [];
      let text: number | null = null;
      node.descendants((child, offset) => {
        if (text === null && child.isTextblock) text = pos + 1 + offset + 1;
        return text === null;
      });
      node.forEach((cell) => {
        cells.push(serializeProseMirrorToMarkdown({ type: 'doc', content: cell.toJSON().content }));
      });
      // In its first cell, before the text there is.
      lines.push({ pos: text ?? pos + 2, key: lineKey(`| ${cells.join(' | ')} |`) });
      return false;
    }
    if (node.type.name === 'blockMath') {
      lines.push({ pos, key: lineKey(String(node.attrs.latex ?? '')) });
      return false;
    }
    if (!node.isTextblock) return true;
    lines.push(...linesIn(node, pos + 1));
    return false;
  });
  return lines.filter((line) => line.key !== '');
}

/** Where each mark goes: beside the first line with its words that has none yet. */
export function placeMarks(
  doc: ProseMirrorNode,
  marks: readonly WorkMark[],
): { pos: number; mark: WorkMark }[] {
  const left = linesOf(doc);
  return marks.flatMap((mark) => {
    const key = lineKey(mark.line);
    const at = left.findIndex((line) => line.key === key);
    const [line] = at < 0 ? [] : left.splice(at, 1);
    return line ? [{ pos: line.pos, mark }] : [];
  });
}

const TICK = 'M4 21 C 8 25, 11 29, 14 33 C 19 21, 27 10, 40 3';
const RING =
  'M25 5 C 12 3, 5 12, 6 21 C 7 32, 17 37, 27 35 C 37 32, 40 21, 35 12 C 31 5, 22 4, 15 8';
const SVG = 'http://www.w3.org/2000/svg';

function drawMark({ ok }: WorkMark, delay: number | null): HTMLElement {
  const span = document.createElement('span');
  span.className = 'plan-mark';
  span.setAttribute('role', 'img');
  const label = ok
    ? tNow({ message: 'Right', comment: 'The tutor’s mark beside a line of a note' })
    : tNow({ message: 'Look at this again', comment: 'The tutor’s mark beside a line of a note' });
  span.setAttribute('aria-label', label);
  span.title = label;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 44 40');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ok ? TICK : RING);
  path.setAttribute('pathLength', '1');
  path.setAttribute('stroke-width', '4.5');
  path.setAttribute('class', `fairuz-ink-stroke ${delay === null ? '' : 'fairuz-ink-draw'}`);
  if (delay !== null) path.style.setProperty('--ink-delay', `${delay}ms`);
  svg.append(path);
  span.append(svg);
  return span;
}

interface MarksState {
  marks: readonly WorkMark[];
  /** They came while the note was open, so the learner sees them being written. */
  isNew: boolean;
}

const key = new PluginKey<MarksState>('workMarks');
const NONE: readonly WorkMark[] = [];
const DELAY_MS = 120;

/** The tutor’s marks beside the lines of a note. They are not part of the note. */
export const WorkMarks = Extension.create({
  name: 'workMarks',
  addProseMirrorPlugins() {
    return [
      new Plugin<MarksState>({
        key,
        state: {
          init: () => ({ marks: NONE, isNew: false }),
          apply: (tr, state) => (tr.getMeta(key) as MarksState | undefined) ?? state,
        },
        props: {
          decorations: (state) => {
            const { marks, isNew } = key.getState(state) ?? { marks: NONE, isNew: false };
            if (marks.length === 0) return null;
            return DecorationSet.create(
              state.doc,
              placeMarks(state.doc, marks).map(({ pos, mark }) => {
                // The same one stays as it is while the learner writes, also when another goes.
                const i = marks.indexOf(mark);
                return Decoration.widget(pos, () => drawMark(mark, isNew ? i * DELAY_MS : null), {
                  side: -1,
                  ignoreSelection: true,
                  key: `${mark.ok} ${mark.line} ${i}`,
                });
              }),
            );
          },
        },
      }),
    ];
  },
});

export function setWorkMarks(editor: Editor, marks: readonly WorkMark[], isNew: boolean): void {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(key, { marks, isNew } satisfies MarksState));
}
