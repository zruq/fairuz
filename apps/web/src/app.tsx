import { DirectionProvider } from '@base-ui/react/direction-provider';
import { I18nProvider } from '@lingui/react';
import { RouterProvider } from '@tanstack/react-router';
import { BootGate } from './components/boot-screen.tsx';
import { BrokenScreen } from './components/broken-screen.tsx';
import { Contained } from './components/contained.tsx';
import { ReportDialog } from './components/report/report-dialog.tsx';
import { TextContextMenu } from './components/ui/text-menu.tsx';
import { dirOf, i18n } from './i18n/i18n.ts';
import { useLocaleStore } from './lib/locale.ts';
import { PluginGate } from './plugins/added/start.tsx';
import { setTheApp } from './plugins/api/the-app.ts';
import { OURS } from './plugins/ours.ts';
import { setOurs } from './plugins/plugins.ts';
import { createAppRouter } from './router.tsx';

const appRouter = createAppRouter();
const { queryClient } = appRouter.options.context;
setTheApp({ queryClient, router: appRouter });
setOurs(OURS);

export function App() {
  // Re-renders on a language switch so Base UI (menus, sliders, arrow keys) follows the direction.
  const locale = useLocaleStore((s) => s.resolved);
  return (
    <I18nProvider i18n={i18n}>
      <DirectionProvider direction={dirOf(locale)}>
        <Contained instead={() => <BrokenScreen />}>
          <BootGate>
            <PluginGate queryClient={queryClient}>
              <RouterProvider router={appRouter} />
            </PluginGate>
          </BootGate>
        </Contained>
        {/* Out here for the screens of what failed, which lead to it. */}
        <ReportDialog />
        {/* Out here for the screens of a start that failed, whose details are there to be copied. */}
        <TextContextMenu />
      </DirectionProvider>
    </I18nProvider>
  );
}
