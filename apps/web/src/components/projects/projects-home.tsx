import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { SETTINGS_SHORTCUT } from '../../lib/shortcuts.ts';
import { settingsAt } from '../../lib/workbench-search.ts';
import { useHomeWidgets } from '../../plugins/use-plugins.ts';
import { askForProject } from '../../state/load-project.ts';
import { useDayNow } from '../../state/use-day-now.ts';
import { useStartNewProject } from '../../state/use-start-new-project.ts';
import {
  useEffectiveProvider,
  useProjectsData,
  useRefreshProjects,
  useSettingsData,
} from '../../state/use-workbench-data.ts';
import { DaysContext } from '../days/days-context.ts';
import { LastChange } from '../days/last-change.tsx';
import { useDaysState } from '../days/use-days-state.ts';
import '../overview/overview.css';
import { useDayFormat } from '../../lib/day-format.ts';
import { Button } from '../ui/button.tsx';
import {
  ChevronDownIcon,
  ClockIcon,
  DeadlineIcon,
  PlusIcon,
  SettingsIcon,
  TextIcon,
} from '../ui/icons.tsx';
import { MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRoot, MenuTrigger } from '../ui/menu.tsx';
import { DayWork } from './day-work.tsx';
import { HomeWidgets } from './home-widgets.tsx';
import { HomeStrip } from './home-strip.tsx';
import { LastProject } from './last-project.tsx';
import { ProjectList } from './project-list.tsx';
import { type ProjectOrder, rowsOf, sortRows } from './project-rows.ts';
import { useStandings } from './standings.ts';
import './projects.css';

/** With fewer projects the list says how the next one begins. */
const FEW = 4;

/**
 * Every project on one page, laid out as the page of a project: the one that was open
 * last, the work of the day beside it, and under them the others and what plugins show there.
 */
export function ProjectsHome() {
  const { projects, query } = useProjectsData();
  const days = useDaysState({ withoutOver: true });
  const { today } = days;
  const { standings, isSettled } = useStandings(useDayNow());
  const settings = useSettingsData();
  useRefreshProjects();
  const { locale } = useDayFormat();
  const [pointed, setPointed] = useState<string | null>(null);
  const [order, setOrder] = useState<ProjectOrder>('opened');
  const [picked, setPicked] = useState<{ day: string; on: string } | null>(null);
  const rows = rowsOf(projects, standings, days.sources, today);
  const hasDeadlines = rows.some(({ deadlines }) => deadlines.length > 0);
  const hasDays = days.sources.length > 0;

  // The next morning starts on today again. So it does without a widget to pick a day with.
  const canPick = useHomeWidgets().some(({ homeWidget }) => homeWidget.picksDay);
  const day = canPick && picked?.on === today ? picked.day : today;
  const queryClient = useQueryClient();
  // Read as soon as it is pointed at, so that it opens at once.
  const point = (projectId: string | null) => {
    setPointed(projectId);
    if (projectId) void askForProject(queryClient, projectId);
  };
  const pickDay = (next: string | null) => setPicked(next ? { day: next, on: today } : null);

  // Together, so that the page is not drawn once without its plans and again with them, nor with
  // what a plugin shows that is off.
  if (query.isPending || !days.isSettled || !isSettled || !settings.isSettled) return null;
  // Projects that came before stay when asking again fails.
  const failed = query.data === undefined;
  // They come last opened first.
  const last = rows[0];
  const others = sortRows(rows.slice(1), order, locale);
  return (
    <DaysContext value={days}>
      <main className="frame projects-home" data-alone data-contained>
        <HomeStrip current="projects">
          {others.length > 1 ? (
            <Sorting order={order} hasDeadlines={hasDeadlines} onOrder={setOrder} />
          ) : null}
          <StripEnd hasNew={!failed} />
        </HomeStrip>
        <div className="ov">
          <div className="ov-page">
            <NoProvider />
            {failed ? (
              <section className="ov-card projects-failed">
                <Trans>Couldn’t load your projects.</Trans>
                <Button onClick={() => void query.refetch()}>
                  <Trans>Try again</Trans>
                </Button>
              </section>
            ) : (
              <div className="ov-cards">
                {last ? <LastProject row={last} isAlone={!hasDays} onPoint={point} /> : null}
                {hasDays ? <DayWork info={days.on(day)} onToday={() => setPicked(null)} /> : null}
                {others.length > 0 || rows.length < FEW ? (
                  <ProjectList rows={others} hasNew={rows.length < FEW} onPoint={point} />
                ) : null}
                <HomeWidgets pointed={pointed} day={day} pickDay={pickDay} />
              </div>
            )}
          </div>
        </div>
        <LastChange />
      </main>
    </DaysContext>
  );
}

