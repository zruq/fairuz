import { expect, it } from 'vite-plus/test';
import { sentencesAround } from './sentences.ts';

const around = (text: string, passage: string) => {
  const start = text.indexOf(passage);
  return sentencesAround(text, start, start + passage.length);
};

it.each([
  ['The cell is small. It has a wall. It divides.', 'wall', 'It has a wall.'],
  // As much of both as the passage touches.
  [
    'The cell is small. It has a wall. It divides.',
    'small. It',
    'The cell is small. It has a wall.',
  ],
  ['See Fig. 3 for the wall of 0.5 mm. It divides.', 'wall', 'See Fig. 3 for the wall of 0.5 mm.'],
  ['الخلية صغيرة. لها جدار؟ وهي تنقسم.', 'جدار', 'لها جدار؟'],
  ['细胞很小。它有细胞壁。它会分裂。', '壁', '它有细胞壁。'],
  // Another paragraph is another sentence, also without a full stop.
  ['The cell\nIt has a wall and', 'wall', 'It has a wall and'],
])('gives the sentences of “%s” around “%s”', (text, passage, sentences) => {
  expect(around(text, passage)).toBe(sentences);
});

it('gives no whole page without sentences, and cuts no word', () => {
  const page = `${'before '.repeat(400)}wall ${'after '.repeat(400)}`;
  const found = around(page, 'wall');
  expect(found).toMatch(/^before .* wall .* after$/);
  expect(found.length).toBeLessThan(2_100);
});
