import { describe, expect, it } from 'vite-plus/test';
import {
  beginningOf,
  isTold,
  type List,
  listIn,
  ListSchema,
  missingAtFirst,
  missingIn,
  withAsked,
  withKnown,
  withReading,
} from './list';
import { listMarkdown } from './markdown';

const parse = (list: object): List => ListSchema.parse({ book: { title: 'A Book' }, ...list });

const TOPOLOGY = { name: 'Topology', uses: 'Quotient spaces' };
const GROUPS = { name: 'Groups', uses: 'Quotient groups' };

describe('what to know first', () => {
  it('gives everything an id made from its name, and no two the same', () => {
    const { parts } = parse({
      parts: [
        {
          title: 'Groups',
          needs: [TOPOLOGY, GROUPS],
          notes: [{ name: 'Topology', pageNum: 3, text: 'x' }],
        },
        { title: 'Homology', needs: [{ ...GROUPS, id: 'mine' }] },
      ],
    });
    expect(parts.map(({ id }) => id)).toEqual(['groups', 'homology']);
    expect(parts[0]!.needs.map(({ id }) => id)).toEqual(['topology', 'groups-2']);
    expect(parts[0]!.notes[0]!.id).toBe('topology-2');
    expect(parts[1]!.needs[0]!.id).toBe('mine');
  });

  it('gives the same ids when it is read again', () => {
    const once = parse({ parts: [{ title: 'Groups', needs: [GROUPS, GROUPS] }] });
    expect(listIn(once)).toEqual(once);
    expect(listIn({})).toBeNull();
  });

  it('has names in any script as ids', () => {
    const { parts } = parse({ parts: [{ title: 'الأمير' }, { title: '…' }] });
    expect(parts[0]!.id).not.toBe('title');
    expect(parts[1]!.id).toBe('title');
  });

  it('begins in one place: where it says so first, else at the start', () => {
    const begins = (...flags: (boolean | undefined)[]) =>
      beginningOf(parse({ parts: flags.map((flag, i) => ({ title: `${i}`, begins: flag })) }));
    expect(begins(undefined, undefined)).toBe(0);
    expect(begins(false, true, true)).toBe(1);
    const { parts } = parse({
      parts: [{ title: 'a' }, { title: 'b', begins: true }, { title: 'c', begins: true }],
    });
    expect(parts.map((part) => part.begins)).toEqual([false, true, false]);
  });

  it('counts as missing only what is to be learned, and first only what the beginning needs', () => {
    const list = parse({
      parts: [
        { title: 'a', needs: [TOPOLOGY, { name: 'Italy', told: 'Five powers.' }] },
        {
          title: 'b',
          begins: true,
          needs: [
            { ...GROUPS, known: true },
            { name: 'Rings', uses: 'Ideals' },
          ],
        },
        { title: 'c', needs: [{ name: 'Modules', uses: 'Free ones' }] },
      ],
    });
    expect(missingIn(list.parts[1]!).map(({ name }) => name)).toEqual(['Rings']);
    expect(missingAtFirst(list).map(({ name }) => name)).toEqual(['Rings']);
  });

  it('refuses a need that says neither what is used of it nor what it is', () => {
    expect(() => parse({ parts: [{ title: 'a', needs: [{ name: 'Topology' }] }] })).toThrow(/uses/);
    expect(isTold({ places: [] })).toBe(false);
    expect(isTold({ dates: [{}] })).toBe(true);
  });

  it('refuses a need that is both something to learn and something said right there', () => {
    const save = (more: object) =>
      parse({ parts: [{ title: 'a', needs: [{ ...TOPOLOGY, ...more }] }] });
    const place = { name: 'Milan', lat: 45, lon: 9 };
    expect(() => save({ told: 'Shapes.' })).toThrow(/Leave out `uses`/);
    expect(() => save({ places: [place] })).toThrow(/Leave out `uses`/);
    expect(() => save({ places: [], dates: [], told: '', chart: null })).not.toThrow();
  });

  it('refuses bars that do not fit their parts, and places that are nowhere', () => {
    const chart = { kind: 'bars', parts: ['paid', 'unpaid'], rows: [{ label: '7', values: [6] }] };
    expect(() => parse({ parts: [{ title: 'a', needs: [{ name: 'Day', chart }] }] })).toThrow(
      /bars/,
    );
    const places = [{ name: 'Milan', lat: 145, lon: 9 }];
    expect(() => parse({ parts: [{ title: 'a', needs: [{ name: 'Italy', places }] }] })).toThrow();
  });

  it('takes what models send: lists as JSON text, numbers as words, empty fields, bad links', () => {
    const { parts } = parse({
      parts: JSON.stringify([
        {
          title: 'a',
          number: '',
          pageNum: '12',
          needs: JSON.stringify([
            {
              ...TOPOLOGY,
              told: '',
              chart: null,
              readings: [{ title: 'Notes', address: 'not a link', suits: 'everybody' }],
            },
          ]),
          notes: null,
        },
      ]),
    });
    const [part] = parts;
    expect(part).toMatchObject({ pageNum: 12, notes: [] });
    expect(part!.number).toBeUndefined();
    expect(part!.needs[0]!.readings).toEqual([{ title: 'Notes' }]);
    expect(isTold(part!.needs[0]!)).toBe(false);
  });

  it('takes numbers where a name or a year is one', () => {
    const { book, parts } = parse({
      book: { title: 1984, author: 'George Orwell' },
      parts: [
        {
          number: 4,
          title: 4,
          needs: [
            { name: 'Exile', dates: [{ when: 1513, what: 'He writes it.' }] },
            {
              name: 1848,
              chart: { kind: 'bars', parts: [1], rows: [{ label: 1500, values: [2] }] },
              readings: [{ title: 1848, part: 3 }],
            },
          ],
        },
      ],
    });
    expect(book.title).toBe('1984');
    expect(parts[0]).toMatchObject({ id: '4', number: '4', title: '4' });
    const [exile, year] = parts[0]!.needs;
    expect(exile!.dates![0]!.when).toBe('1513');
    expect(year).toMatchObject({
      id: '1848',
      name: '1848',
      chart: { parts: ['1'], rows: [{ label: '1500', values: [2] }] },
      readings: [{ title: '1848', part: '3' }],
    });
  });

  it('changes only what the learner did something with', () => {
    const list = parse({
      parts: [
        { title: 'a', needs: [{ ...TOPOLOGY, readings: [{ title: 'Notes' }, { title: 'Book' }] }] },
        { title: 'b', needs: [{ ...GROUPS, readings: [{ title: 'Book' }] }] },
      ],
      remembered: ['groups'],
    });
    const known = withReading(withKnown(list, 'topology', true), { title: 'Book' }, 'res_1');
    const changed = withAsked(known, ['topology', 'groups']);
    expect(changed.remembered).toEqual(['groups', 'topology']);
    // The same book is there wherever it is recommended.
    expect(changed.parts[1]!.needs[0]).toEqual({
      ...list.parts[1]!.needs[0],
      readings: [{ title: 'Book', resourceId: 'res_1' }],
    });
    expect(changed.parts[0]!.needs[0]).toMatchObject({
      known: true,
      readings: [{ title: 'Notes' }, { title: 'Book', resourceId: 'res_1' }],
    });
  });

  it('tells two books of one name apart by who wrote them', () => {
    const of = (author?: string) => ({ title: 'Abstract Algebra', ...(author && { author }) });
    const readings = [of('Judson'), of('Dummit and Foote'), of()];
    const list = parse({ parts: [{ title: 'a', needs: [{ ...GROUPS, readings }] }] });
    const added = withReading(list, of('Judson'), 'res_1').parts[0]!.needs[0]!.readings;
    expect(added.map(({ resourceId }) => resourceId)).toEqual(['res_1', undefined, 'res_1']);
  });

  it('is written out with its drawings, and for whom a reading is', () => {
    const readings = [
      { title: 'Short', suits: 'again' },
      { title: 'Long', suits: 'new' },
    ];
    const days = { label: 'Long | hard', values: [6, 3] };
    const bars = { kind: 'bars', unit: 'hours', parts: ['Paid', 'Not'], rows: [days] };
    const lines = {
      kind: 'lines',
      x: 'Year',
      y: 'Millions',
      lines: [
        {
          name: 'A',
          points: [
            [1500, 9],
            [1400, 8],
          ],
        },
        {
          name: 'B',
          points: [
            [1500, 5],
            [1600, 6],
          ],
        },
      ],
    };
    const markdown = listMarkdown(
      parse({
        parts: [
          {
            title: 'a',
            needs: [
              { ...TOPOLOGY, readings },
              { name: 'Day', chart: bars },
              { name: 'People', chart: lines },
            ],
          },
        ],
      }),
    );
    expect(markdown).toContain('- If it was a while ago: *Short*\n- If it is new to you: *Long*');
    expect(markdown).toContain(
      '|  | Paid (hours) | Not (hours) |\n| --- | --- | --- |\n| Long \\| hard | 6 | 3 |',
    );
    expect(markdown).toContain('| 1400 | 8 |  |\n| 1500 | 9 | 5 |\n| 1600 |  | 6 |');
  });

  it('is written out in the order of the book', () => {
    const list = parse({
      book: { title: 'The Prince', author: 'Machiavelli' },
      resourceId: 'res_1',
      parts: [
        {
          number: '1',
          title: 'Kinds of States',
          pageNum: 5,
          needs: [
            {
              name: 'Italy',
              told: 'Five powers.',
              places: [{ name: 'Rome', lat: 42, lon: 12, about: 'The pope’s.' }],
            },
            {
              ...TOPOLOGY,
              known: true,
              readings: [
                {
                  title: 'Notes',
                  author: 'Hatcher',
                  address: 'https://example.org/a.pdf',
                  why: 'Short.',
                  resourceId: 'res_2',
                },
              ],
            },
          ],
        },
        {
          number: '7',
          title: 'Fortune',
          notes: [{ name: 'Borgia', pageNum: 26, text: 'The pope’s son.' }],
        },
      ],
    });
    expect(listMarkdown(list)).toBe(
      [
        '# The Prince, Machiavelli',
        '**Italy**',
        'Five powers.',
        '- Rome: The pope’s.',
        '**Topology** ✓: Quotient spaces',
        '- [Notes](https://example.org/a.pdf), Hatcher [p. 1](fairuz-resource:res_2#page=1). Short.',
        '## 1 Kinds of States [p. 5](fairuz-resource:res_1#page=5) · Start reading',
        '## 7 Fortune',
        '**Borgia**: The pope’s son.',
      ].join('\n\n'),
    );
  });
});
