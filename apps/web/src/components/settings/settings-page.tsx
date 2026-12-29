import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useShownLocation } from '../../lib/shown-location.ts';
import {
  pluginInSettings,
  pluginPage,
  type PluginRef,
  readSettingsPlace,
  SETTINGS_PAGES,
  settingsAt,
  type SettingsPageId,
  type SettingsPlace,
} from '../../lib/workbench-search.ts';
import { useDefaultAi } from '../../state/chat-ai.ts';
import { useSettingsNavigation } from '../../state/use-settings-navigation.ts';
import { useProjectsData } from '../../state/use-workbench-data.ts';
import { BackTo } from '../frame/back-to.tsx';
import { PageStrip } from '../frame/strip.tsx';
import { GeneralSettings } from './general-settings.tsx';
import { PluginPage } from './plugin-page.tsx';
import { PluginShelf } from './plugin-shelf.tsx';
import { ProviderList } from './provider-list.tsx';
import { SettingsCard } from './settings-section.tsx';
import { ShortcutsPage } from './shortcuts-page.tsx';
import { TutorNote } from './tutor-note.tsx';

const PAGES = {
  general: msg({ message: 'General', comment: 'A page of Settings: theme, language, updates' }),
  ai: msg({
    message: 'AI',
    comment: 'A page of Settings: which AI answers, and what it knows of you',
  }),
  plugins: msg`Plugins`,
  shortcuts: msg({ message: 'Shortcuts', comment: 'A page of Settings: keyboard shortcuts' }),
} satisfies Record<SettingsPageId, MessageDescriptor>;

/**
 * Settings: a few pages, one at a time, in the frame and the cards of a project. Which one is
 * in the address. Everything saves itself.
 */
export function SettingsPage() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const { hash } = useShownLocation();
  const { page, plugin } = readSettingsPlace(hash);
  const place = plugin ? pluginInSettings(plugin) : page;
  const pane = useKeyboardPlace(place);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  // Where they came from stays the same: closing Settings leads back there.
  const go = (next: SettingsPlace) =>
    navigate({ ...settingsAt(next), search: (prev) => prev, state: (prev) => prev });
  const openPlugin = (one: PluginRef) => void go(pluginInSettings(one));
  return (
    <main className="frame" data-alone data-contained>
      <h1 className="sr-only">
        <Trans>Settings</Trans>
      </h1>
      <PageStrip
        label={t`Settings`}
        pages={SETTINGS_PAGES.map((id) => ({ id, name: t(PAGES[id]) }))}
        current={page}
        onPage={(id) => void go(id)}
      >
        {/* Before the way back, which is in the same place on every page. */}
        <span ref={setBar} className="frame-end-more" />
        <BackButton />
      </PageStrip>
      <div
        // Each page starts at its top.
        key={place}
        ref={pane}
        data-scrolls
        className="ov"
      >
        <div className="ov-page">
          {plugin ? (
            <PluginPage
              plugin={plugin}
              bar={bar}
              onShelf={() => void go('plugins')}
              onPlugin={openPlugin}
              onUpdates={() => void go('updates')}
              onOpen={(id) => void navigate({ ...pluginPage(id), search: (prev) => prev })}
            />
          ) : page === 'plugins' ? (
            <PluginShelf bar={bar} onOpen={openPlugin} />
          ) : page === 'ai' ? (
            <AiSettings />
          ) : page === 'shortcuts' ? (
            <ShortcutsPage />
          ) : (
            <GeneralSettings />
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * What had the keyboard goes with a page. So it is at the first title of the next one, or on the way
 * back from a plugin at its card, which is in sight again with that. Where cards have no title over
 * them, it is at the first one. The tabs stay, and keep it.
 */
function useKeyboardPlace(place: SettingsPlace) {
  const pane = useRef<HTMLDivElement>(null);
  const last = useRef(place);
  useEffect(() => {
    const from = last.current;
    last.current = place;
    if (from === place || document.activeElement !== document.body) return;
    const cards = [...(pane.current?.querySelectorAll<HTMLElement>('[data-plugin]') ?? [])];
    const card = cards.find((one) => one.dataset.plugin === from);
    (card ?? pane.current?.querySelector<HTMLElement>('h2[tabindex], h2 > button'))?.focus();
  }, [place]);
  return pane;
}

/** Leads back to where they came from, and says where that is. */
function BackButton() {
  const { t } = useLingui();
  const { cameFrom, leaveSettings } = useSettingsNavigation();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { projects } = useProjectsData();
  const project = projects.find((p) => p.id === projectId);
  const place = cameFrom ? t(cameFrom.name) : (project?.name ?? t`Projects`);
  return <BackTo place={place} onClick={leaveSettings} />;
}

/** Which AI answers, and what it knows of the learner. */
function AiSettings() {
  const { t } = useLingui();
  const { ai } = useDefaultAi();
  return (
    <div className="ov-cards">
      <SettingsCard
        className="is-wide set-ais"
        // Without any to choose, the list says what to do first.
        title={
          ai ? (
            <Trans comment="Heading over a list of AI services, such as Claude and ChatGPT, to choose one">
              New chats start with
            </Trans>
          ) : (
            t(PAGES.ai)
          )
        }
        end={
          ai ? (
            <span className="ov-meta me-2.5">
              <Trans comment="The AI that new chats start with">
                You can change it in any chat.
              </Trans>
            </span>
          ) : null
        }
      >
        <ProviderList />
      </SettingsCard>
      <SettingsCard id="about-you" className="set-about" title={<Trans>About you</Trans>}>
        <p>
          <Trans>Fairuz reads this before answering, in every project.</Trans>
        </p>
        <TutorNote />
      </SettingsCard>
    </div>
  );
}