function StripEnd({ hasNew }: { hasNew: boolean }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const startNewProject = useStartNewProject();
  return (
    <>
      <Button
        icon={<SettingsIcon size={16} />}
        variant="ghost"
        title={t({
          message: `Settings (${ph({ shortcut: SETTINGS_SHORTCUT })})`,
          comment: 'shortcut is a keyboard shortcut such as Ctrl+,',
        })}
        onClick={() => void navigate({ to: '/settings', search: (prev) => prev })}
      >
        <Trans>Settings</Trans>
      </Button>
      {hasNew ? (
        <Button
          icon={<PlusIcon size={16} />}
          variant="ghost"
          className="is-main"
          onClick={startNewProject}
        >
          <Trans>New project</Trans>
        </Button>
      ) : null}
    </>
  );
}

function Sorting({
  order,
  hasDeadlines,
  onOrder,
}: {
  order: ProjectOrder;
  hasDeadlines: boolean;
  onOrder: (order: ProjectOrder) => void;
}) {
  const { t } = useLingui();
  const names: Record<ProjectOrder, string> = {
    opened: t({ message: 'Last opened', comment: 'Column of a table of projects: when' }),
    name: t({ message: 'Name', comment: 'Order of a list of projects' }),
    deadline: t({
      message: 'Next deadline',
      comment: 'Order of a list of projects: such as of an exam',
    }),
  };
  const icons = {
    opened: <ClockIcon size={16} />,
    name: <TextIcon size={16} />,
    deadline: <DeadlineIcon size={16} />,
  } satisfies Record<ProjectOrder, unknown>;
  // Without any they are as they were.
  const shown = hasDeadlines || order !== 'deadline' ? order : 'opened';
  return (
    <MenuRoot>
      <MenuTrigger
        aria-label={t({
          message: `Order: ${ph({ order: names[shown] })}`,
          comment: 'Button that sorts the list of projects; order is what they are sorted by',
        })}
        render={<Button variant="ghost" more={<ChevronDownIcon size={12} />} />}
      >
        {names[shown]}
      </MenuTrigger>
      <MenuPopup>
        <MenuRadioGroup value={shown} onValueChange={(next: ProjectOrder) => onOrder(next)}>
          {(['opened', 'name', ...(hasDeadlines ? (['deadline'] as const) : [])] as const).map(
            (one) => (
              <MenuRadioItem key={one} value={one} icon={icons[one]}>
                {names[one]}
              </MenuRadioItem>
            ),
          )}
        </MenuRadioGroup>
      </MenuPopup>
    </MenuRoot>
  );
}

function NoProvider() {
  const navigate = useNavigate();
  const { needsProviderSetup } = useEffectiveProvider();
  if (!needsProviderSetup) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 fairuz-on-amber rounded-sheet bg-amber-50 p-2 ps-4 text-xs text-amber-950">
      <span>
        <Trans>Fairuz needs an AI: set up one that you already use.</Trans>
      </span>
      <Button
        variant="secondary"
        onClick={() => void navigate({ ...settingsAt('ai'), search: (prev) => prev })}
      >
        <Trans>Open settings</Trans>
      </Button>
    </div>
  );
}
