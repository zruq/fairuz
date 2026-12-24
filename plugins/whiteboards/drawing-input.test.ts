import { describe, expect, it } from 'vite-plus/test';
import {
  DRAWING_MAX_ELEMENTS,
  DrawInputSchema,
  SkeletonElementSchema,
  SkeletonListSchema,
} from './drawing-input';

describe('what the tutor may draw', () => {
  it('accepts shapes, text, arrows and lines, normalizing type aliases and dropping unknown keys', () => {
    const list = SkeletonListSchema.parse([
      { type: 'Rect', id: 'a', x: 0, y: 0, label: { text: 'Prior' }, onClick: 'alert(1)' },
      { type: 'circle', id: 'b', x: 200, y: 0, width: 80, height: 80, backgroundColor: '#a5d8ff' },
      { type: 'text', x: 0, y: 120, text: 'P(A|B)', fontSize: 20 },
      { type: 'arrow', start: { id: 'a' }, end: { id: 'b' }, label: { text: 'update' } },
      {
        type: 'line',
        x: 0,
        y: 200,
        points: [
          [0, 0],
          [100, 0],
          [100, 50],
        ],
        strokeStyle: 'dashed',
      },
    ]);
    expect(list.map((el) => el.type)).toEqual(['rectangle', 'ellipse', 'text', 'arrow', 'line']);
    expect(list[0]).not.toHaveProperty('onClick');
    expect(list[3]).toMatchObject({ x: 0, y: 0 });
  });

  it('rejects unknown types, bad colours and out-of-range numbers', () => {
    expect(SkeletonElementSchema.safeParse({ type: 'image', x: 0, y: 0 }).success).toBe(false);
    expect(
      SkeletonElementSchema.safeParse({
        type: 'rectangle',
        x: 0,
        y: 0,
        strokeColor: 'rgb(0,0,0); background:url(x)',
      }).success,
    ).toBe(false);
    expect(SkeletonElementSchema.safeParse({ type: 'rectangle', x: Infinity, y: 0 }).success).toBe(
      false,
    );
    expect(SkeletonElementSchema.safeParse({ type: 'text', x: 0, y: 0, text: '  ' }).success).toBe(
      false,
    );
  });

  it('bounds the list and checks ids and bindings across it', () => {
    const tooMany = Array.from({ length: DRAWING_MAX_ELEMENTS + 1 }, () => ({
      type: 'rectangle',
      x: 0,
      y: 0,
    }));
    expect(SkeletonListSchema.safeParse(tooMany).success).toBe(false);
    expect(SkeletonListSchema.safeParse([]).success).toBe(false);
    const dangling = SkeletonListSchema.safeParse([
      { type: 'rectangle', id: 'a', x: 0, y: 0 },
      { type: 'arrow', start: { id: 'a' }, end: { id: 'learner-element' } },
    ]);
    expect(dangling.success).toBe(false);
    const arrowToArrow = SkeletonListSchema.safeParse([
      { type: 'arrow', id: 'x', x: 0, y: 0 },
      { type: 'arrow', start: { id: 'x' }, x: 0, y: 0 },
    ]);
    expect(arrowToArrow.success).toBe(false);
  });
});

describe('what `whiteboards_draw` takes', () => {
  it('takes exactly one of elements or mermaid', () => {
    expect(DrawInputSchema.safeParse({ boardTitle: 'x' }).success).toBe(false);
    expect(
      DrawInputSchema.safeParse({
        mermaid: 'graph TD; A-->B',
        elements: [{ type: 'text', x: 0, y: 0, text: 'x' }],
      }).success,
    ).toBe(false);
    const mermaid = DrawInputSchema.parse({
      boardTitle: 'Bayes',
      mermaid: ' flowchart TD\n  A --> B ',
    });
    expect(mermaid.mermaid).toBe('flowchart TD\n  A --> B');
    const stringified = DrawInputSchema.parse({
      elements: JSON.stringify([{ type: 'text', x: 0, y: 0, text: 'x' }]),
    });
    expect(stringified.elements).toHaveLength(1);
  });

  it('draws in a note or on a board, not both', () => {
    expect(
      DrawInputSchema.parse({
        mermaid: 'flowchart TD\n  A --> B',
        inNote: { noteTitle: 'Lecture 1', caption: 'Flow' },
      }).inNote,
    ).toEqual({ noteTitle: 'Lecture 1', caption: 'Flow' });
    expect(
      DrawInputSchema.safeParse({
        mermaid: 'flowchart TD\n  A --> B',
        inNote: {},
      }).success,
    ).toBe(false);
    expect(
      DrawInputSchema.safeParse({
        mermaid: 'flowchart TD\n  A --> B',
        boardTitle: 'Board',
        inNote: { notePageId: 'np_1' },
      }).success,
    ).toBe(false);
  });

  it('replaces a drawing on a board that is there, not in a new sketch', () => {
    const mermaid = 'flowchart TD\n  A --> B';
    const replaces = 'tutor_1';
    expect(DrawInputSchema.parse({ mermaid, itemId: 'pi_1', replaces }).replaces).toBe(replaces);
    expect(
      DrawInputSchema.safeParse({ mermaid, inNote: { noteTitle: 'Lecture 1' }, replaces }).success,
    ).toBe(false);
  });
});
