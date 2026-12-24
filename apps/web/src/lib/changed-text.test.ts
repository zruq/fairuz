import { expect, it } from 'vite-plus/test';
import { changedText } from './changed-text.ts';

/** Removed words in [ ], added ones in { }. */
const read = (from: string, to: string) =>
  changedText(from, to)
    .map(({ kind, text }) =>
      kind === 'removed' ? `[${text}]` : kind === 'added' ? `{${text}}` : text,
    )
    .join(' ');

it('marks the words that changed, in the sentences they stand in', () => {
  expect(
    read(
      'My son is 12. The test is on 14 January 2027. He loves football.',
      'My son is 12. The test is on 20 January 2027. He loves football.',
    ),
  ).toBe('The test is on [14] {20} January 2027.');
  expect(read('عنده فرض يوم 14 يناير. عمره 12 سنة.', 'عنده فرض يوم 20 يناير. عمره 12 سنة.')).toBe(
    'عنده فرض يوم [14] {20} يناير.',
  );
});

it('has sentences that only went or came as a whole', () => {
  expect(read('', 'For an exam. In May.')).toBe('{For an exam. In May.}');
  expect(read('For an exam. In May. Alone.', 'For an exam. Alone.')).toBe('[In May.]');
  expect(read('One. Three.', 'One. Two. Three.')).toBe('{Two.}');
  expect(read('The same.', 'The  same.')).toBe('');
});

it('does not mix two sentences that have little in common', () => {
  expect(read('He mixes up the verbs.', 'She is through with the book.')).toBe(
    '[He mixes up the verbs.] {She is through with the book.}',
  );
});
