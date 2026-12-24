import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import type { ProviderModelOption } from '@fairuz/contracts';
import { i18n } from '../i18n/i18n.ts';

type KnownEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

const EFFORT_ORDER: readonly string[] = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] satisfies KnownEffort[];

/** Effort level names, as shown in the model picker and on its button. */
const EFFORT_LABELS = {
  none: msg({ message: 'None', context: 'reasoning effort' }),
  minimal: msg({ message: 'Minimal', context: 'reasoning effort' }),
  low: msg({ message: 'Low', context: 'reasoning effort' }),
  medium: msg({ message: 'Medium', context: 'reasoning effort' }),
  high: msg({ message: 'High', context: 'reasoning effort' }),
  xhigh: msg({
    message: 'Extra high',
    context: 'reasoning effort',
    comment: 'One step above High, below Max; keep it short',
  }),
  max: msg({ message: 'Max', context: 'reasoning effort' }),
} satisfies Record<KnownEffort, MessageDescriptor>;

/** One plain line per level, beside its name in the model picker. */
const EFFORT_HINTS = {
  none: msg`Answers right away`,
  minimal: msg`Barely thinks first`,
  low: msg`Quick answers`,
  medium: msg({ message: 'Balanced', context: 'reasoning effort' }),
  high: msg`Thinks longer`,
  xhigh: msg`Thinks much longer`,
  max: msg`Thinks as long as it needs`,
} satisfies Record<KnownEffort, MessageDescriptor>;

function isKnownEffort(effort: string): effort is KnownEffort {
  return Object.hasOwn(EFFORT_LABELS, effort);
}

/** The level's name in the active UI language; a level Fairuz does not know keeps its own name. */
export function effortLabel(effort: string): string {
  return isKnownEffort(effort)
    ? i18n._(EFFORT_LABELS[effort])
    : effort.charAt(0).toUpperCase() + effort.slice(1);
}

export function effortHint(effort: string): string | undefined {
  return isKnownEffort(effort) ? i18n._(EFFORT_HINTS[effort]) : undefined;
}

const EFFORT_LABEL_SUFFIX_RE = /\s*\((none|minimal|low|medium|high|xhigh|extra|max)\)\s*$/i;
const EFFORT_ID_SUFFIX_RE = /-(none|minimal|low|medium|high|xhigh|max)$/i;

function normalizeEffortToken(raw: string): string {
  const lower = raw.toLowerCase();
  return lower === 'extra' ? 'xhigh' : lower;
}

/** Position on the known scale; -1 for a level Fairuz does not know. */
function effortRank(effort: string): number {
  return EFFORT_ORDER.indexOf(effort);
}

export interface ModelEffortOption {
  /** Show it with `effortLabel(effort)`, so it follows the UI language. */
  effort: string;
  modelId: string;
  isDefault: boolean;
}

export interface ModelGroup {
  key: string;
  label: string;
  description?: string;
  /** Which service it is of, where one AI app reaches several. */
  service?: string;
  efforts: ModelEffortOption[];
  /**
   * How a level is sent: as part of the model ID (Antigravity's `…-high`), or next to it (Claude
   * and Codex, where every level shares one `modelId`).
   */
  effortIn: 'modelId' | 'setting';
  defaultVariantId: string;
  isDefault: boolean;
  isLegacy?: boolean;
}

/** What gets saved for a provider: null means "the provider's default". */
export interface ModelChoice {
  modelId: string | null;
  effort: string | null;
}

interface ParsedModelEntry {
  model: ProviderModelOption;
  baseLabel: string;
  baseId: string;
  effort: string | null;
}

/**
 * One group per model. A model that lists its own `efforts` is a group as is. Otherwise collapses
 * effort variants of the same model (e.g. `Gemini Neon (Low/Medium/High/XHigh)`) into a single
 * group with selectable efforts. Non-effort parentheticals such as
 * `Orchestrator (Neon)` or `Orchestrator (Carbon)` stay ungrouped.
 */
