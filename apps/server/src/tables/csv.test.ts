import { describe, expect, it } from 'vite-plus/test';
import { readCsv } from './csv.ts';
import { tableDocument } from './pages.ts';
import { KIND } from './sheet.ts';

const cells = async (text: string | Uint8Array) => {
  const [sheet] = await readCsv(Buffer.from(text as string));
  return sheet!.rows.map((row) => row.cells);
};

describe('a CSV file', () => {
  it('is read with whatever stands between its values', async () => {
    const table = [
      ['x', 'y'],
      ['1', '2'],
      ['3', '4'],
    ];
    for (const sign of [',', ';', '\t', '|']) {
      const text = table.map((row) => row.join(sign)).join('\r\n');
      expect(await cells(text), sign).toEqual(table);
    }
    expect(await cells('sep=;\nx;y\n1;2')).toEqual([
      ['x', 'y'],
      ['1', '2'],
    ]);
  });

  it('is found below a few titles, and not cut within quotes', async () => {
    const table = [
      ['x', 'y'],
      ['1', '2'],
      ['3', '4'],
    ];
    const text = 'Lab 3\nDate: 2024-03-15\n\nx,y\n1,2\n3,4';
    expect((await cells(text)).slice(2)).toEqual(table);
    expect(await cells('id,name (a;b),x,y\n1,"A; B",10,20\n2,"C; D",30,40')).toEqual([
      ['id', 'name (a;b)', 'x', 'y'],
      ['1', 'A; B', '10', '20'],
      ['2', 'C; D', '30', '40'],
    ]);
    // Only words, and a comma in the last of them.
    expect(await cells('Notes\nOne\nTwo\nThree, or four')).toHaveLength(4);
  });

  it('is found below what a bank writes about it, with the sign in some of those lines', async () => {
    const last = async (text: string) => (await cells(text)).at(-1);
    const french =
      'Compte;FR76 3000 1007\nSolde au 15/01/2024;1 250,50\nDate;Libellé;Débit;Crédit\n10/01/2024;Achat;45,20;\n12/01/2024;Virement;;2 500,00\n14/01/2024;Loyer;850,00;\n15/01/2024;Café;3,50;\n';
    expect(await last(french)).toEqual(['15/01/2024', 'Café', '3,50', '']);
    const about = ['Konto: 12', 'Bank: X', 'Von: 1.1.', 'Bis: 31.1.', 'Alt: 2.000,00', 'Neu: 1,5'];
    const rows = ['01.01.2024;Miete;-850,00', '02.01.2024;Kaffee;-3,50', '03.01.2024;Buch;-20,00'];
    expect(await last([...about, 'Datum;Text;Betrag', ...rows].join('\n'))).toEqual([
      '03.01.2024',
      'Buch',
      '-20,00',
    ]);
    // Without quotes, as the comma needs none for them.
    expect(await last('Lab 3\nid,name,x,y\n1,A; B,10,20\n2,C; D,30,40')).toEqual([
      '2',
      'C; D',
      '30',
      '40',
    ]);
    expect(await last('Nom;Adresse\nZoé;12 rue X, Paris\nAli;3 rue Y, Lyon')).toEqual([
      'Ali',
      '3 rue Y, Lyon',
    ]);
  });

  it('can say itself which UTF-16 it is, also without a space in it', async () => {
    const little = Buffer.from('\ufeffa,b', 'utf16le');
    expect(await cells(little)).toEqual([['a', 'b']]);
    expect(await cells(Buffer.from(little).swap16())).toEqual([['a', 'b']]);
    // It does not say it: from the wrong end, each 0 is a space.
    const silent = Buffer.from('d,n\n2024-01-05,1000', 'utf16le');
    for (const bytes of [silent, Buffer.from(silent).swap16()]) {
      expect(await cells(bytes)).toEqual([
        ['d', 'n'],
        ['2024-01-05', '1000'],
      ]);
    }
  });

  it('is not cut at the comma of a number, nor at a sign within its words', async () => {
    expect(await cells('masse;volume\n1,5;2,5\n3,5;4,5')).toEqual([
      ['masse', 'volume'],
      ['1,5', '2,5'],
      ['3,5', '4,5'],
    ]);
    // Without a header, both signs are in each row as often.
    expect(await cells('1,5;2,5\n3,5;4,5')).toEqual([
      ['1,5', '2,5'],
      ['3,5', '4,5'],
    ]);
    expect(await cells('masse\n3,14\n2\n2,5')).toEqual([['masse'], ['3,14'], ['2'], ['2,5']]);
    const tags = Array.from({ length: 50 }, (_, i) => `${i},a;b`).join('\n');
    expect((await cells(`id,tags\n${tags}`))[1]).toEqual(['0', 'a;b']);
    expect(await cells('Lab 3\n\nx,y\n1,2\n3,4')).toEqual([
      ['Lab 3', ''],
      ['x', 'y'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('can have everything between quotes', async () => {
    expect(await cells('name,note\n"Curie, Marie","says ""no""\nand goes"\n"a" ,"b"c\n')).toEqual([
      ['name', 'note'],
      ['Curie, Marie', 'says "no"\nand goes'],
      ['a', 'bc'],
    ]);
    expect(await cells('"Name", "City"\n"Ali", "Fès, Maroc"')).toEqual([
      ['Name', 'City'],
      ['Ali', 'Fès, Maroc'],
    ]);
    // A quote that nothing closes is an inch, and swallows nothing.
    expect(await cells('pipe,cost\n2,3\n" big,4\n5,6')).toEqual([
      ['pipe', 'cost'],
      ['2', '3'],
      ['" big', '4'],
      ['5', '6'],
    ]);
  });

  it('is read in the encoding it has', async () => {
    const text = 'Élève;Âge\nZoé;12\nFrançois;13\n';
    const table = [
      ['Élève', 'Âge'],
      ['Zoé', '12'],
      ['François', '13'],
    ];
    const utf16 = Buffer.from(text, 'utf16le');
    for (const [name, bytes] of [
      ['UTF-8', Buffer.from(text)],
      ['UTF-8 with a mark', Buffer.from(`\ufeff${text}`)],
      ['UTF-16 LE with a mark', Buffer.concat([Buffer.from([0xff, 0xfe]), utf16])],
      ['UTF-16 LE', utf16],
      ['UTF-16 BE', Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(utf16).swap16()])],
      ['Windows-1252', Buffer.from(text, 'latin1')],
    ] as const) {
      expect(await cells(bytes), name).toEqual(table);
    }
    // “الاسم;العمر”, in Windows-1256.
    const arabic = Buffer.from('c7e1c7d3e33bc7e1dae3d10ae3cde3cf3b31320a', 'hex');
    const [sheet] = await readCsv(arabic);
    expect(sheet).toMatchObject({ isRtl: true, width: 2 });
    expect(sheet!.rows[1]!.cells).toEqual(['محمد', '12']);
    // Names of people and cities, in Windows-1251.
    const russian = Buffer.from(
      'c8ecff3bc3eef0eee40ac8e2e0ed3bcceef1eae2e00aceebfce3e03bcae0e7e0edfc0a',
      'hex',
    );
    expect(await cells(russian)).toEqual([
      ['Имя', 'Город'],
      ['Иван', 'Москва'],
      ['Ольга', 'Казань'],
    ]);
  });

  it('knows its rows by the numbers a spreadsheet gives them, and leaves out empty ones', async () => {
    const [sheet] = await readCsv(Buffer.from(',a,b,\n,1,2,\n,,,\n\n,3,,\n'));
    expect(sheet).toMatchObject({ firstColumn: 1, width: 2 });
    expect(sheet!.rows.map(({ number, cells: own }) => [number, own])).toEqual([
      [1, ['a', 'b']],
      [2, ['1', '2']],
      [5, ['3', '']],
    ]);
  });

  it('is refused when there is nothing in it, or too much', async () => {
    const code = (text: string) =>
      readCsv(Buffer.from(text)).then(
        () => 'read',
        (err: { notice: { code: string } }) => err.notice.code,
      );
    expect(await code(' ,\n,\n')).toBe('file_unreadable');
    expect(await code(`a,b\n${'x'.repeat(20_000_000)},1`)).toBe('table_too_large');
    expect(await code('1\n'.repeat(1_100_000))).toBe('table_too_large');
    // One cell far to the right makes every row as wide.
    expect(await code(`${'1,2\n'.repeat(1000)}${','.repeat(6000)}1`)).toBe('table_too_large');
  });

  it('is kept only when Python can be given all of it, with the quotes that takes', () => {
    const csvLength = (cell: string) => {
      const rows = [{ number: 1, cells: [cell], kinds: KIND.text }];
      const about = { title: null, isRtl: false, firstColumn: 0, merged: [], unsolved: 0 };
      return tableDocument({ sheets: [{ ...about, rows, width: 1 }], hidden: 0 }).sheets![0]!.csv
        .length;
    };
    // As CSV, each quote in it is two.
    expect(csvLength('"'.repeat(11_000_000))).toBe(22_000_003);
    expect(() => csvLength('"'.repeat(15_000_000))).toThrow('characters as CSV');
  });
});
