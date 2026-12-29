import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type Resource, shownWebAddress } from '@fairuz/contracts';
import { useSearch } from '@tanstack/react-router';
import { useMemo } from 'react';
import { SETTINGS_SHORTCUT } from '../lib/shortcuts.ts';
import type { OverviewSection } from '../lib/workbench-search.ts';
import { followingInto, useFollowingFiles } from '../state/following-files.ts';
import { useRecentlyOpened } from '../state/recently-opened.ts';
import { useSettingsNavigation } from '../state/use-settings-navigation.ts';
import { useEffectiveProvider } from '../state/use-workbench-data.ts';
import { useTabActions } from '../state/use-workbench-tabs.ts';
import { chatInFront, tabKey, useProjectTabs, visibleTabKeys } from '../state/workbench-tabs.ts';
import { DropToAdd } from './add-files/drop-to-add.tsx';
import { CreateMenu } from './create-menu.tsx';
import { PROJECT_PAGES } from './overview/project-pages.ts';
import { type ChatThing, inSection, sectionOf, type Thing } from './overview/things.ts';
import { useOverviewData } from './overview/use-overview.ts';
import { ResourceIcon } from './resource-icon.tsx';
import { ProjectHeader } from './sidebar/project-header.tsx';
import { ChatRow, FileRow, type RecentThing, RecentRow } from './sidebar/rows.tsx';
import { SideRow, SideSection, useFirst } from './sidebar/sidebar-parts.tsx';
import { Button } from './ui/button.tsx';
import { PlusIcon, SettingsIcon } from './ui/icons.tsx';
import { MenuTrigger } from './ui/menu.tsx';
import { Stone } from './ui/stone.tsx';
import { useWorkbenchDialogs } from './workbench-dialogs-context.tsx';

/** The pages with all of one kind that have a row. Files and chats have a list, which leads there. */
const PAGES = [
  'overview',
  'days',
  'highlights',
  'notes',
  'aids',
  'mistakes',
] as const satisfies readonly OverviewSection[];

const MOST_FILES = 5;
const MOST_CHATS = 6;
const MOST_RECENT = 7;

const keyOfFile = ({ id }: Resource) => tabKey({ kind: 'pdf', id });
const keyOf = ({ key }: Thing) => key;

/**
 * The project sidebar: the pages of the project, and of everything in it what was used
 * last. All the rest is on the pages.
 */
export function ProjectSidebar() {
  const { t } = useLingui();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  return (
    <aside className="side" aria-label={t`Project`}>
      <div className="side-top">
        <ProjectHeader />
        <CreateMenu
          projectId={projectId}
          trigger={
            <MenuTrigger
              aria-label={t({ message: 'New', context: 'create menu' })}
              title={t({ message: 'New', context: 'create menu' })}
              render={<Button variant="ghost" icon={<PlusIcon size={16} />} />}
            />
          }
        />
      </div>
      <DropToAdd className="flex min-h-0 flex-1 flex-col">
        {projectId ? <Lists key={projectId} projectId={projectId} /> : null}
      </DropToAdd>
      <ul className="side-foot">
        <SettingsRow />
      </ul>
    </aside>
  );
}

