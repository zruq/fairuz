import { ph } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { type ReadingSheet, type TextSettings, tableUnit } from '@fairuz/contracts';
import { type RefObject, useEffect, useEffectEvent, useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { headHeight, lettersHeight } from '../../lib/tables.ts';
import type { OpenPart } from './use-text-column.ts';

/**
 * The letters and the names of the columns, above the rows of a table once its own first rows are out
 * of sight. It lies in what scrolls, so that it goes to the side together with the table. Screen
 * readers have the same in the table itself.
 */
export function TableHead({
  sheetAtTop,
  topOf,
  openParts,
  widthOf,
  viewWidth,
  settings,
  viewport,
}: {
  /** The table at the top of the view. */
  sheetAtTop: ReadingSheet | undefined;
  /** How far down a part begins. */
  topOf: (part: number) => number;
  openParts: ReadonlyMap<number, OpenPart>;
  /** How wide a page of the table is shown, with the room beside it. */
  widthOf: (sheet: ReadingSheet) => number;
  viewWidth: number;
  settings: TextSettings;
  viewport: RefObject<HTMLElement | null>;
}) {
  const [isPast, setIsPast] = useState(false);
  const look = useEffectEvent(() => {
    const view = viewport.current;
    if (!view || !sheetAtTop) return;
    const { part } = sheetAtTop;
    const own = openParts.get(part);
    // Above the letters there can be the name of the sheet.
    const letters = own?.document.querySelector('thead')?.getBoundingClientRect().top ?? 0;
    setIsPast(view.scrollTop > topOf(part) + letters * (own?.scale ?? 1));
  });
  useEffect(() => {
    const view = viewport.current;
    view?.addEventListener('scroll', look, { passive: true });
    return () => view?.removeEventListener('scroll', look);
  }, [viewport]);
  useEffect(() => look(), [sheetAtTop, openParts, settings]);

  if (!sheetAtTop || !isPast) return null;
  const { columns, numbersWidth, isRtl } = sheetAtTop;
  const unit = tableUnit(settings.size);
  const height = headHeight(sheetAtTop, settings.size);
  const lettersTall = lettersHeight(settings.size);
  const line = 'flex shrink-0 items-center overflow-hidden border-e border-stone-300 px-[0.5em]';
  const wide = widthOf(sheetAtTop);
  return (
    <div
      aria-hidden
      style={{ width: wide }}
      className={`pointer-events-none sticky top-0 z-20 h-0 ${wide > viewWidth ? '' : 'left-0'}`}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        style={{
          height,
          fontSize: unit,
          width: columns.reduce((sum, { width }) => sum + width, numbersWidth) * unit,
        }}
        className="mx-auto flex border-s border-b border-stone-300 bg-stone-50 font-sans shadow-sm"
      >
        <div
          style={{ width: numbersWidth * unit }}
          className="shrink-0 border-e border-stone-300"
        />
        {columns.map(({ letter, name, width }) => (
          <div key={letter} style={{ width: width * unit }} className="flex shrink-0 flex-col">
            <span
              style={{ height: lettersTall }}
              className={`${line} justify-center text-stone-500`}
            >
              {letter}
            </span>
            {height > lettersTall ? (
              <span
                style={{ height: height - lettersTall }}
                className={`${line} border-t font-semibold text-stone-900`}
              >
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  {name}
                </span>
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Below the last row that is shown of a very large table: that there is more of it. */
export function MoreRows({ sheet, viewWidth }: { sheet: ReadingSheet; viewWidth: number }) {
  const format = useFormatters();
  const { shown, all } = sheet;
  const isCut = { rows: shown.rows < all.rows, columns: shown.columns < all.columns };
  if (!isCut.rows && !isCut.columns) return null;
  const rows = { shown: format.number(shown.rows), all: format.number(all.rows) };
  const columns = { shown: format.number(shown.columns), all: format.number(all.columns) };
  return (
    <div className="absolute inset-x-0 bottom-3">
      <p
        style={{ width: viewWidth }}
        className="sticky left-0 px-9 text-center text-xs text-pretty text-stone-600"
      >
        <span dir="auto">
          {isCut.rows ? (
            <Trans comment="Below a very large table. shown and all are numbers of rows">
              These are the first {ph({ shown: rows.shown })} of {ph({ all: rows.all })} rows.
            </Trans>
          ) : null}{' '}
          {isCut.columns ? (
            <Trans comment="Below a very wide table. shown and all are numbers of columns">
              These are the first {ph({ shown: columns.shown })} of {ph({ all: columns.all })}{' '}
              columns.
            </Trans>
          ) : null}{' '}
          <Trans comment="Below a table of which only a part is shown. Fairuz is the tutor">
            Fairuz can calculate with all of them.
          </Trans>
        </span>
      </p>
    </div>
  );
}
