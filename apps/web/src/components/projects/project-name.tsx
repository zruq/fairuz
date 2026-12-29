import { ContextMenu } from '@base-ui/react/context-menu';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Project } from '@fairuz/contracts';
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react';
import { useExportProject } from '../../state/use-export-project.ts';
import { useOpenProject } from '../../state/use-open-project.ts';
import { useRpcReady, useUpdateProjectMutation } from '../../state/use-workbench-data.ts';
import { DeleteProjectDialog } from '../delete-with-contents.tsx';
import { Button } from '../ui/button.tsx';
import {
  BookIcon,
  ChatIcon,
  ExportIcon,
  InfoIcon,
  MoreIcon,
  RenameIcon,
  TrashIcon,
} from '../ui/icons.tsx';
import {
  ContextMenuPopup,
  MenuItem,
  MenuPopup,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu.tsx';
import { NameInput } from '../ui/name-input.tsx';
import { useLastPage } from './project-parts.tsx';

/**
 * A project on Projects Home: its name, which opens it from anywhere on `box` and can be changed
 * where it stands, and what can be done with it, behind ⋯ and on a right click.
 */
export function ProjectBox({
  project,
  box,
  children,
}: {
  project: Project;
  /** The card or row. */
  box: ReactElement;
  children: (parts: { name: ReactNode; menu: ReactNode; said: string | null }) => ReactNode;
}) {
  const { t } = useLingui();
  const ready = useRpcReady();
  const rename = useUpdateProjectMutation();
  const openProject = useOpenProject();
  const exporting = useExportProject(project.id);
  const lastPage = useLastPage();
  // `named` gives the focus back to the name once it was changed with the keyboard.
  const [naming, setNaming] = useState<'now' | 'named' | null>(null);
  const [isDeleting, setDeleting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (naming === 'named') button.current?.focus();
  }, [naming]);
  const page = lastPage(project);
  const finalFocus = () => input.current ?? true;

  const items = (
    <>
      {page ? (
        <MenuItem onClick={() => openProject(project, 'reading')}>
          <BookIcon size={16} />
          <Trans comment="Button that opens a file on the page where they stopped">
            Go on reading
          </Trans>
          <small>{page}</small>
        </MenuItem>
      ) : null}
      <MenuItem onClick={() => openProject(project, 'chat')}>
        <ChatIcon size={16} />
        <Trans>New chat</Trans>
      </MenuItem>
      <MenuSeparator />
      <MenuItem disabled={!ready} onClick={() => setNaming('now')}>
        <RenameIcon size={16} />
        <Trans>Rename</Trans>
      </MenuItem>
      <MenuItem disabled={!ready} onClick={() => openProject(project, 'about')}>
        <InfoIcon size={16} />
        <Trans>About this project</Trans>
      </MenuItem>
      <MenuItem disabled={!ready || exporting.isPending} onClick={() => void exporting.run()}>
        <ExportIcon size={16} />
        <Trans>Export project as Markdown</Trans>
      </MenuItem>
      <MenuSeparator />
      <MenuItem disabled={!ready} onClick={() => setDeleting(true)} danger>
        <TrashIcon size={16} />
        <Trans>Delete…</Trans>
      </MenuItem>
    </>
  );
  const name =
    naming === 'now' ? (
      <NameInput
        name={project.name}
        label={t`Project name`}
        maxLength={120}
        inputRef={input}
        onDone={(next, byKey) => {
          setNaming(byKey ? 'named' : null);
          if (next) rename.mutate({ projectId: project.id, name: next });
        }}
        className="projects-name-input"
      />
    ) : (
      <button
        ref={button}
        type="button"
        className="projects-open"
        onClick={() => openProject(project)}
      >
        <bdi>{project.name}</bdi>
      </button>
    );
  const menu = (
    <MenuRoot>
      <MenuTrigger
        aria-label={t({
          message: `Options for ${ph({ title: project.name })}`,
          comment: 'The name of a project',
        })}
        render={<Button variant="ghost" icon={<MoreIcon size={16} />} className="projects-more" />}
      />
      <MenuPopup finalFocus={finalFocus}>{items}</MenuPopup>
    </MenuRoot>
  );
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={box}>
        {children({ name, menu, said: exporting.said })}
      </ContextMenu.Trigger>
      <ContextMenuPopup finalFocus={finalFocus}>{items}</ContextMenuPopup>
      {isDeleting ? (
        <DeleteProjectDialog project={project} onClose={() => setDeleting(false)} />
      ) : null}
    </ContextMenu.Root>
  );
}
