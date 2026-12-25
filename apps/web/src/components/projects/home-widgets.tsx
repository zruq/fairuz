import { Trans, useLingui } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import { pluginPage } from '../../lib/workbench-search.ts';
import { PluginPart } from '../../plugins/plugin-part.tsx';
import { useHomeWidgets } from '../../plugins/use-plugins.ts';
import { Button } from '../ui/button.tsx';

/**
 * What plugins show on Projects Home, each in a card of its own. One that draws nothing is
 * hidden by `projects.css`, and then the projects have the whole row.
 */
export function HomeWidgets({
  pointed,
  day,
  pickDay,
}: {
  /** The project that is pointed at. */
  pointed: string | null;
  /** The day whose work is shown. */
  day: string;
  /** Null goes back to today. */
  pickDay: (day: string | null) => void;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const widgets = useHomeWidgets();
  // The one for the days comes first, below the work of the day.
  const inOrder = widgets.toSorted(
    (a, b) => Number(b.homeWidget.picksDay ?? false) - Number(a.homeWidget.picksDay ?? false),
  );
  return (
    <aside
      aria-label={t({ message: 'Overview', comment: 'Beside the list of projects: what is to do' })}
      className="ov-stack projects-widgets"
    >
      {inOrder.map(({ id, name, page, homeWidget }) => (
        <section key={id} aria-label={t(name)} className="ov-card">
          <header>
            <h2>{t(name)}</h2>
            <div>
              {page ? (
                <Button
                  variant="ghost"
                  onClick={() => void navigate({ ...pluginPage(id), search: {} })}
                >
                  <Trans comment="Goes from the first few of a list to all of them">Show all</Trans>
                </Button>
              ) : null}
            </div>
          </header>
          <div className="projects-widget">
            <PluginPart
              pluginId={id}
              // Without what picks the day there would be no way back to today.
              onError={homeWidget.picksDay ? () => pickDay(null) : undefined}
            >
              {homeWidget.picksDay ? (
                <homeWidget.View projectId={pointed} day={day} pickDay={pickDay} />
              ) : (
                <homeWidget.View projectId={pointed} day={day} />
              )}
            </PluginPart>
          </div>
        </section>
      ))}
    </aside>
  );
}
