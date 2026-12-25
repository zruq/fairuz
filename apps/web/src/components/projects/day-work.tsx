import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { addDays } from '@fairuz/contracts';
import { DayRow } from '../days/day-row.tsx';
import { useDaysHere } from '../days/days-context.ts';
import type { DayInfo } from '../days/days.ts';
import { useDaySummary } from '../days/parts.tsx';
import { DeadlineBlock } from '../days/popups.tsx';
import { Button } from '../ui/button.tsx';

/** The work of one day, from everything that has days, in every project. */
export function DayWork({ info, onToday }: { info: DayInfo; onToday: () => void }) {
  const { t } = useLingui();
  const { today, format, sources, next } = useDaysHere();
  const summary = useDaySummary();
  const { day, sheets, deadlines } = info;
  return (
    <section aria-label={format.longDay(day)} className="ov-card ov-today projects-day">
      <header>
        {/* The keyboard goes back here when changed work is gone from the list, and nothing else on
            the page has its day: see `focus-place.ts`. */}
        <h2 data-day={day} tabIndex={-1} className="rounded-sm first-letter:uppercase">
          {day === today ? t`Today` : day === addDays(today, 1) ? t`Tomorrow` : format.day(day)}
        </h2>
        <div>
          {deadlines.length > 0 && sheets.length === 0 ? null : (
            <span className="ov-meta me-2.5">{summary(info)}</span>
          )}
          {day === today ? null : (
            <Button variant="ghost" onClick={onToday}>
              <Trans comment="From the work of another day to that of today">Back to today</Trans>
            </Button>
          )}
        </div>
      </header>
      {deadlines.length > 0 ? (
        <div className="space-y-1 pb-2">
          {deadlines.map((deadline) => (
            <DeadlineBlock key={`${deadline.source.id}/${deadline.entry.id}`} {...deadline} />
          ))}
        </div>
      ) : null}
      <ul>
        {sheets.flatMap(({ source, entries }) =>
          entries.map((entry) => (
            <DayRow
              key={`${source.id}/${entry.id}`}
              source={source}
              entry={entry}
              isNext={entry === next}
              // With one plan its name would say the same thing every time.
              hasName={sources.length > 1}
            />
          )),
        )}
      </ul>
      {sources
        .filter(({ hasStopped }) => hasStopped)
        .map(({ id, name }) => (
          <p key={id} className="pt-1.5 text-xs text-amber-800">
            {t({
              message: `The days of “${ph({ name })}” could not be read.`,
              comment: '{name} is something a plugin of the app has saved, with its project',
            })}
          </p>
        ))}
    </section>
  );
}
