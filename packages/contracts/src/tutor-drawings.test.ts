import { describe, expect, it } from 'vite-plus/test';
import {
  DrawItemInputSchema,
  DrawOnPageToolInputSchema,
  drawnInResult,
  inCircle,
  outOfCircle,
  wordsOfDrawing,
} from './tutor-drawings.ts';
import { stepTargetFor } from './tools.ts';

describe('what the tutor says to draw', () => {
  it('takes places by words, by pixels, and a picture by its number', () => {
    const read = (on: unknown) => {
      const item = DrawItemInputSchema.parse({ draw: 'ring', on });
      return 'on' in item ? item.on : null;
    };
    expect(read({ firstWords: 'Call me', lastWords: 'Ishmael' })).toEqual({
      firstWords: 'Call me',
      lastWords: 'Ishmael',
    });
    expect(read({ box: [10, 20, 30, 40] })).toEqual({ box: [10, 20, 30, 40] });
    expect(read({ point: ['10', 20.5] })).toEqual({ point: [10, 20.5] });
    expect(read({ picture: 3 })).toEqual({ picture: 3 });
  });

  it('forgives what models get wrong', () => {
    const item = DrawItemInputSchema.parse(
      JSON.stringify({
        draw: 'arrow',
        on: null,
        from: '',
        to: '{"firstWords":"", "box":"[1,2,3,4]"}',
        label: ' ',
        side: 'nowhere',
        number: 0,
        bend: 4,
      }),
    );
    expect(item).toEqual({ draw: 'arrow', to: { box: [1, 2, 3, 4] }, bend: 0.6 });
    // Words are exact, so they count.
    const both = DrawItemInputSchema.parse({
      draw: 'ring',
      on: { firstWords: 'a', box: [1, 2, 3, 4] },
    });
    expect(both).toMatchObject({ on: { firstWords: 'a' } });
    const curve = DrawItemInputSchema.parse({
      draw: 'curve',
      through: [[1, 2], { point: [3, 4] }],
    });
    expect(curve).toMatchObject({ through: [{ point: [1, 2] }, { point: [3, 4] }] });
  });

  it('refuses a label that is a text', () => {
    const { success } = DrawItemInputSchema.safeParse({
      draw: 'ring',
      on: { box: [1, 2, 3, 4] },
      label: 'a'.repeat(61),
    });
    expect(success).toBe(false);
  });

  it('reads the call when its items make no sense, to say so of each', () => {
    const call = { resourceId: 'r', pageNum: '4', items: '[{"draw":"circle"}]', asked: 'true' };
    expect(DrawOnPageToolInputSchema.parse(call)).toMatchObject({ pageNum: 4, asked: true });
  });
});

it('says which words are on the page, or which it is on', () => {
  const place = { in: 'page', box: { x: 0, y: 0, width: 0.1, height: 0.1 } } as const;
  const words = {
    in: 'words',
    spot: { in: 'text', part: 0, start: 0, end: 4 },
    text: 'Call',
  } as const;
  expect(
    wordsOfDrawing({
      items: [
        { kind: 'ring', on: place, label: 'Nucleus' },
        { kind: 'underline', on: words },
      ],
    }),
  ).toEqual(['Nucleus']);
  expect(wordsOfDrawing({ items: [{ kind: 'underline', on: words }] })).toEqual(['Call']);
});

it('says in a step what was drawn, and opens it there', () => {
  const drew = { resourceId: 'r', pageNum: 4, drawingId: 'd', numbers: [1] };
  expect(drawnInResult('draw_on_page', { drew })).toEqual({ drew });
  expect(drawnInResult('draw_on_page', { notDrawn: [] })).toEqual({});
  expect(drawnInResult('mark_passages', { drew })).toEqual({});
  expect(stepTargetFor('draw_on_page', { resourceId: 'r', pageNum: 4 }, { drew })).toEqual({
    kind: 'pdf',
    id: 'r',
    page: 4,
    drawing: 'd',
  });
});

it('writes numbers in circles', () => {
  expect([1, 9].map(inCircle)).toEqual(['①', '⑨']);
  expect(outOfCircle('③')).toBe(3);
});
