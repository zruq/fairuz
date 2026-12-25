import { Popover } from '@base-ui/react/popover';
import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { AiChoice, ProviderId } from '@fairuz/contracts';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import {
  chooseEffort,
  chooseModel,
  effortLabel,
  findModelSelection,
  groupModelsByEffort,
  type ModelChoice,
  type ModelGroup,
} from '../../lib/model-groups.ts';
import { favoriteKeys, pickerKey, toggleFavorite } from '../../lib/model-picker.ts';
import { formatModelLabel, providerShortName } from '../../lib/provider-names.ts';
import { settingsAt } from '../../lib/workbench-search.ts';
import { useDefaultAi } from '../../state/chat-ai.ts';
import { isProviderReady, resolveEffectiveModelId } from '../../state/provider-selection.ts';
import {
  useEffectiveProvider,
  useProviderCatalogs,
  useSettingsData,
  useUpdateSettingsMutation,
} from '../../state/use-workbench-data.ts';
import { buttonLook } from '../ui/button.tsx';
import { ChevronDownIcon } from '../ui/icons.tsx';
import { ProviderIcon } from '../ui/provider-icon.tsx';
import { ModelPicker } from './model-picker.tsx';

/** A row for a model the provider does not list: a typed ID, or its default when it names none. */
function unlistedGroup(modelId: string | null, label: string): ModelGroup {
  return {
    key: modelId ?? '',
    label,
    efforts: [],
    effortIn: 'setting',
    defaultVariantId: modelId ?? '',
    isDefault: false,
  };
}

const TRIGGER_CLASSES = {
  composer:
    'group flex max-w-56 min-w-0 cursor-pointer @max-[26rem]:max-w-44 items-center h-7 gap-1.5 rounded-control px-1.5 text-xs text-quiet hover:bg-tint hover:text-tint-words disabled:cursor-default disabled:text-off-words data-popup-open:bg-tint',
  field:
    'fairuz-field flex max-w-64 min-w-0 cursor-pointer items-center gap-1.5 pe-2.25 disabled:cursor-default',
  button: 'fairuz-btn max-w-64 min-w-0',
};

/**
 * The model button and the picker it opens: bare in the composer, where it names the provider with
 * its logo, as a `field` beside a provider that is already named (Settings), or as a `button` among
 * others. It shows `ai`, and whoever has it says what a choice changes: one chat, or what new ones
 * start with.
 */
