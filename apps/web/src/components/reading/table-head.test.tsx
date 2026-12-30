// @vitest-environment jsdom
import { type ReadingSheet, tableWidth } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { headHeight, sheetAt } from '../../lib/tables.ts';
import { USUAL_TEXT } from '../../lib/text-style.ts';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { MoreRows, TableHead } from './table-head.tsx';

setUpWindow();

const sheet = (part: number, parts: number, names: string[], rows = 5): ReadingSheet => ({
  part,
  parts,
  isRtl: false,
  numbersWidth: 3,
  columns: names.map((name, i) => ({ letter: 'ABC'[i]!, name, width: 10 })),
  shown: { rows, columns: names.length },
  all: { rows: 5, columns: names.length },
});
const ONE = sheet(0, 2, ['Mass', 'Volume']);
const TWO = sheet(2, 1, ['', '']);

describe('the head of a table', () => {
  it('belongs to the table that a part is a page of', () => {
    const text = { sheets: [ONE, TWO] };
    expect([0, 1, 2, 3].map((part) => sheetAt(text, part))).toEqual([ONE, ONE, TWO, undefined]);
    expect(headHeight(ONE, 18)).toBeGreaterThan(headHeight(TWO, 18));
    expect(tableWidth(ONE, 36)).toBeGreaterThan(tableWidth(ONE, 18) * 1.8);
  });

  it('comes once the first rows are above the view', async () => {
    const view = document.createElement('div');
    const head = (at: ReadingSheet) => (
      <TableHead
        sheetAtTop={at}
        topOf={(part) => part * 1000}
        openParts={new Map()}
        widthOf={() => 900}
        viewWidth={500}
        settings={USUAL_TEXT}
        viewport={{ current: view }}
      />
    );
    await show([], head(ONE));
    expect(document.body.textContent).toBe('');
    view.scrollTop = 300;
    view.dispatchEvent(new Event('scroll'));
    await settle();
    expect(document.body.textContent).toBe('AMassBVolume');
  });

  it('says below a very large table that there is more of it', async () => {
    await show(
      [],
      <>
        <MoreRows sheet={ONE} viewWidth={500} />
        <MoreRows sheet={sheet(0, 2, ['Mass'], 3)} viewWidth={500} />
      </>,
    );
    expect(document.body.textContent.trim()).toMatch(/^These are the first 3 of 5 rows\./);
  });
});
