import { describe, expect, it } from 'vite-plus/test';
import { type List, ListSchema, withKnown } from './list';
import { marginNotesOf, noteId, remindedOf } from './margin-notes';

const listOf = (parts: object[], more: object = {}): List =>
  ListSchema.parse({ book: { title: 'The Prince' }, resourceId: 'res_1', parts, ...more });
const said = (list: List) =>
  marginNotesOf(list).map(({ page, place, text }) => [page, place, text]);

const BORGIA = {
  name: 'The pope’s son',
  pageNum: 26,
  firstWords: 'Cesare Borgia acquired',
  lastWords: 'of his father',
  text: 'His father was the pope.',
};
const LAW = { name: 'Roman law', uses: 'What a citizen may do' };
const WAR = { name: 'Warfare', uses: 'How armies were paid' };
const SOLDIERS = { title: 'Soldiers', pageNum: 49, needs: [LAW, WAR] };

describe('what stands in the margins of the book', () => {
  it('is a note at its passage, and at a chapter what they still lack for it', () => {
    const list = listOf([{ title: 'Fortune', notes: [BORGIA] }, SOLDIERS]);
    expect(said(list)).toEqual([
      [26, 'Cesare Borgia acquired … of his father', 'His father was the pope.'],
      [49, 'Soldiers', '**Roman law**: What a citizen may do\n\n**Warfare**: How armies were paid'],
    ]);
    const law = withKnown(list, 'roman-law', true);
    expect(said(law)[1]).toEqual([49, 'Soldiers', '**Warfare**: How armies were paid']);
    expect(said(withKnown(law, 'warfare', true))).toHaveLength(1);
  });

  it('goes by where it is: an area of a scan, a picture of a text, another file, no page', () => {
    const bbox = { x: 0.1, y: 0.1, width: 0.5, height: 0.2 };
    const note = { name: 'A map', pageNum: 2, text: 'Of the north.' };
    const list = listOf([
      {
        title: 'a',
        notes: [
          { ...note, bbox },
          { ...note, picture: 3 },
        ],
      },
      { title: 'b', resourceId: 'res_2', notes: [note] },
      { title: 'c', needs: [LAW] },
    ]);
    expect(marginNotesOf(list).map(({ fileId, place }) => [fileId, place])).toEqual([
      ['res_1', bbox],
      ['res_1', { picture: 3 }],
      ['res_2', undefined],
    ]);
    // A printed book has no margin to write in.
    expect(marginNotesOf({ ...list, resourceId: undefined })).toHaveLength(1);
    expect(marginNotesOf({})).toEqual([]);
  });

  it('is the same note when it is put in other words, and one where two are at one place', () => {
    const ids = (...texts: string[]) =>
      marginNotesOf(
        listOf([{ title: 'Fortune', notes: texts.map((text) => ({ ...BORGIA, text })) }]),
      );
    const [first] = ids('Wrong.');
    expect(ids('Right.')[0]!.id).toBe(first!.id);
    expect(ids('One.', 'Two.', 'One.')).toEqual([{ ...first, text: 'One.\n\nTwo.' }]);
  });

  it('has no id that is too long or ends in half a letter', () => {
    const long = listOf([
      { title: '𝑥'.repeat(900), pageNum: 3, needs: [LAW] },
      { title: `a${'𝑥'.repeat(900)}`, pageNum: 3, needs: [LAW] },
    ]);
    for (const { id } of marginNotesOf(long)) {
      expect(id.length).toBeLessThanOrEqual(1_000);
      expect(id.isWellFormed()).toBe(true);
    }
  });

  it('says of a note what is missing there, or that it is about something else', () => {
    const list = listOf([{ title: 'Fortune', pageNum: 26, notes: [BORGIA] }, SOLDIERS]);
    const [note, reminder] = marginNotesOf(list);
    expect(remindedOf(list, reminder!.id)!.map(({ name }) => name)).toEqual([
      'Roman law',
      'Warfare',
    ]);
    expect(remindedOf(list, note!.id)).toBeNull();
    const [part] = list.parts;
    expect(noteId(list, part!, part!.notes[0]!)).toBe(note!.id);
  });
});