export function ModelSelector({
  ai,
  onChoose,
  disabled = false,
  variant = 'composer',
  ignoresSame = false,
  onOpenChange,
}: {
  ai: AiChoice;
  onChoose: (ai: AiChoice) => void;
  disabled?: boolean;
  /**
   * Picking what is shown already is no choice. Otherwise it is one: what is shown can stand in for
   * an AI that is not ready.
   */
  ignoresSame?: boolean;
  /** The picker opened or closed. It stays open after a choice. */
  onOpenChange?: (isOpen: boolean) => void;
  variant?: keyof typeof TRIGGER_CLASSES;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const [open, setIsOpen] = useState(false);
  const setOpen = (isOpen: boolean) => {
    setIsOpen(isOpen);
    onOpenChange?.(isOpen);
  };
  // Beside a provider that is named already, and where new chats' own choice is made.
  const isField = variant === 'field';
  const searchRef = useRef<HTMLInputElement | null>(null);
  const { providers, settings } = useEffectiveProvider();
  const { ai: usual } = useDefaultAi();
  const updateSettings = useUpdateSettingsMutation();

  // The one that is shown stays while it is looked at again.
  const readyIds = providers
    .filter((provider) => isProviderReady(provider) || provider.id === ai.providerId)
    .map((provider) => provider.id);
  // Listing a CLI's models starts it, so that waits until the picker opens. The one shown has to be
  // named before that: the default was asked at startup (`useModelsAtStart`), a chat's own is now.
  // Before the settings are in, it is not known yet which one that is.
  const { isSettled } = useSettingsData();
  const isSignedIn = (id: ProviderId) =>
    isSettled &&
    providers.some(({ health }) => health.providerId === id && health.authStatus === 'ready');
  const catalogs = useProviderCatalogs(
    readyIds,
    (id) => open || (id === ai.providerId && isSignedIn(id)),
  );

  /** A provider's rows, and which of them (and which level) the learner has chosen. */
  const entries = catalogs.map((catalog) => {
    const { providerId, models, defaultModelId } = catalog;
    const listed = groupModelsByEffort(models, defaultModelId);
    const own = providerId === ai.providerId ? ai : null;
    // Of the others, what Settings have.
    const savedModelId = own ? own.model : resolveEffectiveModelId({ providerId, settings });
    const rowOf = (chosenModelId: string | null, chosenEffort: string | null) => {
      const modelId = chosenModelId ?? defaultModelId;
      const selection = findModelSelection(listed, modelId, chosenEffort);
      const group = selection.group ?? unlistedGroup(modelId, formatModelLabel(modelId, models));
      return { ...selection, group, isListed: selection.group !== null };
    };
    const savedEffort = (own ? own.effort : settings.preferredEfforts[providerId]) ?? null;
    const { group, effort, isListed } = rowOf(savedModelId, savedEffort);
    // What new chats start with is marked. In Settings that is the one being chosen.
    const usualRow =
      !isField && usual?.providerId === providerId ? rowOf(usual.model, usual.effort) : null;
    // The provider's default has its own row only when no listed model carries the badge.
    const unlisted = [
      ...(isListed ? [] : [group]),
      ...(!usualRow || usualRow.isListed || usualRow.group.key === group.key
        ? []
        : [usualRow.group]),
    ];
    return {
      catalog,
      provider: {
        id: providerId,
        name: providerShortName(providerId),
        groups: listed.length > 0 ? [...unlisted, ...listed] : listed,
      },
      group,
      effort,
      usualKey: usualRow?.group.key ? pickerKey(providerId, usualRow.group.key) : null,
      // The level the learner asked for, as opposed to one that is merely the default.
      chosenEffort:
        savedEffort ?? (isListed && group.effortIn === 'modelId' ? (effort?.effort ?? null) : null),
    };
  });
  const active = entries.find((entry) => entry.provider.id === ai.providerId);
  if (!active) return null;

  function save(providerId: ProviderId, choice: ModelChoice) {
    onChoose({ providerId, model: choice.modelId, effort: choice.effort });
  }

  const modelLabel = active.group.label;
  // Beside its logo, a provider that has not said which model it runs goes by its own name.
  const buttonLabel = !isField && !active.group.key ? active.provider.name : modelLabel;
  const effortName = active.effort ? effortLabel(active.effort.effort) : null;
  const fullLabel = effortName
    ? t({
        message: `${ph({ model: modelLabel })}, ${ph({ effort: effortName })} effort`,
        comment: 'The chosen model and how hard it thinks, e.g. “Gemini Neon, High effort”',
      })
    : buttonLabel;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        disabled={disabled}
        aria-label={t`Model: ${fullLabel}`}
        title={t({
          message: `${ph({ provider: active.provider.name })} · ${ph({ model: effortName ? fullLabel : modelLabel })}`,
          comment: 'Tooltip on the model button: the AI service, then the model',
        })}
        className={TRIGGER_CLASSES[variant]}
        {...(variant === 'button' && buttonLook({ variant: 'ghost', icon: true, more: true }))}
      >
        {isField ? null : <ProviderIcon providerId={ai.providerId} size={14} />}
        <span className="truncate" dir="ltr">
          {buttonLabel}
        </span>
        {effortName ? <span className="shrink-0 text-stone-500">{effortName}</span> : null}
        {variant === 'composer' ? null : (
          <ChevronDownIcon size={11} className="shrink-0 text-tool" />
        )}
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner
          side={variant === 'composer' ? 'top' : 'bottom'}
          align={variant === 'button' ? 'center' : 'end'}
          sideOffset={6}
          collisionPadding={8}
          // Over the composer rather than squeezed above it when the window is short.
          collisionAvoidance={{ side: variant === 'button' ? 'flip' : 'shift', align: 'shift' }}
          className="z-50 outline-none"
        >
          <Popover.Popup
            aria-label={t`Choose a model`}
            initialFocus={searchRef}
            className="max-w-[calc(100vw-1rem)] origin-(--transform-origin) fairuz-sheet overflow-hidden transition-[scale,opacity] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none"
          >
            <ModelPicker
              searchRef={searchRef}
              usualKey={entries.find((entry) => entry.usualKey)?.usualKey ?? null}
              providers={entries.map((entry) => entry.provider)}
              statuses={catalogs.map((catalog) => ({ id: catalog.providerId, ...catalog }))}
              activeProviderId={ai.providerId}
              activeKey={pickerKey(ai.providerId, active.group.key)}
              activeGroup={active.group}
              activeLabel={modelLabel}
              activeEffort={active.effort}
              favorites={favoriteKeys(settings.favoriteModels)}
              onPickModel={({ provider, group }) => {
                const entry = entries.find((e) => e.provider.id === provider.id);
                if (!entry) return;
                // Whether by name or as the default.
                if (ignoresSame && entry === active && group.key === active.group.key) return;
                const choice = group.key
                  ? chooseModel(group, entry.chosenEffort, entry.catalog.defaultModelId)
                  : { modelId: null, effort: null };
                save(provider.id, choice);
              }}
              onPickCustomModel={(providerId, modelId) => {
                save(providerId, { modelId, effort: null });
                setOpen(false);
              }}
              onPickEffort={(option) => {
                if (ignoresSame && option?.effort === active.effort?.effort) return;
                save(
                  ai.providerId,
                  chooseEffort(active.group, option, active.catalog.defaultModelId),
                );
              }}
              onToggleFavorite={(model) =>
                updateSettings.mutate({
                  favoriteModels: toggleFavorite(settings.favoriteModels, model),
                })
              }
              onOpenSettings={() => {
                setOpen(false);
                void navigate({ ...settingsAt('ai'), search: (prev) => prev });
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
