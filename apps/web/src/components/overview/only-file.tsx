import { useLingui } from '@lingui/react/macro';
import { useSearch } from '@tanstack/react-router';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { useResourcesData } from '../../state/use-workbench-data.ts';
import type { OverviewSection } from '../../lib/workbench-search.ts';
import { ResourceIcon } from '../resource-icon.tsx';
import { PROJECT_PAGES } from './project-pages.ts';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon, FilesIcon } from '../ui/icons.tsx';
import {
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu.tsx';

/** Narrows a page of the project to what is about one file. At the end of the tabs. */
export function OnlyFile({ projectId, page }: { projectId: string; page: OverviewSection }) {
  const { t } = useLingui();
  const onlyFile = useSearch({ from: '__root__', select: (s) => s.onlyFile });
  const { resources } = useResourcesData(projectId);
  const { openPage } = useTabActions();
  const only = resources.find(({ id }) => id === onlyFile);
  const filesName = t(PROJECT_PAGES.files.name);
  // Of one file it would say nothing, and nothing on this page is about a file.
  if ((resources.length < 2 && !only) || page === 'about') return null;
  const all = t({
    message: 'From all files',
    comment:
      'Choice in a menu of files: shows things from every file, and not from one alone. Also on its button',
  });
  return (
    <MenuRoot>
      <MenuTrigger
        aria-label={only ? `${filesName}: ${only.title}` : all}
        title={only ? undefined : all}
        render={
          <Button
            variant="ghost"
            icon={<FilesIcon size={15} />}
            more={<ChevronDownIcon size={12} />}
            className={only ? 'is-file' : 'is-file is-idle'}
          />
        }
      >
        <bdi className="fairuz-title-line">{only?.title ?? all}</bdi>
      </MenuTrigger>
      <MenuPopup align="end" className="max-h-(--available-height) overflow-y-auto">
        <MenuRadioGroup
          value={only?.id ?? ''}
          onValueChange={(id: string) => openPage(page, id || undefined)}
        >
          <MenuRadioItem value="" icon={<FilesIcon size={16} />}>
            {all}
          </MenuRadioItem>
          <MenuSeparator />
          {resources.map((file) => (
            <MenuRadioItem
              key={file.id}
              value={file.id}
              icon={<ResourceIcon kind={file.kind} size={16} />}
            >
              <bdi className="fairuz-title-line">{file.title}</bdi>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </MenuRoot>
  );
}
