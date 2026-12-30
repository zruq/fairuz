import { strToU8, zipSync } from 'fflate';

/** A sheet for `workbook`: the XML of its rows, and what comes before and after them. */
export interface TestSheet {
  name: string;
  rows: string;
  state?: 'hidden' | 'veryHidden';
  before?: string;
  after?: string;
}

const NS = 'http://schemas.openxmlformats.org';
const RELATIONS = `${NS}/officeDocument/2006/relationships`;
const xml = (text: string) => strToU8(`<?xml version="1.0" encoding="UTF-8"?>${text}`);

/** A workbook as Excel writes it, but for what nobody reads. */
export function workbook(
  sheets: readonly TestSheet[],
  {
    strings = [],
    formats = [],
    more = '',
    files = {},
  }: {
    /** The shared texts, as the XML within each `<si>`. */
    strings?: readonly string[];
    /** The format of each style after the first: a number, or a code of its own. */
    formats?: ReadonlyArray<number | string>;
    /** In `<workbook>`, before the sheets. */
    more?: string;
    files?: Record<string, Uint8Array>;
  } = {},
): Buffer {
  const own = formats.map((format, i) =>
    typeof format === 'string' ? { id: 164 + i, code: format } : { id: format, code: null },
  );
  const parts: Record<string, Uint8Array> = {
    '_rels/.rels': xml(
      `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': xml(
      `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${RELATIONS}">${more}<sheets>${sheets
        .map(
          ({ name, state }, i) =>
            `<sheet name="${name}" sheetId="${i + 1}"${state ? ` state="${state}"` : ''} r:id="rId${i + 1}"/>`,
        )
        .join('')}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': xml(
      `<Relationships xmlns="${NS}/package/2006/relationships">${sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="${RELATIONS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join(
          '',
        )}<Relationship Id="rId98" Type="${RELATIONS}/sharedStrings" Target="/xl/sharedStrings.xml"/><Relationship Id="rId99" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/sharedStrings.xml': xml(`<sst>${strings.map((one) => `<si>${one}</si>`).join('')}</sst>`),
    'xl/styles.xml': xml(
      `<styleSheet><numFmts>${own
        .flatMap(({ id, code }) =>
          code === null
            ? []
            : [`<numFmt numFmtId="${id}" formatCode="${code.replaceAll('"', '&quot;')}"/>`],
        )
        .join(
          '',
        )}</numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/>${own.map(({ id }) => `<xf numFmtId="${id}"/>`).join('')}</cellXfs></styleSheet>`,
    ),
    ...files,
  };
  sheets.forEach(({ rows, before = '', after = '' }, i) => {
    parts[`xl/worksheets/sheet${i + 1}.xml`] ??= xml(
      `<worksheet xmlns="${NS}/spreadsheetml/2006/main">${before}<sheetData>${rows}</sheetData>${after}</worksheet>`,
    );
  });
  return Buffer.from(zipSync(parts));
}

/** A row of numbers and of words, for a sheet that needs nothing special. */
export function row(number: number, cells: ReadonlyArray<number | string | null>): string {
  const inside = cells.map((cell, i) => {
    const place = `${String.fromCharCode(65 + i)}${number}`;
    if (cell === null) return '';
    return typeof cell === 'number'
      ? `<c r="${place}"><v>${cell}</v></c>`
      : `<c r="${place}" t="inlineStr"><is><t>${cell}</t></is></c>`;
  });
  return `<row r="${number}">${inside.join('')}</row>`;
}
