import { expect, it } from 'vite-plus/test';
import { asHandedIn, partsOfAnswer, picturesInAnswer, withSketchPicture } from './answer-text.ts';

const ANSWER =
  'First:\n\n![sketch](fairuz-drawing:drw_1#sk_1)\n\nthen\n\n![image](fairuz-drawing:drw_2)\n\n![sketch](fairuz-drawing:#sk_2)';

it('finds the words and the pictures of an answer in their order', () => {
  expect(picturesInAnswer(ANSWER)).toEqual([
    { drawingId: 'drw_1', sketchId: 'sk_1', isSketch: true },
    { drawingId: 'drw_2', sketchId: null, isSketch: false },
    { drawingId: null, sketchId: 'sk_2', isSketch: true },
  ]);
  const words = partsOfAnswer(ANSWER).map((part) => (typeof part === 'string' ? part.trim() : 0));
  expect(words).toEqual(['First:', 0, 'then', 0, 0]);
  expect(partsOfAnswer(' ')).toEqual([]);
});

it('gives one sketch another picture, or takes it out', () => {
  expect(withSketchPicture(ANSWER, 'sk_2', 'drw_9')).toBe(
    ANSWER.replace('drawing:#sk_2', 'drawing:drw_9#sk_2'),
  );
  expect(withSketchPicture(ANSWER, 'sk_1', null)).toBe(
    'First:\n\nthen\n\n![image](fairuz-drawing:drw_2)\n\n![sketch](fairuz-drawing:#sk_2)',
  );
  expect(withSketchPicture('![sketch](fairuz-drawing:#sk_1)\n\nWords', 'sk_1', null)).toBe('Words');
  expect(withSketchPicture('Words\n\n![sketch](fairuz-drawing:#sk_1)', 'sk_1', null)).toBe('Words');
  // The empty lines of code stay.
  const code = '```\ndef a(): pass\n\n\ndef b(): pass\n```';
  const withCode = `${code}\n\n![sketch](fairuz-drawing:#sk_1)\n\nSo.`;
  expect(withSketchPicture(withCode, 'sk_1', null)).toBe(`${code}\n\nSo.`);
  expect(withSketchPicture(withCode, 'sk_1', 'drw_1')).toBe(
    `${code}\n\n![sketch](fairuz-drawing:drw_1#sk_1)\n\nSo.`,
  );
});

it('keeps only pictures that are there once it is handed in', () => {
  expect(asHandedIn(ANSWER)).toBe(
    'First:\n\n![sketch](fairuz-drawing:drw_1)\n\nthen\n\n![image](fairuz-drawing:drw_2)',
  );
  expect(asHandedIn('![sketch](fairuz-drawing:#sk_1)')).toBe('');
  expect(asHandedIn(' As it was \n')).toBe('As it was');
});
