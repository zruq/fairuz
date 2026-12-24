import { describe, expect, it } from 'vite-plus/test';
import { groupModelsByEffort } from './model-groups.ts';
import {
  byService,
  favoriteKeys,
  firstTab,
  listPickerModels,
  type PickerProvider,
  type PickerTab,
  toggleFavorite,
} from './model-picker.ts';

const providers: PickerProvider[] = [
  {
    id: 'antigravity_cli',
    name: 'Antigravity',
    groups: groupModelsByEffort(
      [
        { id: 'claude-opus-5-5-low', label: 'Claude Opus 5.5 (Low)' },
        { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
        { id: 'gemini-orchestrator', label: 'Orchestrator' },
      ],
      null,
    ),
  },
  {
    id: 'claude_code',
    name: 'Claude',
    groups: groupModelsByEffort(
      [
        { id: 'opus', label: 'Opus 5.6' },
        { id: 'haiku', label: 'Haiku 5.5' },
        { id: 'claude-opus-5-5', label: 'Opus 5.5', isLegacy: true },
        { id: 'claude-opus-5', label: 'Opus 5', isLegacy: true },
      ],
      'opus',
    ),
  },
];

function labels(tab: PickerTab, query = '', favorites: string[] = []) {
  const { shown, hidden } = listPickerModels({
    providers,
    tab,
    query,
    favorites: new Set(favorites),
  });
  return {
    shown: shown.map((m) => `${m.provider.name}: ${m.group.label}`),
    hidden: hidden.map((m) => m.group.label),
  };
}

describe('listPickerModels', () => {
  it('lists the open tab, starred first, with older models set aside', () => {
    expect(labels('claude_code')).toEqual({
      shown: ['Claude: Opus 5.6', 'Claude: Haiku 5.5'],
      hidden: ['Opus 5.5', 'Opus 5'],
    });
    // A starred older model is one the learner wants at hand.
    expect(labels('claude_code', '', ['claude_code:haiku', 'claude_code:claude-opus-5'])).toEqual({
      shown: ['Claude: Haiku 5.5', 'Claude: Opus 5', 'Claude: Opus 5.6'],
      hidden: ['Opus 5.5'],
    });
  });

  it('searches every provider, older models included, by name, ID and provider', () => {
    expect(labels('claude_code', 'opus 5.5')).toEqual({
      shown: ['Antigravity: Claude Opus 5.5', 'Claude: Opus 5.5'],
      hidden: [],
    });
    expect(labels('claude_code', 'antigravity orch').shown).toEqual(['Antigravity: Orchestrator']);
    expect(labels('claude_code', 'opus-5-5-high').shown).toEqual(['Antigravity: Claude Opus 5.5']);
    expect(labels('claude_code', 'nothing').shown).toEqual([]);
  });
});

describe('firstTab', () => {
  it('is where the model in use is', () => {
    const favorites = new Set(['claude_code:haiku']);
    expect(firstTab('claude_code', 'claude_code:haiku', favorites)).toBe('favorites');
    expect(firstTab('claude_code', 'claude_code:opus', favorites)).toBe('claude_code');
    expect(firstTab('claude_code', null, favorites)).toBe('claude_code');
  });
});

describe('toggleFavorite', () => {
  it('stars a model whatever its effort, and takes the star off again', () => {
    const { shown } = listPickerModels({
      providers,
      tab: 'antigravity_cli',
      query: '',
      favorites: new Set(),
    });
    const starred = toggleFavorite([], shown[0]!);
    expect(starred).toEqual([{ providerId: 'antigravity_cli', modelId: 'claude-opus-5-5' }]);
    expect(labels('favorites', '', [...favoriteKeys(starred)]).shown).toEqual([
      'Antigravity: Claude Opus 5.5',
    ]);
    expect(toggleFavorite(starred, shown[0]!)).toEqual([]);
  });
});

describe('the services behind one AI app', () => {
  const openCode: PickerProvider = {
    id: 'opencode',
    name: 'OpenCode',
    groups: groupModelsByEffort(
      [
        { id: 'ollama/qwen3', label: 'Qwen 3', service: 'Ollama' },
        { id: 'openrouter/a', label: 'A', service: 'OpenRouter' },
        { id: 'openrouter/b', label: 'B', service: 'OpenRouter' },
      ],
      null,
    ),
  };
  const list = (query: string, favorites: ReadonlySet<string>) =>
    listPickerModels({ providers: [openCode], tab: 'opencode', query, favorites }).shown;

  it('each have their models under their name, after the starred ones', () => {
    const parts = (...starred: string[]) => {
      const favorites = new Set(starred);
      return byService(list('', favorites), favorites).map(({ service, models }) => [
        service,
        ...models.map(({ group }) => group.label),
      ]);
    };
    expect(parts()).toEqual([
      ['Ollama', 'Qwen 3'],
      ['OpenRouter', 'A', 'B'],
    ]);
    expect(parts('opencode:openrouter/b')).toEqual([
      [null, 'B'],
      ['Ollama', 'Qwen 3'],
      ['OpenRouter', 'A'],
    ]);
  });

  it('keep models of the same name apart', () => {
    const groups = groupModelsByEffort(
      [
        { id: 'one/m', label: 'M (High)', service: 'One' },
        { id: 'two/m', label: 'M (Low)', service: 'Two' },
      ],
      null,
    );
    expect(groups.map(({ label }) => label)).toEqual(['M (High)', 'M (Low)']);
  });

  it('can be searched for', () => {
    expect(list('openrouter b', new Set()).map(({ group }) => group.label)).toEqual(['B']);
  });
});