export function groupModelsByEffort(
  models: readonly ProviderModelOption[],
  defaultModelId: string | null,
): ModelGroup[] {
  const entries: ParsedModelEntry[] = models.map((model) => {
    if (model.efforts?.length) {
      return { model, baseLabel: model.label, baseId: model.id, effort: null };
    }
    const labelMatch = EFFORT_LABEL_SUFFIX_RE.exec(model.label);
    if (labelMatch?.[1]) {
      const baseLabel = model.label.slice(0, labelMatch.index).trim();
      const idMatch = EFFORT_ID_SUFFIX_RE.exec(model.id);
      const baseId = idMatch ? model.id.slice(0, idMatch.index) : model.id;
      return { model, baseLabel, baseId, effort: normalizeEffortToken(labelMatch[1]) };
    }
    const idMatch = EFFORT_ID_SUFFIX_RE.exec(model.id);
    if (idMatch?.[1]) {
      return {
        model,
        baseLabel: model.label,
        baseId: model.id.slice(0, idMatch.index),
        effort: normalizeEffortToken(idMatch[1]),
      };
    }
    return { model, baseLabel: model.label, baseId: model.id, effort: null };
  });

  // Only group entries that share a base label (or base ID when label lacks parenthetical)
  // and have >= 2 distinct effort levels.
  // The same name at two services is two models.
  const bucketOf = ({ model, baseLabel, baseId }: ParsedModelEntry) =>
    EFFORT_LABEL_SUFFIX_RE.test(model.label)
      ? `label:${model.service ?? ''}:${baseLabel.toLowerCase()}`
      : `id:${baseId.toLowerCase()}`;
  const buckets = new Map<string, ParsedModelEntry[]>();
  for (const entry of entries) {
    if (!entry.effort) continue;
    const key = bucketOf(entry);
    const list = buckets.get(key) ?? [];
    list.push(entry);
    buckets.set(key, list);
  }

  const emittedBuckets = new Set<string>();
  const groups: ModelGroup[] = [];

  for (const entry of entries) {
    if (entry.effort) {
      const key = bucketOf(entry);
      const bucket = buckets.get(key) ?? [];
      const distinctEfforts = new Set(bucket.map((item) => item.effort));
      if (distinctEfforts.size >= 2) {
        if (emittedBuckets.has(key)) continue;
        emittedBuckets.add(key);

        const efforts: ModelEffortOption[] = bucket
          .map((item) => ({
            effort: item.effort!,
            modelId: item.model.id,
            isDefault: item.model.id === defaultModelId,
          }))
          .sort((a, b) => effortRank(a.effort) - effortRank(b.effort));

        const defaultOpt =
          efforts.find((e) => e.isDefault) ??
          efforts.find((e) => e.effort === 'high') ??
          efforts.find((e) => e.effort === 'medium') ??
          efforts[0]!;

        groups.push({
          key: entry.baseId,
          label: entry.baseLabel,
          ...(entry.model.description ? { description: entry.model.description } : {}),
          ...(entry.model.service ? { service: entry.model.service } : {}),
          efforts,
          effortIn: 'modelId',
          defaultVariantId: defaultOpt.modelId,
          isDefault: efforts.some((e) => e.isDefault),
        });
        continue;
      }
    }

    groups.push({
      key: entry.model.id,
      label: entry.model.label,
      ...(entry.model.description ? { description: entry.model.description } : {}),
      ...(entry.model.service ? { service: entry.model.service } : {}),
      efforts: (entry.model.efforts ?? []).map((effort) => ({
        effort,
        modelId: entry.model.id,
        isDefault: effort === entry.model.defaultEffort,
      })),
      effortIn: 'setting',
      defaultVariantId: entry.model.id,
      isDefault: entry.model.id === defaultModelId,
      ...(entry.model.isLegacy ? { isLegacy: true } : {}),
    });
  }

  return groups;
}

/**
 * The group and level in use. `savedEffort` only matters for models whose level is a setting; with
 * none saved, the level is the provider's default, or null when the provider does not name one.
 */
export function findModelSelection(
  groups: readonly ModelGroup[],
  activeModelId: string | null,
  savedEffort: string | null = null,
): { group: ModelGroup | null; effort: ModelEffortOption | null } {
  if (!activeModelId) return { group: null, effort: null };
  for (const group of groups) {
    if (group.effortIn === 'setting') {
      if (group.defaultVariantId !== activeModelId) continue;
      const effort =
        group.efforts.find((e) => e.effort === savedEffort) ??
        group.efforts.find((e) => e.isDefault) ??
        null;
      return { group, effort };
    }
    const effort = group.efforts.find((e) => e.modelId === activeModelId);
    if (effort) return { group, effort };
  }
  return { group: null, effort: null };
}

/** The group's level nearest to `preferred`, or null when nothing compares to it. */
function closestEffort(group: ModelGroup, preferred: string | null): ModelEffortOption | null {
  if (preferred === null) return null;
  const exact = group.efforts.find((e) => e.effort === preferred);
  if (exact) return exact;
  const target = effortRank(preferred);
  if (target < 0) return null;
  let best: ModelEffortOption | null = null;
  let bestDistance = Infinity;
  for (const option of group.efforts) {
    const rank = effortRank(option.effort);
    if (rank < 0) continue;
    const distance = Math.abs(rank - target);
    // On a tie the lower level wins: levels run low to high, so it comes first.
    if (distance < bestDistance) {
      best = option;
      bestDistance = distance;
    }
  }
  return best;
}

/** What to save when a level of `group` is picked; null picks the provider's own default level. */
export function chooseEffort(
  group: ModelGroup,
  option: ModelEffortOption | null,
  defaultModelId: string | null,
): ModelChoice {
  const modelId = option?.modelId ?? group.defaultVariantId;
  return {
    modelId: modelId === defaultModelId ? null : modelId,
    effort: group.effortIn === 'setting' ? (option?.effort ?? null) : null,
  };
}

/** What to save when `group` is picked, keeping the learner's effort as closely as it can. */
export function chooseModel(
  group: ModelGroup,
  preferredEffort: string | null,
  defaultModelId: string | null,
): ModelChoice {
  return chooseEffort(group, closestEffort(group, preferredEffort), defaultModelId);
}
