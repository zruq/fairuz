import { Combobox } from '@base-ui/react/combobox';
import { Toolbar } from '@base-ui/react/toolbar';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { ProviderId } from '@fairuz/contracts';
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  effortHint,
  effortLabel,
  type ModelEffortOption,
  type ModelGroup,
} from '../../lib/model-groups.ts';
import {
  byService,
  firstTab,
  listPickerModels,
  type PickerModel,
  type PickerProvider,
  type PickerTab,
} from '../../lib/model-picker.ts';
import { isMac, MOD } from '../../lib/shortcuts.ts';
import { Button, buttonLook } from '../ui/button.tsx';
import { CheckIcon, ChevronDownIcon, PlusIcon, StarIcon } from '../ui/icons.tsx';
import { ProviderIcon } from '../ui/provider-icon.tsx';
import { Scale } from '../ui/scale.tsx';

/*
 * The model picker: one menu with a search, a tab for each AI, its models, and how hard the chosen
 * one thinks. With a single AI there are no tabs.
 */

const TOGGLE_OLDER_KEY = 'toggle-older';
const CUSTOM_MODEL_KEY = 'custom-model';
/** Models reachable with Ctrl/Cmd and a digit. */
const JUMP_COUNT = 9;
const LET_GO_MS = 150;

const LINE = 'mx-2.25 my-1 h-px shrink-0 bg-tint';

/** Ctrl or Cmd is down. */
function useModHeld(): boolean {
  const [isHeld, setHeld] = useState(false);
  useEffect(() => {
    const follow = (e: globalThis.KeyboardEvent) => setHeld(isMac ? e.metaKey : e.ctrlKey);
    const letGo = () => setHeld(false);
    window.addEventListener('keydown', follow);
    window.addEventListener('keyup', follow);
    window.addEventListener('blur', letGo);
    return () => {
      window.removeEventListener('keydown', follow);
      window.removeEventListener('keyup', follow);
      window.removeEventListener('blur', letGo);
    };
  }, []);
  return isHeld;
}

/** The logo of an AI; the one that is open has its name too, for which there is room only once. */
function Tab({
  name,
  isOpen,
  onOpen,
  children,
}: {
  name: string;
  isOpen: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <Toolbar.Button
      aria-label={name}
      aria-pressed={isOpen}
      title={isOpen ? undefined : name}
      onClick={onOpen}
      className={`fairuz-tab ${isOpen ? 'min-w-0 px-2' : 'w-7 shrink-0 px-0'}`}
    >
      {children}
      {isOpen ? <bdi className="truncate">{name}</bdi> : null}
    </Toolbar.Button>
  );
}

function ModelRow({
  model,
  selected,
  isUsual,
  starred,
  starOnHover,
  hasLogo,
  hasService,
  isUnderTab,
  jumpLabel,
  onToggleStar,
}: {
  model: PickerModel;
  selected: boolean;
  /** New chats start with it. */
  isUsual: boolean;
  starred: boolean;
  /** In Favorites every row is starred, so the star shows only on hover. */
  starOnHover: boolean;
  /** Among the models of other AIs. */
  hasLogo: boolean;
  /** Says which service it is of, for a row that is not under its name. */
  hasService: boolean;
  /** The open tab has the stronger tint. */
  isUnderTab: boolean;
  jumpLabel: string | null;
  onToggleStar: () => void;
}) {
  const { t } = useLingui();
  const { provider, group } = model;
  const starLabel = starred ? t`Remove from favorites` : t`Add to favorites`;
  return (
    <Combobox.Item
      value={model.key}
      title={group.description}
      className={`group fairuz-row ${
        isUnderTab
          ? 'data-selected:bg-chosen-wide data-selected:text-stone-950'
          : 'data-selected:bg-chosen data-selected:text-chosen-words'
      }`}
    >
      {hasLogo ? <ProviderIcon providerId={provider.id} size={14} /> : null}
      <span className="flex min-w-0 flex-1 items-center gap-1">
        <span className="truncate" dir="ltr">
          {group.label}
        </span>
        <span className="sr-only">{provider.name}</span>
        {group.key ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={starLabel}
            aria-pressed={starred}
            title={starLabel}
            // The search keeps the keyboard.
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              // The row itself would pick the model.
              e.stopPropagation();
              onToggleStar();
            }}
            className={`grid size-5 shrink-0 cursor-pointer place-items-center rounded-lg text-tool hover:bg-tint ${
              starred && !starOnHover
                ? ''
                : 'opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100 pointer-coarse:opacity-100'
            }`}
          >
            <StarIcon size={12} filled={starred} />
          </button>
        ) : null}
      </span>
      {hasService && group.service && !jumpLabel ? (
        <bdi className="max-w-24 shrink-0 truncate text-2xs text-stone-500">{group.service}</bdi>
      ) : null}
      {jumpLabel ? (
        <kbd className="shrink-0 font-sans text-2xs text-stone-500">{jumpLabel}</kbd>
      ) : (
        <>
          {isUsual ? (
            <span className="shrink-0 text-2xs text-stone-500">
              <Trans context="default model">Default</Trans>
            </span>
          ) : null}
          {selected ? <CheckIcon size={14} className="shrink-0" /> : null}
        </>
      )}
    </Combobox.Item>
  );
}

