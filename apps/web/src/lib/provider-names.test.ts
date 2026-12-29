import { describe, expect, it } from 'vite-plus/test';
import { formatModelLabel, inShownOrder, providerShortName } from './provider-names.ts';

describe('providerShortName', () => {
  it('names the service, not the command', () => {
    expect(providerShortName('antigravity_cli')).toBe('Gemini');
  });
});

describe('formatModelLabel', () => {
  it('prefers live option label, then cached label, then raw id, else default', () => {
    expect(formatModelLabel(null)).toBe('Default model');
    expect(
      formatModelLabel(
        'gemini-4-neon-high',
        [{ id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' }],
        { 'gemini-4-neon-high': 'Old Label' },
      ),
    ).toBe('Gemini Neon (High)');
    expect(
      formatModelLabel('gemini-4-neon-high', [], { 'gemini-4-neon-high': 'Cached Neon' }),
    ).toBe('Cached Neon');
    expect(formatModelLabel('custom-model', [], {})).toBe('custom-model');
  });
});

it('shows those that work with a free account first, whatever the server begins with', () => {
  const ids = (['claude_code', 'opencode', 'antigravity_cli', 'codex_cli'] as const).map((id) => ({
    id,
  }));
  expect(inShownOrder(ids).map(({ id }) => id)).toEqual([
    'antigravity_cli',
    'codex_cli',
    'claude_code',
    'opencode',
  ]);
});
