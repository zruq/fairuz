import { Trans, useLingui } from '@lingui/react/macro';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PluginsInHeader } from '../plugins/plugins-in-header.tsx';
import { useLayoutPreferences } from '../state/layout-preferences.ts';
import { isMac, letterOf, SEARCH_KEYS } from '../lib/shortcuts.ts';
import { useShownPath } from '../lib/shown-location.ts';
import { isFullPage, readSettingsPlace } from '../lib/workbench-search.ts';
import { useUpdateState } from '../state/update-state.ts';
import { useSearchRequest } from '../state/search-request.ts';
import { useSettingsNavigation } from '../state/use-settings-navigation.ts';
import { useWorkbenchStore } from '../state/workbench-store.ts';
import { useShowsOnboarding } from '../state/use-shows-onboarding.ts';
import { OnboardingLinks } from './onboarding/onboarding-links.tsx';
import { FairuzMark } from './brand/fairuz-mark.tsx';
import { FairuzWordmark } from './brand/fairuz-wordmark.tsx';
import { isContentEditableTarget } from './composer/composer-keys.ts';
import { SearchPalette } from './search-palette.tsx';
import { ProjectHeader } from './sidebar/project-header.tsx';
import { SearchIcon, SidebarIcon } from './ui/icons.tsx';
import { Button } from './ui/button.tsx';

export function WorkbenchHeader() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const pathname = useShownPath();
  const hash = useLocation({ select: (loc) => loc.hash });
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const [searchOpen, setSearchOpen] = useState(false);
  const searchOpenedFrom = useRef<HTMLElement | null>(null);
  const openSearch = useCallback(() => {
    const focused = document.activeElement;
    const hasCaret = focused instanceof HTMLElement && focused !== document.body;
    searchOpenedFrom.current = hasCaret ? focused : null;
    setSearchOpen(true);
  }, []);

  // A step of a study plan asks for it with the words to look for.
  const searchWords = useSearchRequest((s) => s.words);
  useEffect(() => {
    if (searchWords !== null) openSearch();
  }, [searchWords, openSearch]);
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    useSearchRequest.setState({ words: null });
  }, []);

  const connection = useWorkbenchStore((s) => s.connection);
  const hasUpdate = useUpdateState(
    ({ state }) => state.phase === 'available' || state.phase === 'ready',
  );
  // Meanwhile the mark is the large one on the page, which comes up here when the project opens.
  const showsOnboarding = useShowsOnboarding();

  const onSettings = pathname === '/settings';
  // It is on that page itself.
  const seesUpdate = onSettings && readSettingsPlace(hash).page === 'general';
  // The project sidebar exists only in the open-project workbench.
  const hasSidebar = Boolean(projectId) && !isFullPage(pathname);
  const sidebarOpen = useLayoutPreferences((s) => s.sidebarOpen);
  const toggleSidebar = useLayoutPreferences((s) => s.toggleSidebar);
  const { openSettings, leaveSettings } = useSettingsNavigation();
  const sidebarShortcut = isMac ? '⌘B' : 'Ctrl+B';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && letterOf(e) === 'k') {
        e.preventDefault();
        if (searchOpen) closeSearch();
        else openSearch();
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && letterOf(e) === ',') {
        e.preventDefault();
        closeSearch();
        if (onSettings) leaveSettings();
        else openSettings();
      }
      if (
        hasSidebar &&
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        letterOf(e) === 'b' &&
        !isContentEditableTarget(e.target)
      ) {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    closeSearch,
    hasSidebar,
    leaveSettings,
    onSettings,
    openSearch,
    openSettings,
    searchOpen,
    toggleSidebar,
  ]);

  return (
    <header className="app-titlebar grid h-12 shrink-0 grid-cols-3 items-center gap-4">
      <div className="flex min-w-0 items-center gap-1.5">
        {hasSidebar ? (
          <Button
            variant="ghost"
            icon={<SidebarIcon size={16} />}
            onClick={toggleSidebar}
            aria-label={sidebarOpen ? t`Hide sidebar` : t`Show sidebar`}
            aria-expanded={sidebarOpen}
            title={
              sidebarOpen
                ? t({
                    message: `Hide sidebar (${sidebarShortcut})`,
                    comment: 'sidebarShortcut is a keyboard shortcut such as Ctrl+B',
                  })
                : t({
                    message: `Show sidebar (${sidebarShortcut})`,
                    comment: 'sidebarShortcut is a keyboard shortcut such as Ctrl+B',
                  })
            }
          />
        ) : null}
        {showsOnboarding ? (
          <span className="fairuz-wordmark-place px-2 text-stone-900">
            <FairuzWordmark height={10.5} />
          </span>
        ) : (
          <button
            type="button"
            onClick={() =>
              void navigate({
                to: '/',
                search: () => ({
                  projectId: undefined,
                  resourceId: undefined,
                  threadId: undefined,
                  draftThread: false,
                  artifactId: undefined,
                  itemId: undefined,
                  page: 1,
                }),
              })
            }
            className={`flex cursor-pointer items-center gap-1.5 rounded-control px-2 py-1 text-stone-900 hover:bg-tint ${showsOnboarding === null ? 'invisible' : ''}`}
            title={t`All projects`}
          >
            <FairuzMark size={18} className="fairuz-mark-place" />
            <span className="fairuz-wordmark-place">
              <FairuzWordmark height={10.5} />
            </span>
          </button>
        )}
        {/* The sidebar has its name, and where neither is, the strip leads back to it. */}
        {hasSidebar && !sidebarOpen ? (
          <>
            <span className="text-stone-300" aria-hidden>
              /
            </span>
            <ProjectHeader isInHeader />
          </>
        ) : null}
      </div>

      <button
        type="button"
        onClick={openSearch}
        className={`flex w-full max-w-md min-w-56 cursor-pointer items-center gap-2 rounded-control border border-stone-200 bg-white px-3 py-1.25 text-sm text-stone-500 transition-colors hover:border-stone-300 ${showsOnboarding === false ? '' : 'invisible'}`}
      >
        <SearchIcon size={14} />
        <span className="truncate">
          {projectId ? <Trans>Search or ask…</Trans> : <Trans>Find a project…</Trans>}
        </span>
        <kbd className="ms-auto font-sans text-2xs text-stone-500">{SEARCH_KEYS}</kbd>
      </button>

      <div className="flex min-w-0 items-center justify-end gap-1">
        {showsOnboarding === false ? <PluginsInHeader /> : null}
        {hasUpdate && !seesUpdate ? (
          <Button onClick={() => openSettings('updates')} className="shrink-0">
            <Trans>Update available</Trans>
          </Button>
        ) : null}
        {connection.status === 'connecting' ? (
          <span className="text-xs text-stone-500">
            <Trans>Connecting…</Trans>
          </span>
        ) : connection.status === 'error' ? (
          <span
            className="rounded-full bg-red-100 px-2.5 py-0.5 text-2xs font-medium text-red-800"
            title={t`The app can’t reach its local server. Your data is safe.`}
          >
            <Trans>Not connected</Trans>
          </span>
        ) : null}
        {showsOnboarding ? <OnboardingLinks /> : null}
      </div>

      <SearchPalette
        open={searchOpen}
        words={searchWords}
        onClose={closeSearch}
        openedFrom={searchOpenedFrom}
      />
    </header>
  );
}
