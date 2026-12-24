import type { ProviderModelOption } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import {
  chooseEffort,
  chooseModel,
  effortLabel,
  findModelSelection,
  groupModelsByEffort,
} from './model-groups.ts';

const AGY_SAMPLE: ProviderModelOption[] = [
  { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
  { id: 'gemini-4-neon-xhigh', label: 'Gemini Neon (XHigh)' },
  { id: 'gemini-4-neon-medium', label: 'Gemini Neon (Medium)' },
  { id: 'gemini-4-neon-low', label: 'Gemini Neon (Low)' },
  { id: 'gemini-4-carbon-medium', label: 'Gemini Carbon (Medium)' },
  { id: 'gemini-4-carbon-high', label: 'Gemini Carbon (High)' },
  { id: 'gemini-4-carbon-low', label: 'Gemini Carbon (Low)' },
  { id: 'gemini-helium-high', label: 'Gemini Helium (High)' },
  { id: 'gemini-helium-xhigh', label: 'Gemini Helium (XHigh)' },
  { id: 'gemini-helium-medium', label: 'Gemini Helium (Medium)' },
  { id: 'gemini-helium-low', label: 'Gemini Helium (Low)' },
  { id: 'gemini-4-hydrogen-high', label: 'Gemini Hydrogen (High)' },
  { id: 'gemini-4-hydrogen-xhigh', label: 'Gemini Hydrogen (XHigh)' },
  { id: 'gemini-4-hydrogen-medium', label: 'Gemini Hydrogen (Medium)' },
  { id: 'gemini-4-hydrogen-low', label: 'Gemini Hydrogen (Low)' },
  { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
  { id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)' },
  { id: 'claude-opus-5-5-low', label: 'Claude Opus 5.5 (Low)' },
  { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
  { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
  { id: 'claude-sonnet-5-5-low', label: 'Claude Sonnet 5.5 (Low)' },
  { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
  { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
];

describe('groupModelsByEffort', () => {
  it('collapses Antigravity effort variants into 8 groups and keeps Orchestrator entries ungrouped', () => {
    const groups = groupModelsByEffort(AGY_SAMPLE, 'gemini-4-neon-high');
    expect(groups.map((g) => g.label)).toEqual([
      'Gemini Neon',
      'Gemini Carbon',
      'Gemini Helium',
      'Gemini Hydrogen',
      'Orchestrator (Neon)',
      'Orchestrator (Carbon)',
      'Claude Opus 5.5',
      'Claude Sonnet 5.5',
    ]);

    const neon = groups[0]!;
    expect(neon.isDefault).toBe(true);
    expect(neon.defaultVariantId).toBe('gemini-4-neon-high');
    expect(neon.efforts.map((e) => e.effort)).toEqual(['low', 'medium', 'high', 'xhigh']);
    expect(neon.efforts.find((e) => e.isDefault)?.modelId).toBe('gemini-4-neon-high');

    const orchNeon = groups[4]!;
    expect(orchNeon.efforts).toEqual([]);
    expect(orchNeon.isDefault).toBe(false);

    const sonnet = groups[7]!;
    expect(sonnet.efforts.map((e) => e.effort)).toEqual(['low', 'medium', 'high']);
    expect(sonnet.isDefault).toBe(false);
  });

  it('finds grouped and ungrouped selections accurately', () => {
    const groups = groupModelsByEffort(AGY_SAMPLE, 'gemini-4-neon-high');
    const neonHigh = findModelSelection(groups, 'gemini-4-neon-high');
    expect(neonHigh.group?.label).toBe('Gemini Neon');
    expect(neonHigh.effort?.effort).toBe('high');
    expect(effortLabel(neonHigh.effort!.effort)).toBe('High');

    const orch = findModelSelection(groups, 'gemini-pro-orchestrator');
    expect(orch.group?.label).toBe('Orchestrator (Carbon)');
    expect(orch.effort).toBeNull();

    const missing = findModelSelection(groups, 'custom-unknown');
    expect(missing).toEqual({ group: null, effort: null });
  });

  it('preserves matching effort, clamps unavailable effort, and falls back to default variant', () => {
    const groups = groupModelsByEffort(AGY_SAMPLE, 'gemini-4-neon-high');
    const sonnet = groups.find((g) => g.label === 'Claude Sonnet 5.5')!;
    const orch = groups.find((g) => g.label === 'Orchestrator (Neon)')!;

    const pick = (group: typeof sonnet, effort: string | null) =>
      chooseModel(group, effort, 'gemini-4-neon-high');
    // The level is part of the model ID, so it is never saved a second time as a setting.
    expect(pick(sonnet, 'high')).toEqual({ modelId: 'claude-sonnet-5-5-high', effort: null });
    expect(pick(sonnet, 'xhigh').modelId).toBe('claude-sonnet-5-5-high');
    expect(pick(sonnet, 'low').modelId).toBe('claude-sonnet-5-5-low');
    expect(pick(sonnet, null).modelId).toBe('claude-sonnet-5-5-high');
    expect(pick(orch, 'xhigh').modelId).toBe('gemini-pro-orchestrator-neon');
    // The provider's default model is saved as "no choice".
    expect(pick(groups[0]!, 'high').modelId).toBeNull();
  });

  describe('models that take their effort as a setting', () => {
    const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
    const groups = groupModelsByEffort(
      [
        { id: 'opus', label: 'Opus 5.6', efforts: LEVELS, defaultEffort: 'medium' },
        { id: 'claude-opus-4-6', label: 'Opus 4.6', efforts: ['low', 'high'], isLegacy: true },
        { id: 'claude-haiku-4-5', label: 'Haiku 4.5', isLegacy: true },
        { id: 'gpt-x', label: 'GPT X', efforts: ['low', 'ultra'] },
      ],
      'opus',
    );
    const [opus, oldOpus, oldHaiku, gpt] = groups as [
      (typeof groups)[0],
      (typeof groups)[0],
      (typeof groups)[0],
      (typeof groups)[0],
    ];

    it('gives each model its own row with the levels it reports', () => {
      expect(groups.map((g) => g.label)).toEqual(['Opus 5.6', 'Opus 4.6', 'Haiku 4.5', 'GPT X']);
      expect(opus.efforts.map((e) => e.effort)).toEqual(LEVELS);
      expect(opus.efforts.every((e) => e.modelId === 'opus')).toBe(true);
      expect(opus.isDefault).toBe(true);
      expect(oldOpus.isLegacy).toBe(true);
      expect(oldHaiku.efforts).toEqual([]);
      expect(effortLabel('ultra')).toBe('Ultra');
    });

    it('shows the saved level, else the default, else none', () => {
      expect(findModelSelection(groups, 'opus', 'max').effort?.effort).toBe('max');
      expect(findModelSelection(groups, 'opus', null).effort?.effort).toBe('medium');
      expect(findModelSelection(groups, 'opus', 'gone').effort?.effort).toBe('medium');
      expect(findModelSelection(groups, 'claude-opus-4-6', null)).toEqual({
        group: oldOpus,
        effort: null,
      });
    });

    it('saves the level next to the model, and keeps it as closely as the next model allows', () => {
      const max = opus.efforts.find((e) => e.effort === 'max')!;
      expect(chooseEffort(opus, max, 'opus')).toEqual({ modelId: null, effort: 'max' });
      expect(chooseEffort(oldOpus, null, 'opus')).toEqual({
        modelId: 'claude-opus-4-6',
        effort: null,
      });
      expect(chooseModel(oldOpus, 'max', 'opus').effort).toBe('high');
      expect(chooseModel(oldOpus, 'medium', 'opus').effort).toBe('low');
      expect(chooseModel(oldHaiku, 'max', 'opus').effort).toBeNull();
      expect(chooseModel(gpt, 'ultra', 'opus').effort).toBe('ultra');
      expect(chooseModel(opus, 'ultra', 'opus').effort).toBeNull();
      // Never chosen stays never chosen: the provider's default keeps applying.
      expect(chooseModel(oldOpus, null, 'opus').effort).toBeNull();
    });
  });

  it('keeps single-entry models with parentheticals ungrouped', () => {
    const groups = groupModelsByEffort(
      [
        { id: 'only-one-high', label: 'Only One (High)' },
        { id: 'gpt-4.1-mini', label: 'gpt-4.1-mini' },
      ],
      'gpt-4.1-mini',
    );
    expect(groups).toEqual([
      {
        key: 'only-one-high',
        label: 'Only One (High)',
        efforts: [],
        effortIn: 'setting',
        defaultVariantId: 'only-one-high',
        isDefault: false,
      },
      {
        key: 'gpt-4.1-mini',
        label: 'gpt-4.1-mini',
        efforts: [],
        effortIn: 'setting',
        defaultVariantId: 'gpt-4.1-mini',
        isDefault: true,
      },
    ]);
  });
});