function Lists({ projectId }: { projectId: string }) {
  const { t } = useLingui();
  const threadId = useSearch({ from: '__root__', select: (s) => s.threadId });
  const { files, things } = useOverviewData(projectId);
  const following = useFollowingFiles(followingInto(projectId));
  const opened = useRecentlyOpened((s) => s.byProject[projectId]);
  const tabs = useProjectTabs(projectId);
  const { openPage } = useTabActions();
  const { openAddFiles } = useWorkbenchDialogs();

  const onScreen = new Set(visibleTabKeys(tabs));
  // Beside what is read it is on screen too, whatever covers its tab.
  if (threadId && chatInFront(tabs) === null) onScreen.add(tabKey({ kind: 'chat', id: threadId }));
  const isOnPage = (page: OverviewSection) => onScreen.has(tabKey({ kind: 'page', id: page }));

  const lists = useMemo(() => {
    const lastUse = (key: string, at: string | null) => {
      const openedAt = opened?.[key] ?? '';
      return at && at > openedAt ? at : openedAt;
    };
    const newest = <T,>(items: readonly T[], when: (item: T) => string) =>
      items.toSorted((a, b) => when(b).localeCompare(when(a)));
    const ofThing = ({ key, at }: Thing) => lastUse(key, at);
    return {
      files: newest(files, (file) => lastUse(keyOfFile(file), file.lastViewedAt)),
      chats: pinnedFirst(newest(inSection(things, 'chats') as ChatThing[], ofThing)),
      recent: pinnedFirst(
        newest(
          things.filter(
            (thing): thing is RecentThing =>
              thing.kind !== 'chat' &&
              thing.kind !== 'highlight' &&
              // One that is over comes back only when they opened it.
              !(thing.kind === 'mistake' && thing.isOver && !opened?.[thing.key]),
          ),
          ofThing,
        ),
      ),
    };
  }, [files, things, opened]);
  const shown = {
    files: useFirst(lists.files, keyOfFile, MOST_FILES),
    chats: pinnedFirst(useFirst(lists.chats, keyOf, MOST_CHATS)),
    recent: pinnedFirst(useFirst(lists.recent, keyOf, MOST_RECENT)),
  };

  return (
    <div className="side-lists">
      <ul aria-label={t`Pages of this project`}>
        {PAGES.map((page) => {
          const { name, Icon } = PROJECT_PAGES[page];
          const isOfOneKind = page !== 'overview' && page !== 'days';
          // Mistakes that are over keep their page, and are not counted.
          const isEmpty = isOfOneKind && !things.some((thing) => sectionOf(thing) === page);
          if (isEmpty) return null;
          return (
            <SideRow
              key={page}
              icon={<Icon size={16} />}
              name={t(name)}
              meta={isOfOneKind ? inSection(things, page).length || null : null}
              isOn={isOnPage(page)}
              onOpen={() => openPage(page)}
            />
          );
        })}
      </ul>

      <SideSection
        name={t({ message: 'Files', context: 'sidebar section' })}
        count={files.length}
        isOn={isOnPage('files')}
        title={t`All files`}
        onAll={() => openPage('files')}
      >
        {following.map((item) => (
          <SideRow
            key={item.id}
            disabled
            icon={<ResourceIcon kind={item.kind} size={16} />}
            name={item.title || (item.kind === 'web' ? shownWebAddress(item.address) : '')}
            meta={
              <>
                <Stone />
                <Trans>Adding…</Trans>
              </>
            }
          />
        ))}
        {shown.files.map((file) => (
          <FileRow key={file.id} file={file} things={things} isOn={onScreen.has(keyOfFile(file))} />
        ))}
        {files.length + following.length === 0 ? (
          <SideRow
            icon={<PlusIcon size={16} />}
            name={t`Add files…`}
            onOpen={() => openAddFiles()}
          />
        ) : null}
      </SideSection>

      {lists.chats.length > 0 ? (
        <SideSection
          name={t`Chats`}
          count={lists.chats.length}
          isOn={isOnPage('chats')}
          title={t`All chats`}
          onAll={() => openPage('chats')}
        >
          {shown.chats.map((thing) => (
            <ChatRow key={thing.key} thing={thing} isOn={onScreen.has(thing.key)} />
          ))}
        </SideSection>
      ) : null}

      {shown.recent.length > 0 ? (
        <SideSection
          name={t({
            message: 'Recently opened',
            comment: 'Heading in the sidebar over notes, quizzes, plans, whiteboards and the like',
          })}
        >
          {shown.recent.map((thing) => (
            <RecentRow key={thing.key} thing={thing} isOn={onScreen.has(thing.key)} />
          ))}
        </SideSection>
      ) : null}
    </div>
  );
}

const isPinned = (thing: Thing): boolean =>
  thing.kind === 'chat' ? thing.thread.pinned : 'artifact' in thing && thing.artifact.pinned;

const pinnedFirst = <T extends Thing>(things: readonly T[]): T[] =>
  things.toSorted((a, b) => Number(isPinned(b)) - Number(isPinned(a)));

/** Under the lists; the amber dot says no AI provider is connected yet. */
function SettingsRow() {
  const { t } = useLingui();
  const { openSettings } = useSettingsNavigation();
  const { needsProviderSetup } = useEffectiveProvider();
  return (
    <SideRow
      icon={<SettingsIcon size={16} />}
      name={t`Settings`}
      title={
        needsProviderSetup
          ? t`Settings: connect an AI provider`
          : t({
              message: `Settings (${ph({ shortcut: SETTINGS_SHORTCUT })})`,
              comment: 'shortcut is a keyboard shortcut such as Ctrl+,',
            })
      }
      meta={
        needsProviderSetup ? (
          <span className="block size-1.5 rounded-full bg-amber-500" aria-hidden />
        ) : null
      }
      onOpen={() => openSettings(needsProviderSetup ? 'ai' : undefined)}
    />
  );
}
