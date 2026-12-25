import { useEffect } from 'react';
import { useLingui } from '@lingui/react/macro';
import { useSearch } from '@tanstack/react-router';
import { LastChange } from '../components/days/last-change.tsx';
import { BackTo } from '../components/frame/back-to.tsx';
import { HomeStrip } from '../components/projects/home-strip.tsx';
import { useTabActions } from '../state/use-workbench-tabs.ts';
import { useProjectsData } from '../state/use-workbench-data.ts';
import { PluginPart } from './plugin-part.tsx';
import { usePlugins } from './use-plugins.ts';

/**
 * The page of a plugin in the frame of the projects, with a way back from what was moved there to
 * another day. One of a plugin that is off leads back to the app.
 */
export function PluginPageView({ pluginId }: { pluginId: string }) {
  const page = usePlugins().find(({ id }) => id === pluginId)?.page;
  if (!page) return <BackToApp />;
  return (
    <main className="frame relative" data-alone data-contained>
      <HomeStrip current={pluginId}>
        <BackToProject />
      </HomeStrip>
      <div className="min-h-0 flex-1">
        {/* One that stopped says nothing about the next. */}
        <PluginPart key={pluginId} pluginId={pluginId}>
          <page.View />
        </PluginPart>
      </div>
      <LastChange />
    </main>
  );
}

/** For who came from a project, as from its study plan. */
function BackToProject() {
  const { t } = useLingui();
  const { goToFocused } = useTabActions();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { projects } = useProjectsData();
  if (!projectId) return null;
  const name = projects.find(({ id }) => id === projectId)?.name;
  return <BackTo place={name ?? t`Projects`} onClick={() => goToFocused()} />;
}

function BackToApp() {
  const { goToFocused } = useTabActions();
  useEffect(() => goToFocused(true), [goToFocused]);
  return null;
}
