import { Button, openProject, Tabs, useWords } from 'fairuz';
import { type DaySource, useDays } from 'fairuz/next';
import { AgendaView } from './agenda-view';
import { CalendarContext, useCalendar, useCalendarState } from './calendar-context';
import {
  CalendarViewContext,
  useCalendarLook,
  useCalendarView,
  useCalendarViewState,
  VIEWS,
} from './calendar-view';
import './calendar.css';
import { DraggingContext, useDraggingState } from './dragging';
import { MonthView } from './month-view';
import { useTitleWithKey } from './parts';
import { SidePanel } from './side-panel';
import { keyOf, TODAY_KEY, useCalendarKeys } from './view-keys';
import { WeekView } from './week-view';
import * as words from './words';

const NONE: readonly DaySource[] = [];

/** What has days in every project, by week, by month or as a list from today. */
export function CalendarPage() {
  const hidden = useCalendarLook((look) => look.hidden);
  const saved = useDays();
  const state = useCalendarState(saved ?? NONE, hidden);
  const viewState = useCalendarViewState(state);
  useCalendarKeys(viewState);
  const dragging = useDraggingState();
  const { view } = viewState;
  const { all } = state;
  return (
    <CalendarContext value={state}>
      <CalendarViewContext value={viewState}>
        <DraggingContext value={dragging}>
          <div className="calendar relative h-full bg-white">
            <div className="calendar-layout">
              <Bar />
              <SidePanel />
              <div className="calendar-body relative min-h-0">
                {view === 'week' ? (
                  <WeekView />
                ) : view === 'month' ? (
                  <MonthView />
                ) : all.length > 0 ? (
                  <AgendaView />
                ) : null}
                {saved?.length === 0 ? <NoPlans /> : null}
              </div>
            </div>
          </div>
        </DraggingContext>
      </CalendarViewContext>
    </CalendarContext>
  );
}

/** What is shown, how to move on from it, and how to show it. */
function Bar() {
  const { say } = useWords();
  const { format, today } = useCalendar();
  const { view, setView, cursor, first, step, goToday } = useCalendarView();
  const month = view === 'month';
  const withKey = useTitleWithKey();
  return (
    <div className="calendar-bar flex h-14 items-center gap-3 ps-3 pe-4">
      <h1 className="truncate first-letter:uppercase text-xl font-semibold tracking-tight text-stone-950">
        {view === 'agenda'
          ? format.longDay(today)
          : month
            ? format.month(cursor)
            : format.span(first)}
      </h1>
      {view === 'agenda' ? null : (
        <div className="ms-auto flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            icon="back"
            aria-label={say(month ? words.previousMonth : words.previousWeek)}
            onClick={() => step(-1)}
          />
          <Button title={withKey(say(words.today), TODAY_KEY)} onClick={goToday}>
            {say(words.today)}
          </Button>
          <Button
            variant="ghost"
            icon="forward"
            aria-label={say(month ? words.nextMonth : words.nextWeek)}
            onClick={() => step(1)}
          />
        </div>
      )}
      <Tabs
        label={say(words.view)}
        value={view}
        onChange={setView}
        tabs={VIEWS.map((v) => ({
          value: v,
          label: say(words[v]),
          title: withKey(say(words[v]), keyOf(v)),
        }))}
        className={view === 'agenda' ? 'ms-auto' : ''}
      />
    </div>
  );
}

function NoPlans() {
  const { say } = useWords();
  return (
    <div className="absolute inset-0 grid place-items-center">
      <div className="rounded-lg bg-white px-6 py-4 text-center">
        <p className="text-base font-semibold text-stone-950">{say(words.nothingYet)}</p>
        <p className="mt-1 text-sm text-stone-700">{say(words.whatIsHere)}</p>
        <Button className="mt-3" onClick={() => openProject()}>
          {say(words.allProjects)}
        </Button>
      </div>
    </div>
  );
}
