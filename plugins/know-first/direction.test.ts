import { describe, expect, it } from 'vite-plus/test';
import { directionOf } from './direction';
import { ListSchema } from './list';

const directionWith = (need: object) =>
  directionOf(
    ListSchema.parse({
      book: { title: 'The Prince' },
      parts: [{ title: 'The Fundamental Group', needs: [need] }],
    }),
  );

describe('the way it runs', () => {
  it('goes by the words of the tutor, not by the title of the book', () => {
    expect(directionWith({ name: 'الزمر', uses: 'الزمر الجزئية وزمر القسمة $G/N$' })).toBe('rtl');
    expect(directionWith({ name: 'Groups', uses: 'Quotient groups' })).toBe('ltr');
  });

  it('is not turned round by a word that is named', () => {
    const uses = 'What Ibn Khaldun means by عصبية, the feeling that holds a group together';
    expect(directionWith({ name: 'Group feeling', uses })).toBe('ltr');
  });
});
