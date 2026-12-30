import { expect, it, vi } from 'vite-plus/test';
import { drawnMermaid, mermaidSvg } from './mermaid-svg.ts';

const { render } = vi.hoisted(() => ({
  render: vi.fn(async (id: string, source: string) => {
    if (source === 'wrong') throw new Error('Parse error');
    return { svg: `<svg id="${id}"><style>#${id} g {}</style>${source}</svg>` };
  }),
}));
vi.mock('mermaid', () => ({ default: { initialize: () => {}, render } }));

it('has a diagram again without drawing it, under the name of its new place', async () => {
  expect(drawnMermaid('one', 'A-->B')).toBeNull();
  await mermaidSvg('one', 'A-->B');
  const again = '<svg id="two"><style>#two g {}</style>A-->B</svg>';
  expect(drawnMermaid('two', 'A-->B')).toBe(again);
  expect(await mermaidSvg('two', 'A-->B')).toBe(again);
  expect(drawnMermaid('two', 'A-->C')).toBeNull();
  expect(render).toHaveBeenCalledTimes(1);
});

it('tries one again that could not be drawn, and keeps no more than a hundred', async () => {
  for (const _ of [1, 2]) await expect(mermaidSvg('x', 'wrong')).rejects.toThrow('Parse error');
  for (let i = 0; i < 100; i++) await mermaidSvg('x', `new ${i}`);
  expect([drawnMermaid('x', 'A-->B'), drawnMermaid('x', 'new 0')]).toEqual([
    null,
    expect.stringContaining('new 0'),
  ]);
});
