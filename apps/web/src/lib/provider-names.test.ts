import { describe, expect, it } from 'vite-plus/test';
import { formatModelLabel, providerShortName } from './provider-names.ts';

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
