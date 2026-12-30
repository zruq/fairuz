import { type ReadingSheet, type ReadingText, tableUnit } from '@fairuz/contracts';

/** The table that a part of a text is a page of; undefined in any other text. */
export const sheetAt = (
  { sheets }: Pick<ReadingText, 'sheets'>,
  part: number,
): ReadingSheet | undefined =>
  sheets.find((sheet) => part >= sheet.part && part < sheet.part + sheet.parts);

/** Heights of the two lines with the letters and the names of the columns, in letters of a table. */
const LETTERS_LINE = 1.7;
const NAMES_LINE = 2.1;

/** How much of the view the names of the columns cover, once the first rows are above it. */
export function headHeight({ columns }: Pick<ReadingSheet, 'columns'>, size: number): number {
  const hasNames = columns.some(({ name }) => name);
  return Math.round((LETTERS_LINE + (hasNames ? NAMES_LINE : 0)) * tableUnit(size));
}

/** The part of the head that the letters take. */
export const lettersHeight = (size: number): number => Math.round(LETTERS_LINE * tableUnit(size));