/** The levels of a model, from the least on. The first is null where nobody says which is its default. */
function levelsOf(group: ModelGroup | null): Array<ModelEffortOption | null> {
  const efforts = group?.efforts ?? [];
  return efforts.length > 0 && group?.effortIn === 'setting' && !efforts.some((e) => e.isDefault)
    ? [null, ...efforts]
    : efforts;
}

const sameLevel = (one: ModelEffortOption | null, other: ModelEffortOption | null) =>
  one?.effort === other?.effort;

/** How hard the chosen model thinks, on a scale of the levels it has. */
function Effort({
  providerId,
  group,
  modelLabel,
  effort,
  isLoading,
  isNamed,
  onMove,
  onPick,
}: {
  providerId: ProviderId;
  group: ModelGroup | null;
  modelLabel: string;
  /** Where the knob is, also while it is dragged. */
  effort: ModelEffortOption | null;
  /** Its levels are not known yet. */
  isLoading: boolean;
  /** Says whose it is: the chosen model is not in the list above. */
  isNamed: boolean;
  onMove: (option: ModelEffortOption | null) => void;
  onPick: (option: ModelEffortOption | null) => void;
}) {
  const { t } = useLingui();
  const efforts = group?.efforts ?? [];
  const isOpenEnded = levelsOf(group)[0] === null;
  const optionAt = (stop: number | null) => (stop === null ? null : (efforts[stop] ?? null));
  const stop = efforts.findIndex((e) => sameLevel(e, effort));
  const nameOf = ({ effort: level, isDefault }: ModelEffortOption) =>
    isDefault
      ? t({
          message: `${ph({ effort: effortLabel(level) })} (default)`,
          comment: 'An effort level that the model uses unless another one is chosen',
        })
      : effortLabel(level);

  const heading = isNamed ? (
    <span className="flex min-w-0 items-center gap-1.5">
      <ProviderIcon providerId={providerId} size={14} />
      <span className="truncate" dir="ltr">
        {modelLabel}
      </span>
    </span>
  ) : (
    <span className="shrink-0">
      <Trans context="heading for reasoning effort levels">Effort</Trans>
    </span>
  );
  return (
    <div className="flex h-15 shrink-0 flex-col justify-center gap-1 px-2.25 text-sm text-tint-words">
      {efforts.length === 0 ? (
        <div className="flex items-center gap-2">
          {isNamed || isLoading ? heading : null}
          {isLoading ? null : (
            <span className={`shrink-0 text-stone-500 ${isNamed ? 'ms-auto' : ''}`}>
              <Trans>No effort levels</Trans>
            </span>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            {heading}
            <span className="ms-auto min-w-0 truncate text-2xs text-stone-500">
              {effort?.isDefault ? (
                <Trans context="default effort level">Default</Trans>
              ) : effort && !isNamed ? (
                // The name of the model needs the room.
                effortHint(effort.effort)
              ) : null}
            </span>
            <span className="shrink-0 font-medium">
              {effort ? (
                effortLabel(effort.effort)
              ) : (
                <Trans context="default effort level">Default</Trans>
              )}
            </span>
          </div>
          {efforts.length > 1 || isOpenEnded ? (
            <Scale
              label={t({
                message: `Effort for ${ph({ model: modelLabel })}`,
                comment: 'How hard the model thinks before answering',
              })}
              stops={efforts.map(nameOf)}
              usual={efforts.findIndex((e) => e.isDefault)}
              value={stop < 0 ? null : stop}
              unset={
                isOpenEnded ? t({ message: 'Default', context: 'default effort level' }) : undefined
              }
              onMove={(to) => onMove(optionAt(to))}
              onChange={(to) => onPick(optionAt(to))}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

/** Loading state of one provider's list. */
export interface PickerProviderStatus {
  id: ProviderId;
  isFetching: boolean;
  failed: boolean;
  supportsCustomModel: boolean;
  retry: () => void;
}

export interface ModelPickerProps {
  /** The row that new chats start with, named as the default. Null where that is what is chosen. */
  usualKey: string | null;
  /** Receives focus when the popup opens. */
  searchRef: RefObject<HTMLInputElement | null>;
  providers: PickerProvider[];
  statuses: PickerProviderStatus[];
  activeProviderId: ProviderId;
  /** Key of the model in use; see `pickerKey`. */
  activeKey: string | null;
  activeGroup: ModelGroup | null;
  activeLabel: string;
  activeEffort: ModelEffortOption | null;
  favorites: ReadonlySet<string>;
  onPickModel: (model: PickerModel) => void;
  onPickCustomModel: (providerId: ProviderId, modelId: string) => void;
  onPickEffort: (option: ModelEffortOption | null) => void;
  onToggleFavorite: (model: PickerModel) => void;
  onOpenSettings: () => void;
}

export function ModelPicker({
  usualKey,
  searchRef,
  providers,
  statuses,
  activeProviderId,
  activeKey,
  activeGroup,
  activeLabel,
  activeEffort,
  favorites,
  onPickModel,
  onPickCustomModel,
  onPickEffort,
  onToggleFavorite,
  onOpenSettings,
}: ModelPickerProps) {
  const { t } = useLingui();
  const isModHeld = useModHeld();
  const listRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState('');
  /** Of the list, as it was before the search: over the message box, its top would move otherwise. */
  const [heldHeight, setHeldHeight] = useState<number>();
  const isAlone = providers.length < 2;
  const [openedTab, setOpenedTab] = useState<PickerTab>(() =>
    isAlone ? activeProviderId : firstTab(activeProviderId, activeKey, favorites),
  );
  // Its AI can go while the picker is open, for example when it is signed out somewhere else.
  const isTabThere =
    !isAlone && (openedTab === 'favorites' || providers.some(({ id }) => id === openedTab));
  const tab = isTabThere ? openedTab : activeProviderId;
  const [showOlder, setShowOlder] = useState(activeGroup?.isLegacy === true);
  /** Where the knob is, as long as `activeEffort` does not say it: dragged there, or just let go. */
  const [moving, setMoving] = useState<{
    of: string | null;
    to: ModelEffortOption | null;
    isLetGo: boolean;
  } | null>(null);
  if (
    moving &&
    (moving.of !== activeKey || (moving.isLetGo && sameLevel(moving.to, activeEffort)))
  ) {
    setMoving(null);
  }
  useEffect(() => {
    if (!moving?.isLetGo) return;
    // It shows within a frame or two. If not, it could not be saved, and the old level holds.
    const timer = window.setTimeout(() => setMoving(null), LET_GO_MS);
    return () => window.clearTimeout(timer);
  }, [moving]);
  const effort = moving ? moving.to : activeEffort;
  /** For screen readers, whose place is still the search. */
  const [said, setSaid] = useState('');

  const typed = query.trim();
  const searching = typed.length > 0;
  const { shown, hidden } = listPickerModels({ providers, tab, query, favorites });
  const models = showOlder ? [...shown, ...hidden] : shown;
  const modelByKey = new Map(models.map((model) => [model.key, model]));
  const isMixed = !isAlone && (searching || tab === 'favorites');

  // A search that finds nothing may be the exact ID of a model the provider does not list.
  const customProviderIds = statuses.filter((s) => s.supportsCustomModel).map((s) => s.id);
  const customProviderId =
    customProviderIds.find((id) => id === tab) ??
    customProviderIds.find((id) => id === activeProviderId) ??
    customProviderIds[0];
  const offersCustom = searching && models.length === 0 && customProviderId !== undefined;

  const itemKeys = [
    ...shown.map((model) => model.key),
    ...(hidden.length > 0 ? [TOGGLE_OLDER_KEY] : []),
    ...(showOlder ? hidden.map((model) => model.key) : []),
    ...(offersCustom ? [CUSTOM_MODEL_KEY] : []),
  ];
  const starredIds = new Set([...favorites].map((key) => key.slice(0, key.indexOf(':'))));
  // A search is over all of them, so all of them count as the ones being waited for.
  const shownStatuses = statuses.filter(
    (s) => searching || s.id === tab || (tab === 'favorites' && starredIds.has(s.id)),
  );
  const isLoading = shownStatuses.some((s) => s.isFetching);
  const failed = shownStatuses.filter((s) => s.failed);
  const isActiveListed = providers.some((p) => p.id === activeProviderId && p.groups.length > 0);

  function pick(key: string) {
    if (key === TOGGLE_OLDER_KEY) {
      setShowOlder((open) => !open);
      return;
    }
    if (key === CUSTOM_MODEL_KEY) {
      if (customProviderId) onPickCustomModel(customProviderId, typed);
      return;
    }
    const model = modelByKey.get(key);
    if (model) onPickModel(model);
  }

  function search(value: string) {
    // A list that is still loading is not as high as it will be.
    if (!searching) setHeldHeight(models.length > 0 ? listRef.current?.offsetHeight : undefined);
    setQuery(value);
  }

  function openTab(next: PickerTab) {
    setQuery('');
    setOpenedTab(next);
    // On touch, focusing the search would raise the keyboard on every tap.
    if (!window.matchMedia('(pointer: coarse)').matches) searchRef.current?.focus();
  }

  function pickEffort(to: ModelEffortOption | null) {
    setMoving({ of: activeKey, to, isLetGo: true });
    onPickEffort(to);
  }

  /** ← and → in the empty search change the effort, so the keyboard needs no other place for it. */
  function handleSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (query.length > 0 || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const levels = levelsOf(activeGroup);
    const at = levels.findIndex((level) => sameLevel(level, effort));
    const isForward = (e.key === 'ArrowRight') === (document.dir !== 'rtl');
    const next = levels[at + (isForward ? 1 : -1)];
    if (next === undefined) return;
    pickEffort(next);
    const level = next
      ? effortLabel(next.effort)
      : t({ message: 'Default', context: 'default effort level' });
    setSaid(
      t({
        message: `${ph({ model: activeLabel })}, ${ph({ effort: level })} effort`,
        comment: 'The chosen model and how hard it thinks, e.g. “Gemini Neon, High effort”',
      }),
    );
  }

  function handleJump(e: KeyboardEvent<HTMLDivElement>) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !/^[1-9]$/.test(e.key)) return;
    e.preventDefault();
    const model = models[Number(e.key) - 1];
    if (model) pick(model.key);
  }

  const rowOf = (model: PickerModel) => {
    const index = models.indexOf(model);
    return (
      <ModelRow
        key={model.key}
        model={model}
        selected={model.key === activeKey}
        isUsual={model.key === usualKey}
        starred={favorites.has(model.key)}
        starOnHover={tab === 'favorites' && !searching}
        hasLogo={isMixed}
        hasService={isMixed || searching || favorites.has(model.key)}
        isUnderTab={!isAlone}
        jumpLabel={isModHeld && index < JUMP_COUNT ? `${MOD}${index + 1}` : null}
        onToggleStar={() => onToggleFavorite(model)}
      />
    );
  };

  const notes = (
    <>
      {failed.map((status) => (
        <div key={status.id} className="flex h-7 items-center gap-2 ps-2.25 text-sm text-stone-600">
          {isMixed ? <ProviderIcon providerId={status.id} size={14} /> : null}
          <span className="min-w-0 truncate">
            <Trans>Couldn’t load models</Trans>
          </span>
          <Button variant="ghost" onClick={status.retry} className="ms-auto">
            <Trans>Retry</Trans>
          </Button>
        </div>
      ))}
      {models.length === 0 && failed.length === 0 && !offersCustom ? (
        <p className="px-2.25 py-1 text-sm text-stone-500">
          {isLoading ? (
            <Trans>Loading models…</Trans>
          ) : tab === 'favorites' && !searching ? (
            <Trans>No favorites yet</Trans>
          ) : (
            <Trans>No models found</Trans>
          )}
        </p>
      ) : null}
    </>
  );

  return (
    <div
      onKeyDown={handleJump}
      className="flex max-h-(--available-height) w-72 max-w-full flex-col p-1"
    >
      <Combobox.Root<string>
        inline
        open
        autoHighlight={searching}
        filter={null}
        items={itemKeys}
        value={activeKey}
        onValueChange={(key) => {
          if (key !== null) pick(key);
        }}
        inputValue={query}
        onInputValueChange={(value, { reason }) => {
          // Picking a row would otherwise write its key into the search box.
          if (reason === 'input-change' || reason === 'input-clear') search(value);
        }}
      >
        <Combobox.Input
          ref={searchRef}
          aria-label={t`Search models`}
          placeholder={t`Search models…`}
          onKeyDown={handleSearchKeyDown}
          className="fairuz-field w-full shrink-0 px-2.25"
        />
        {isAlone ? null : (
          <Toolbar.Root
            aria-label={t`AI provider`}
            className="mt-1 flex shrink-0 items-center gap-0.5"
          >
            <Tab
              name={t`Favorites`}
              isOpen={!searching && tab === 'favorites'}
              onOpen={() => openTab('favorites')}
            >
              <StarIcon size={15} filled className="shrink-0" />
            </Tab>
            {providers.map((provider) => (
              <Tab
                key={provider.id}
                name={provider.name}
                isOpen={!searching && tab === provider.id}
                onOpen={() => openTab(provider.id)}
              >
                <ProviderIcon providerId={provider.id} />
              </Tab>
            ))}
            <Toolbar.Button
              aria-label={t`Add an AI`}
              title={t`Add an AI`}
              onClick={onOpenSettings}
              {...buttonLook({ variant: 'ghost', alone: true })}
              className="fairuz-btn ms-auto"
            >
              <PlusIcon size={16} />
            </Toolbar.Button>
          </Toolbar.Root>
        )}
        <div
          ref={listRef}
          style={searching ? { height: heldHeight } : undefined}
          // One height for every tab, so that nothing moves from one to the next.
          // `relative` for the words that only screen readers get: they would be placed on the page.
          className={`relative mt-1 min-h-14 overflow-y-auto overscroll-contain ${isAlone ? 'max-h-50' : 'h-50'}`}
        >
          {/* Out of the list, which holds nothing but options. */}
          {models.length === 0 ? notes : null}
          <Combobox.List aria-label={t`Models`}>
            {searching || tab === 'favorites'
              ? shown.map(rowOf)
              : byService(shown, favorites).map(({ service, models: ofService }, i) =>
                  service === null ? (
                    ofService.map(rowOf)
                  ) : (
                    <Combobox.Group key={`${i} ${service}`}>
                      <Combobox.GroupLabel className="truncate px-2.25 pt-2 pb-0.5 text-2xs text-stone-500">
                        <bdi>{service}</bdi>
                      </Combobox.GroupLabel>
                      {ofService.map(rowOf)}
                    </Combobox.Group>
                  ),
                )}
            {hidden.length > 0 ? (
              <Combobox.Item
                value={TOGGLE_OLDER_KEY}
                aria-expanded={showOlder}
                className="fairuz-row gap-1.5 text-quiet"
              >
                <Trans>Older models</Trans>
                <ChevronDownIcon size={11} className={showOlder ? 'rotate-180' : ''} />
              </Combobox.Item>
            ) : null}
            {showOlder ? hidden.map(rowOf) : null}
            {offersCustom ? (
              <Combobox.Item value={CUSTOM_MODEL_KEY} className="fairuz-row">
                <ProviderIcon providerId={customProviderId} size={14} />
                <span className="truncate">
                  <Trans comment="Uses a model ID typed in the search box">Use “{typed}”</Trans>
                </span>
              </Combobox.Item>
            ) : null}
          </Combobox.List>
          {models.length > 0 ? notes : null}
        </div>
      </Combobox.Root>
      {isAlone ? (
        <>
          <div aria-hidden className={LINE} />
          <button type="button" onClick={onOpenSettings} className="fairuz-row shrink-0">
            <Trans>Add an AI</Trans>
          </button>
        </>
      ) : null}
      <div aria-hidden className={LINE} />
      <Effort
        providerId={activeProviderId}
        group={activeGroup}
        modelLabel={activeLabel}
        effort={effort}
        isLoading={
          !isActiveListed && statuses.some((s) => s.id === activeProviderId && s.isFetching)
        }
        isNamed={!models.some((model) => model.key === activeKey)}
        onMove={(to) => setMoving({ of: activeKey, to, isLetGo: false })}
        onPick={pickEffort}
      />
      <span role="status" className="sr-only">
        {said}
      </span>
    </div>
  );
}
