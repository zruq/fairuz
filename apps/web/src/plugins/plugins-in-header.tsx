import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useLocation } from '@tanstack/react-router';
import { Suspense } from 'react';
import { Contained } from '../components/contained.tsx';
import { Button } from '../components/ui/button.tsx';
import { pluginOfPage } from '../lib/workbench-search.ts';
import { useMutation } from '@tanstack/react-query';
import { restartWindow } from './added/restart.ts';
import { useAddedPlugins } from './added/use-added-plugins.ts';
import { textIn } from './added/words.ts';
import { hasAdded } from './plugins.ts';
import { useOwnDataItem } from './items/own-data.ts';
import { TutorChangeButton } from './items/tutor-change.tsx';
import type { Plugin } from './plugin.ts';
import { usePlugins } from './use-plugins.ts';

/** What plugins have in the header of the window, on every page. */
export function PluginsInHeader() {
  const plugins = usePlugins();
  const pageOf = useLocation({ select: ({ pathname }) => pluginOfPage(pathname) });
  return (
    <>
      {plugins.some(({ id, page }) => page && id === pageOf) ? (
        <ChangeOfTutor pluginId={pageOf!} />
      ) : null}
      {hasAdded() ? <LoadAgain /> : null}
      {plugins.map((plugin) =>
        plugin.header ? (
          <Contained
            key={plugin.id}
            pluginId={plugin.id}
            instead={(startAgain) => <Stopped plugin={plugin} onRetry={startAgain} />}
          >
            {/* However much it draws, the header stays as high as it is, and the search in its place. */}
            <div className="flex h-9 max-w-60 min-w-0 items-center-safe gap-2 overflow-clip whitespace-nowrap [overflow-clip-margin:4px] empty:hidden">
              <Suspense fallback={null}>
                <plugin.header.View />
              </Suspense>
            </div>
          </Contained>
        ) : null,
      )}
    </>
  );
}

/**
 * For somebody who writes a plugin while it runs. It does not happen by itself: an agent saves files
 * that are half done, and they may be in the middle of something.
 */
function LoadAgain() {
  const { t } = useLingui();
  const plugins = useAddedPlugins()?.plugins ?? [];
  const changed = plugins.filter(({ isChanged, problem }) => isChanged && problem === null);
  const restart = useMutation({ mutationFn: () => restartWindow() });
  const [one] = changed;
  if (!one) return null;
  const name = one.json ? textIn(one.json.name) : one.id;
  return (
    <Button
      busy={restart.isPending}
      disabled={restart.isPending}
      onClick={() => restart.mutate()}
      // It is what they wait for, so whatever else is there makes room for it.
      className="max-w-72 shrink-0"
    >
      {changed.length > 1
        ? t`Reload plugins`
        : t({
            message: `Reload “${ph({ name })}”`,
            comment: '{name} is a plugin whose files were changed',
          })}
    </Button>
  );
}

/** What the tutor changed in what a plugin keeps for itself is on its page, and so is Undo for it. */
function ChangeOfTutor({ pluginId }: { pluginId: string }) {
  const own = useOwnDataItem(pluginId);
  return own ? <TutorChangeButton item={own.item} /> : null;
}

/** There is no room for more than its name. Settings says what is wrong, and turns it off. */
function Stopped({ plugin, onRetry }: { plugin: Plugin; onRetry: () => void }) {
  const { t } = useLingui();
  const name = t(plugin.name);
  return (
    <Button variant="ghost" onClick={onRetry} title={t`Try again`} className="min-w-0 shrink">
      {t({
        message: `“${ph({ name })}” stopped working.`,
        comment: '{name} is a plugin of the app, e.g. “Whiteboards”',
      })}
    </Button>
  );
}
