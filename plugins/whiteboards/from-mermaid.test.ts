// @vitest-environment jsdom
import type { Arrowhead } from '@excalidraw/excalidraw/element/types';
import { parseMermaidToExcalidraw } from '@excalidraw/mermaid-to-excalidraw';
import { expect, it } from 'vite-plus/test';

/** What the tutor is told that it gets as shapes. */
const DIAGRAMS = {
  flowchart: `flowchart LR
    subgraph S[The cell]
      A[Nucleus] --> B[Ribosome]
    end
    B --> C[Wall]
    B --o D[Out]
    B --x E[Not]`,
  sequenceDiagram: `sequenceDiagram
    Cell->>Wall: presses
    Wall-->>Cell: holds`,
  classDiagram: `classDiagram
    Animal <|-- Dog
    Animal : +int age
    Dog *-- Leg
    Dog o-- Toy
    Dog ..> Food
    Dog ..|> Pet`,
  stateDiagram: `stateDiagram-v2
    [*] --> Still
    Still --> Moving : push`,
  erDiagram: `erDiagram
    BOOK ||--o{ PAGE : has
    BOOK ||--|{ CHAPTER : has`,
};
/** All that Excalidraw can draw. For any other it draws a plain arrow, and says nothing. */
const KNOWN = {
  arrow: true,
  bar: true,
  dot: true,
  circle: true,
  circle_outline: true,
  triangle: true,
  triangle_outline: true,
  diamond: true,
  diamond_outline: true,
  crowfoot_one: true,
  crowfoot_many: true,
  crowfoot_one_or_many: true,
} satisfies Record<Arrowhead, true>;

interface Shape {
  type: string;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
}
const shapesOf = async (diagram: string) =>
  (await parseMermaidToExcalidraw(diagram)).elements as unknown as Shape[];
const ends = (shapes: Shape[]) =>
  shapes
    .filter(({ type }) => type === 'arrow')
    .map(({ startArrowhead, endArrowhead }) => [startArrowhead ?? null, endArrowhead ?? null]);

it.each(Object.entries(DIAGRAMS))(
  'a %s becomes shapes, with ends that are known',
  async (_, diagram) => {
    const shapes = await shapesOf(diagram);
    expect(shapes.map(({ type }) => type)).not.toContain('image');
    const used = ends(shapes);
    expect(used.length).toBeGreaterThan(0);
    expect(used.flat().filter((end) => end !== null && !Object.hasOwn(KNOWN, end))).toEqual([]);
  },
);

it('one to many stays one to many', async () => {
  expect(ends(await shapesOf(DIAGRAMS.erDiagram))).toEqual([
    ['crowfoot_one', 'crowfoot_many'],
    ['crowfoot_one', 'crowfoot_one_or_many'],
  ]);
});
