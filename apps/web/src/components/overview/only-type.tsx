import { useLingui } from '@lingui/react/macro';
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { OverviewSection } from '../../lib/workbench-search.ts';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon, OverviewIcon } from '../ui/icons.tsx';
import {
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu.tsx';
import { ThingIcon } from './thing-parts.tsx';
import { inSection, isAbout, type Thing, typeOf } from './things.ts';
import { useOverviewData } from './use-overview.ts';

interface Type {
  type: string;
  name: string;
  /** All of them have the same icon. */
  things: readonly Thing[];
}

/** The types there are among the things of a page, by name, and the one it is narrowed to. */
export function useOnlyType(things: readonly Thing[]): { types: Type[]; only: Type | undefined } {
  const { t } = useLingui();
  const onlyType = useSearch({ from: '__root__', select: (s) => s.onlyType });
  const nameOf = (thing: Thing) =>
    thing.kind === 'item'
      ? t(thing.is.plural)
      : thing.kind === 'quiz'
        ? t({ message: 'Quizzes', comment: 'Filter: shows only the quizzes among the study aids' })
        : t({ message: 'Notes', comment: 'Filter: shows only the notes, and no whiteboards' });
  const types = [...Map.groupBy(things, typeOf)]
    .map(([type, own]) => ({ type, name: nameOf(own[0]!), things: own }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  // It can be one of another page, or one that has gone since.
  const only = types.length > 1 ? types.find(({ type }) => type === onlyType) : undefined;
  return { types, only };
}

/** Narrows the study aids, or the notes and boards, to one type of them. Before the choice of a file. */
export function OnlyType({ projectId, page }: { projectId: string; page: OverviewSection }) {
  return page === 'aids' || page === 'notes' ? (
    <TypeMenu projectId={projectId} page={page} />
  ) : null;
}

function TypeMenu({ projectId, page }: { projectId: string; page: 'aids' | 'notes' }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const onlyFile = useSearch({ from: '__root__', select: (s) => s.onlyFile });
  const { files, things } = useOverviewData(projectId);
  const isNarrowed = files.some(({ id }) => id === onlyFile);
  const { types, only } = useOnlyType(
    inSection(things, page).filter((thing) => !isNarrowed || isAbout(thing, onlyFile!)),
  );
  // Of one type it would say nothing.
  if (types.length < 2) return null;
  const all = t({
    message: 'All types',
    comment:
      'Choice in a menu: shows every type of study aid (quizzes, maps, …) or of note, and not one alone. Also on its button',
  });
  return (
    <MenuRoot>
      <MenuTrigger
        aria-label={only ? undefined : all}
        title={only ? undefined : all}
        render={
          <Button
            variant="ghost"
            icon={<OverviewIcon size={16} />}
            more={<ChevronDownIcon size={12} />}
            className={only ? 'is-type' : 'is-type is-idle'}
          />
        }
      >
        <bdi className="fairuz-title-line">{only?.name ?? all}</bdi>
      </MenuTrigger>
      <MenuPopup align="end" className="max-h-(--available-height) overflow-y-auto">
        <MenuRadioGroup
          value={only?.type ?? ''}
          onValueChange={(type: string) =>
            void navigate({
              to: '.',
              search: (prev) => ({ ...prev, onlyType: type || undefined }),
            })
          }
        >
          <MenuRadioItem value="" icon={<OverviewIcon size={16} />}>
            {all}
          </MenuRadioItem>
          <MenuSeparator />
          {types.map(({ type, name, things: own }) => (
            <MenuRadioItem key={type} value={type} icon={<ThingIcon thing={own[0]!} size={16} />}>
              <span className="flex items-baseline gap-2">
                <bdi className="fairuz-title-line">{name}</bdi>
                <span className="ov-count">{own.length}</span>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </MenuRoot>
  );
}
