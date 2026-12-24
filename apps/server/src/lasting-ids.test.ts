import { type AssessmentItem, AssessmentItemSchema, type Spot } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { computeDeterministicCropId } from './pdf/pdfium-service.ts';

/**
 * Ids that are worked out from what they are of, and saved. Another one for the same passage or
 * question doubles the notes on it, and parts its answers from those before. So when one of these
 * fails, do not change what it expects: bring the ids back to what they were.
 */

const passage = (spot: Spot, kind?: 'mark') =>
  computeDeterministicCropId({
    projectId: 'proj_1',
    resourceId: 'res_1',
    sha256: 'a'.repeat(64),
    pageNum: 12,
    spot,
    dpi: 216,
    kind,
  });

it('gives a passage the same id for good', () => {
  const box = { x: 0.1, y: 0.25, width: 0.5, height: 0.04 };
  const onPage: Spot = { in: 'page', bbox: box, boxes: [box] };
  expect(passage(onPage)).toBe('crop_3f31a2c4da6ae8e4510521d0');
  expect(passage(onPage, 'mark')).toBe('mark_3f31a2c4da6ae8e4510521d0');
  expect(passage({ in: 'text', part: 3, start: 120, end: 180 })).toBe(
    'crop_27199efe6720de61c8f07521',
  );
});

it('gives a question the same id for good', () => {
  const db = new FairuzDatabase(':memory:');
  db.db.exec(
    "INSERT INTO projects (id, name, created_at, updated_at) VALUES ('proj_1', '', '', '')",
  );
  const idOf = (item: unknown) =>
    db.questions.keep('proj_1', AssessmentItemSchema.parse(item) satisfies AssessmentItem);
  const choices = ['Paris', 'Lyon', 'Nice'].map((text, i) => ({
    id: 'abc'[i],
    text,
    right: i === 0,
  }));
  expect(idOf({ id: 'q1', kind: 'mcq', prompt: 'The capital of France?', choices })).toBe(
    'qst_f7004a2576f82096c1c857e4',
  );
  const several = choices.map((choice) => ({ ...choice, right: choice.id !== 'c' }));
  expect(idOf({ id: 'q1', kind: 'mcq', prompt: 'On a river?', choices: several })).toBe(
    'qst_9d970e6f0b6b16929438e3d1',
  );
  const words = { kind: 'short_answer', expectedAnswer: 'A coset', rubric: 'Names it.' };
  expect(idOf({ id: 'q1', prompt: 'What is gH?', ...words })).toBe('qst_0892ceced6b3ffcb6ee64936');
  db.close();
});
