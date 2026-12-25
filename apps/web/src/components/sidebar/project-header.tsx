import { Trans, useLingui } from '@lingui/react/macro';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import {
  useProjectsData,
  useRpcReady,
  useUpdateProjectMutation,
} from '../../state/use-workbench-data.ts';
import { useExportProject } from '../../state/use-export-project.ts';
import { useSettingsNavigation } from '../../state/use-settings-navigation.ts';
import { useStartNewProject } from '../../state/use-start-new-project.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { DeleteProjectDialog } from '../delete-with-contents.tsx';
import { PROJECT_PAGES } from '../overview/project-pages.ts';
import {
  ChevronDownIcon,
  ExportIcon,
  FolderIcon,
  InfoIcon,
  OverviewIcon,
  PlusIcon,
  RenameIcon,
  SettingsIcon,
  ShelfIcon,
  TrashIcon,
} from '../ui/icons.tsx';
import {
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu.tsx';
import { NameInput } from '../ui/name-input.tsx';
import { ProjectCover } from './project-cover.tsx';
import './sidebar.css';

/**
 * The project name is the switcher. Its menu holds All projects, the other projects, New project and
 * the project's actions. It is the sidebar's top row, and in the header of the window while the
 * sidebar is hidden. There it also has the overview and Settings, which are in the sidebar.
 */
export function ProjectHeader({ isInHeader = false }: { isInHeader?: boolean }) {
  const { t } = useLingui();
  const startNewProject = useStartNewProject();
  // `named` gives the focus back to the switcher once the name was changed with the keyboard.
  const [naming, setNaming] = useState<'now' | 'named' | null>(null);
  const switcher = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (naming === 'named') switcher.current?.focus();
  }, [naming]);
  const [deleting, setDeleting] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const ready = useRpcReady();
  const updateProject = useUpdateProjectMutation();
  const { openSettings } = useSettingsNavigation();
  const { openPage } = useTabActions();

  const navigate = useNavigate();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { projects } = useProjectsData();
  const exporting = useExportProject(projectId);
  const activeProject = projects.find((p) => p.id === projectId) ?? null;
  const hasOpenFolder = typeof window !== 'undefined' && Boolean(window.fairuz?.openFolder);

  function openProject(nextProjectId: string | undefined) {
    void navigate({
      to: '/',
      search: () => ({
        projectId: nextProjectId,
        resourceId: undefined,
        threadId: undefined,
        draftThread: false,
        artifactId: undefined,
        itemId: undefined,
        page: 1,
      }),
    });
  }

  const name = activeProject?.name ?? t`Select project`;

  return (
    <div className="relative flex min-w-0 items-center">
      {naming === 'now' && activeProject ? (
        <div
          className={`absolute -inset-y-1 start-0 z-1 flex items-center ${isInHeader ? 'w-64' : 'w-46'}`}
        >
          <NameInput
            name={activeProject.name}
            label={t`Project name`}
            maxLength={120}
            inputRef={nameInput}
            onDone={(next, byKey) => {
              setNaming(byKey ? 'named' : null);
              if (next) updateProject.mutate({ projectId: activeProject.id, name: next });
            }}
            className="fairuz-field h-8 w-full min-w-0 px-2 font-semibold"
          />
        </div>
      ) : null}
      <MenuRoot>
        <MenuTrigger
          ref={switcher}
          // Under the name field it keeps its place, which the closing menu hangs on to.
          className={`side-project ${isInHeader ? 'is-in-header' : ''} ${naming === 'now' ? 'invisible' : ''}`}
        >
          <bdi className="fairuz-title-line min-w-0">{name}</bdi>
          <ChevronDownIcon size={12} />
        </MenuTrigger>
        <MenuPopup align="start" className="w-72" finalFocus={() => nameInput.current ?? true}>
          {isInHeader ? (
            <MenuItem onClick={() => openPage('overview')}>
              <OverviewIcon size={16} />
              {t(PROJECT_PAGES.overview.name)}
            </MenuItem>
          ) : null}
          <MenuItem onClick={() => openProject(undefined)}>
            <ShelfIcon size={16} />
            <Trans>All projects</Trans>
          </MenuItem>
          <MenuSeparator />
          <div className="max-h-58 overflow-y-auto">
            <MenuRadioGroup value={projectId} onValueChange={(id: string) => openProject(id)}>
              {projects.map((p) => (
                <MenuRadioItem key={p.id} value={p.id} icon={<ProjectCover project={p} />}>
                  <bdi className="fairuz-title-line">{p.name}</bdi>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </div>
          <MenuItem onClick={startNewProject}>
            <PlusIcon size={16} />
            <Trans>New project</Trans>
          </MenuItem>
          {projectId ? (
            <>
              <MenuSeparator />
              <MenuItem disabled={!ready || !activeProject} onClick={() => setNaming('now')}>
                <RenameIcon size={16} />
                <Trans>Rename</Trans>
              </MenuItem>
              <MenuItem disabled={!ready || !activeProject} onClick={() => openPage('about')}>
                <InfoIcon size={16} />
                <Trans>About this project</Trans>
              </MenuItem>
              <MenuItem disabled={exporting.isPending} onClick={() => void exporting.run()}>
                <ExportIcon size={16} />
                <Trans>Export project as Markdown</Trans>
              </MenuItem>
              {hasOpenFolder ? (
                <MenuItem onClick={() => void window.fairuz?.openFolder?.()}>
                  <FolderIcon size={16} />
                  <Trans>Show data folder</Trans>
                </MenuItem>
              ) : null}
              <MenuSeparator />
              <MenuItem
                disabled={!ready || !activeProject}
                onClick={() => setDeleting(true)}
                danger
              >
                <TrashIcon size={16} />
                <Trans>Delete project…</Trans>
              </MenuItem>
            </>
          ) : null}
          {isInHeader ? (
            <>
              <MenuSeparator />
              <MenuItem onClick={() => openSettings()}>
                <SettingsIcon size={16} />
                <Trans>Settings</Trans>
              </MenuItem>
            </>
          ) : null}
        </MenuPopup>
      </MenuRoot>

      {deleting && activeProject ? (
        <DeleteProjectDialog project={activeProject} onClose={() => setDeleting(false)} />
      ) : null}

      {exporting.said ? (
        <div role="status" className="min-w-0 truncate px-2 text-2xs text-correct">
          {exporting.said}
        </div>
      ) : null}
    </div>
  );
}
