import { useLingui } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pluginPage } from '../../lib/workbench-search.ts';
import { usePlugins } from '../../plugins/use-plugins.ts';
import { PageStrip } from '../frame/strip.tsx';

const PROJECTS = 'projects';

/** The projects, and beside them the pages of plugins that are about all of them, such as Calendar. */
export function HomeStrip({
  current,
  children,
}: {
  /** The projects, or the id of a plugin whose page is open. */
  current: string;
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const pages = usePlugins().filter(
    // One that has its button elsewhere is there while it is open.
    ({ id, page }) => page && (page.buttons?.includes('projects') || id === current),
  );
  return (
    <PageStrip
      label={t`Pages`}
      pages={[
        { id: PROJECTS, name: t`Projects` },
        ...pages.map(({ id, name }) => ({ id, name: t(name) })),
      ]}
      current={current}
      onPage={(id) =>
        void navigate(id === PROJECTS ? { to: '/', search: {} } : { ...pluginPage(id), search: {} })
      }
    >
      {children}
    </PageStrip>
  );
}
