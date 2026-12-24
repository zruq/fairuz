import type { FavoriteModel, ProviderId } from '@fairuz/contracts';
import type { ModelGroup } from './model-groups.ts';

/** One provider's models as the picker lists them. */
export interface PickerProvider {
  id: ProviderId;
  name: string;
  groups: ModelGroup[];
}

export interface PickerModel {
  key: string;
  provider: PickerProvider;
  group: ModelGroup;
}

export type PickerTab = ProviderId | 'favorites';

/** The tab that is open first: where the model in use is, among the starred ones if it is one. */
export function firstTab(
  activeProviderId: ProviderId,
  activeKey: string | null,
  favorites: ReadonlySet<string>,
): PickerTab {
  return activeKey !== null && favorites.has(activeKey) ? 'favorites' : activeProviderId;
}

/** Identifies a model row, and a star, whatever effort is chosen. */
export function pickerKey(providerId: ProviderId, groupKey: string): string {
  return `${providerId}:${groupKey}`;
}

export function favoriteKeys(favorites: readonly FavoriteModel[]): Set<string> {
  return new Set(favorites.map((f) => pickerKey(f.providerId, f.modelId)));
}

export function toggleFavorite(
  favorites: readonly FavoriteModel[],
  { provider, group }: PickerModel,
): FavoriteModel[] {
  const rest = favorites.filter((f) => f.providerId !== provider.id || f.modelId !== group.key);
  return rest.length < favorites.length
    ? rest
    : [...favorites, { providerId: provider.id, modelId: group.key }];
}

/** Rows that follow each other and are of one service. The name is null for none. */
export function byService(
  models: readonly PickerModel[],
  favorites: ReadonlySet<string>,
): Array<{ service: string | null; models: PickerModel[] }> {
  const parts: Array<{ service: string | null; models: PickerModel[] }> = [];
  for (const model of models) {
    // The starred ones are first, whatever they are of.
    const service = favorites.has(model.key) ? null : (model.group.service ?? null);
    const last = parts.at(-1);
    if (last?.service === service) last.models.push(model);
    else parts.push({ service, models: [model] });
  }
  return parts;
}

/**
 * The rows to show: every provider's matches while searching, otherwise the open tab with starred
 * models first. `hidden` are the tab's older models, which wait behind "Older models".
 */
export function listPickerModels({
  providers,
  tab,
  query,
  favorites,
}: {
  providers: readonly PickerProvider[];
  tab: PickerTab;
  query: string;
  favorites: ReadonlySet<string>;
}): { shown: PickerModel[]; hidden: PickerModel[] } {
  const all = providers.flatMap((provider) =>
    provider.groups.map((group) => ({ key: pickerKey(provider.id, group.key), provider, group })),
  );
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length > 0) {
    const matches = all.filter(({ provider, group }) => {
      const text = [
        group.label,
        group.key,
        provider.name,
        group.service ?? '',
        ...group.efforts.map((e) => e.modelId),
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => text.includes(term));
    });
    return { shown: matches, hidden: [] };
  }
  if (tab === 'favorites') {
    return { shown: all.filter((model) => favorites.has(model.key)), hidden: [] };
  }
  const inTab = all.filter((model) => model.provider.id === tab);
  const starred = inTab.filter((model) => favorites.has(model.key));
  const others = inTab.filter((model) => !favorites.has(model.key));
  return {
    shown: [...starred, ...others.filter((model) => !model.group.isLegacy)],
    hidden: others.filter((model) => model.group.isLegacy),
  };
}
