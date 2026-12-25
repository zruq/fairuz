import type { AddedPlugin } from '@fairuz/contracts';
import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { Button } from '../../components/ui/button.tsx';
import { pluginInSettings } from '../../lib/workbench-search.ts';
import { useSettingsNavigation } from '../../state/use-settings-navigation.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { isLoaded } from '../plugins.ts';
import { useAddedPlugins } from './use-added-plugins.ts';
import { textIn } from './words.ts';

/** The ones that the window says are off since their files changed, until that is closed. */
export const useTurnedOff = create<{ plugins: readonly AddedPlugin[] }>()(() => ({ plugins: [] }));

/** They have read why these are off, so the next start says nothing. */
async function told(plugins: readonly AddedPlugin[]): Promise<void> {
  const seen = plugins.flatMap(({ id, files }) => (files === null ? [] : [{ id, files }]));
  try {
    await getReadyRpcClient().pluginsTold({ plugins: seen });
  } catch (err) {
    // Then it is said once more.
    console.warn('[fairuz] the server does not know that this was read:', err);
  }
}

/** One line below the header, once for each change. Settings goes on saying it. */
export function TurnedOffLine() {
  const { t } = useLingui();
  const { openSettings } = useSettingsNavigation();
  const said = useTurnedOff((s) => s.plugins);
  useEffect(() => {
    if (said.length > 0) void told(said);
  }, [said]);
  // One that was turned on again or removed meanwhile is settled, wherever that was done.
  const now = useAddedPlugins({ enabled: said.length > 0 })?.plugins;
  const isStillOff = ({ id }: AddedPlugin) =>
    now === undefined || now.some((p) => p.id === id && p.offByChange !== null);
  const plugins = said.filter(isStillOff);

  const [first] = plugins;
  if (!first) return null;
  const close = () => useTurnedOff.setState({ plugins: [] });
  const name = first.json ? textIn(first.json.name) : first.id;
  const count = plugins.length;
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 border-y border-stone-200 bg-white px-4 py-1.5 text-sm text-stone-800"
    >
      <span className="min-w-0">
        {count === 1
          ? t`“${ph({ name })}” was turned off because its files changed.`
          : t({
              message: plural(count, {
                one: '# plugin was turned off because its files changed.',
                other: '# plugins were turned off because their files changed.',
              }),
            })}
      </span>
      <span className="flex shrink-0 gap-1">
        <Button
          onClick={() => {
            close();
            openSettings(
              count === 1 ? pluginInSettings({ id: first.id, isAdded: true }) : 'plugins',
            );
          }}
        >
          <Trans>Open settings</Trans>
        </Button>
        <Button variant="ghost" onClick={close}>
          <Trans>Dismiss</Trans>
        </Button>
      </span>
    </div>
  );
}

/** The same beside the plugin in Settings, for as long as it is off for that. */
export function WhyItIsOff({ plugin }: { plugin: AddedPlugin }) {
  const { id, offByChange } = plugin;
  const words = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const element = words.current;
    if (!element || offByChange === null) return;
    // Only what they had before their eyes needs no line, now or at the next start.
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      if (offByChange === 'new') void told([plugin]);
      useTurnedOff.setState(({ plugins }) => ({ plugins: plugins.filter((p) => p.id !== id) }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [plugin, id, offByChange]);

  if (offByChange === null) return null;
  return (
    <p ref={words} className="mt-1 text-sm text-pretty text-stone-900">
      {/* What the window has of it goes on until that starts again. */}
      {isLoaded(id) ? (
        <Trans>Its files changed, so it will be off when Fairuz starts again.</Trans>
      ) : (
        <Trans>Turned off because its files changed.</Trans>
      )}
    </p>
  );
}
