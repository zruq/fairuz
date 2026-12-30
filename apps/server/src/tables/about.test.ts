import { describe, expect, it } from 'vite-plus/test';
import { row, workbook } from '../test-workbook.ts';
import { aboutSheet } from './about.ts';
import { readCsv } from './csv.ts';
import { readWorkbook } from './workbook.ts';

const about = async (text: string) => aboutSheet((await readCsv(Buffer.from(text)))[0]!);
const types = async (text: string) => (await about(text)).columns.map(({ type }) => type);

describe('what the tutor is told of a table', () => {
  it('names the columns, with what is in them', async () => {
    expect(
      await about(
        'Name,Age,Mass,Born,Zip,Ok\nZoé,12,1.5,2012-03-15,01234,true\nAli,,2,2011-01-02,75001,false\n',
      ),
    ).toEqual({
      rows: 2,
      firstRow: 2,
      options: ['dtype={4: str}', 'parse_dates=[3]'],
      columns: [
        { column: 'A', name: 'Name', type: 'text' },
        { column: 'B', name: 'Age', type: 'whole numbers', empty: 1 },
        { column: 'C', name: 'Mass', type: 'numbers' },
        { column: 'D', name: 'Born', type: 'dates' },
        { column: 'E', name: 'Zip', type: 'digits as text' },
        { column: 'F', name: 'Ok', type: 'true or false' },
      ],
      notes: [],
    });
  });

  it('takes a header with nothing above the names of the rows for one', async () => {
    const { columns, options } = await about(',Score\nAlice,95\nBob,80\nCarol,88');
    expect(options).toEqual([]);
    expect(columns[1]).toMatchObject({ name: 'Score', type: 'whole numbers' });
  });

  it('has pandas read dates that are not all written alike', async () => {
    const options = async (...dates: string[]) => (await about(`d\n${dates.join('\n')}`)).options;
    expect(await options('2024-01-05', '2024-01-06')).toEqual(['parse_dates=[0]']);
    expect(await options('2024-01-05', '2024-01-06 10:30')).toEqual([
      'parse_dates=[0]',
      "date_format='mixed'",
    ]);
    expect(await options('16/01/2024', '15/01/24')).toContain("date_format='mixed'");
    const winter = '2024-01-15T10:00:00+01:00';
    expect(await options(winter, winter)).toEqual(['parse_dates=[0]']);
    expect(await options(winter, '2024-07-15T10:00:00+02:00')).toEqual(['dtype={0: str}']);
    expect(await options('16/1/2024 9:00 AM', '7/01/2024 11:30 PM')).toEqual([
      'parse_dates=[0]',
      'dayfirst=True',
    ]);
  });

  it('knows what a comma and a point mean from the numbers that tell', async () => {
    const options = async (...numbers: string[]) =>
      (await about(`n;m\n${numbers.map((number) => `${number};x`).join('\n')}`)).options;
    expect(await options('3,14', '1,250')).toEqual(["decimal=','"]);
    expect(await options('0,125')).toEqual(["decimal=','"]);
    expect(await options('1.250,50', '2.000')).toEqual(["decimal=','", "thousands='.'"]);
    expect(await options('1,250.50', '2,000')).toEqual(["thousands=','"]);
    expect(await options('1,250,000', '2,000')).toEqual(["thousands=','"]);
    expect(await options('1.250.000', '2.000')).toEqual(["decimal=','", "thousands='.'"]);
    // A point alone is what it is in every program.
    expect(await options('1.250', '2.375')).toEqual([]);
    // Another column of the file can tell.
    expect((await about('a;b\n1,250;0,5\n2,500;1,5')).options).toEqual(["decimal=','"]);
    expect((await about('a;b\n1,250;0.5\n2,500;1.5')).options).toEqual(["thousands=','"]);
  });

  it('takes a month with a zero in front for no amount', async () => {
    for (const months of [
      ['09.2023', '10.2023', '01.2024'],
      ['09.2023', '10.2023', '11.2023'],
    ]) {
      const [a, b, c] = months;
      const sales = await about(`Monat;Umsatz\n${a};1.250,50\n${b};2.000,00\n${c};3.100,00`);
      // The point of the months doesn't make 1.250,50 unclear either.
      expect(sales.options).toEqual(["decimal=','", "thousands='.'", 'dtype={0: str}']);
      expect(sales.columns.map(({ type }) => type)).toEqual(['digits as text', 'numbers']);
    }
    // What was measured can have such a zero as well.
    const log = await about('n;temp\n1,250;05.25\n2,500;10.50\n3,750;09.80');
    expect(log.options).toEqual(["thousands=','"]);
    expect(log.columns.map(({ type }) => type)).toEqual(['numbers', 'numbers']);
  });

  it('cuts no emoji of a long name in two', async () => {
    const { columns } = await about(`${'x'.repeat(59)}😀 and more,b\n1,2\n`);
    expect(columns[0]!.name).toBe(`${'x'.repeat(59)}…`);
  });

  it('says so when a number or a date can mean two things', async () => {
    const mass = await about('mass;x\n1,250;a\n2,500;b');
    expect(mass.options).toEqual(['dtype={0: str}']);
    expect(mass.columns[0]).toMatchObject({
      type: 'numbers',
      note: expect.stringContaining('1,250'),
    });
    expect(mass.notes.join()).toContain('ask the learner');
    // Both signs, each for both: nobody can tell.
    expect((await about('a;b\n1,5;1,250,000\n2,5;2,000,000')).options).toEqual([
      'dtype={0: str, 1: str}',
    ]);

    const day = await about('d,n\n03/04/2024,1\n05/06/2024,2');
    expect(day.options).toEqual(['dtype={0: str}']);
    expect(day.notes.join()).toContain('the day or the month');
    expect((await about('d,n\n03/04/2024,1\n15/06/2024,2')).options).toEqual([
      'parse_dates=[0]',
      'dayfirst=True',
    ]);
    expect((await about('d,n\n03/04/2024,1\n06/15/2024,2')).options).toEqual(['parse_dates=[0]']);
    expect((await about('d,n\n03.04.2024,1')).options).toEqual([
      'parse_dates=[0]',
      'dayfirst=True',
    ]);
  });

  it('keeps the call from changing other columns', async () => {
    // With points taken out, an address would be a number.
    const german = await about('a;b;c\n1.250,50;1.2.3.4;03.04.2024\n2.000,00;1.2.3.5;25.04.2024');
    expect(german.options).toEqual([
      "decimal=','",
      "thousands='.'",
      'dtype={1: str}',
      'parse_dates=[2]',
      'dayfirst=True',
    ]);
    const broken = await about('n;m\n1,250,000;x\n1,2,3;x\n2,000;x');
    expect(broken.options).toEqual(["thousands=','", 'dtype={0: str}']);
    // `dayfirst` would turn the second one around.
    const both = await about('a,b\n25/04/2024,2024-03-04');
    expect(both.options).toEqual(['dtype={1: str}', 'parse_dates=[0]', 'dayfirst=True']);
    expect(both.notes.join()).toContain('without dayfirst');
  });

  it('finds the header below a title, and says when there is none', async () => {
    const lab = await about('Lab 3,,\nGroup:,B,\n\nx,y,z\n1,2,3\n4,5,6\nTotal,7,9');
    expect(lab).toMatchObject({ rows: 3, firstRow: 5, options: ['header=2'] });
    expect(lab.columns.map(({ name }) => name)).toEqual(['x', 'y', 'z']);
    expect(lab.notes.join('\n')).toMatch(/2 rows stand above the header[^]*Row 7 seems to sum up/);
    expect(await about('1,2\n3,4\n5,6')).toMatchObject({ rows: 3, options: ['header=None'] });
    for (const [one, other] of [
      ['05.25', '10.30'],
      ['09.2023', '10.2023'],
      ['10.2023', '01.2024'],
    ]) {
      const cities = await about(`Paris,${one}\nLyon,${other}\nNice,${other}\nLille,${other}`);
      expect(cities, one).toMatchObject({ rows: 4 });
      expect(cities.options[0]).toBe('header=None');
    }
    const departments = await about('City,01,02\nParis,12,30\nLyon,7,41');
    expect(departments.columns.map(({ name }) => name)).toEqual(['City', '01', '02']);
    // Above the names of the rows there is often nothing, and years are names too.
    const years = await about(',2019,2020\nFrance,12.5,13\nMaroc,3,4.5');
    expect(years).toMatchObject({ rows: 2, options: [] });
    expect(years.columns.map(({ name }) => name)).toEqual([undefined, '2019', '2020']);
  });

  it('names the cells that keep a column from being numbers', async () => {
    const cells = await about('n,m\n1,a\n2,b\nbroken,c\n4,d\n#DIV/0!,e\nNA,f');
    expect(cells.columns[0]).toEqual({
      column: 'A',
      name: 'n',
      type: 'whole numbers',
      empty: 1,
      note: 'something else in A4 “broken”, A6 “#DIV/0!”',
    });
    expect(cells.notes.join()).toContain('reads all of a column as text');
    // An id is no number because most of them have no zero in front.
    expect(await types('id,m\n12,a\n34,b\n007,c')).toEqual(['digits as text', 'text']);
  });

  it('knows what only a workbook has', async () => {
    const rows = [
      row(1, ['id', 'n', 'm']),
      '<row r="2"><c r="A2" t="inlineStr"><is><t>12</t></is></c><c r="B2"><v>1</v></c><c r="C2"><v>1.125</v></c></row>',
      '<row r="3"><c r="A3" t="inlineStr"><is><t>13</t></is></c><c r="B3"><v>2</v></c><c r="C3"><f>B3*2</f></c></row>',
      '<row r="6"><c r="A6" t="inlineStr"><is><t>14</t></is></c><c r="B6" t="inlineStr"><is><t>3</t></is></c><c r="C6"><v>2</v></c></row>',
    ];
    const after = '<mergeCells><mergeCell ref="A2:A3"/></mergeCells>';
    const { sheets } = await readWorkbook(workbook([{ name: 'S', rows: rows.join(''), after }]));
    const told = aboutSheet(sheets[0]!);
    expect(told.options).toEqual(['dtype={0: str}']);
    expect(told.columns).toEqual([
      { column: 'A', name: 'id', type: 'digits as text' },
      { column: 'B', name: 'n', type: 'whole numbers', note: 'saved as text: B6 “3”' },
      { column: 'C', name: 'm', type: 'numbers', note: 'something else in C3 “=B3*2”' },
    ]);
    expect(told.notes.join('\n')).toMatch(
      /2 empty rows[^]*Merged cells: A2:A3\.[^]*without a result: 1/,
    );
  });
});
