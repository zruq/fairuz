import type { SourceDocument } from '../documents/source-document.ts';
import { readCsv } from './csv.ts';
import { tableDocument } from './pages.ts';
import { readWorkbook } from './workbook.ts';

/** What a zip begins with, and so a workbook, whatever its name says. */
const ZIP = Buffer.from('PK\u0003\u0004');

/** Reads a CSV file or a workbook of Excel. */
export async function readTable(bytes: Buffer, ending: string): Promise<SourceDocument> {
  const isText = /^\.[ct]sv$/.test(ending) && !bytes.subarray(0, 4).equals(ZIP);
  if (isText) return tableDocument({ sheets: await readCsv(bytes), hidden: 0 });
  return tableDocument(await readWorkbook(bytes));
}
