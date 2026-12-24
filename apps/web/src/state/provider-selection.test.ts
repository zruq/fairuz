import type { AiChoice, ProviderDescriptor, ProviderHealth, ProviderId } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_APP_SETTINGS,
  providerToAdopt,
  resolveAi,
  resolveEffectiveProviderId,
} from './provider-selection.ts';

type Status = Pick<ProviderHealth, 'available' | 'authStatus'>;
const READY: Status = { available: true, authStatus: 'ready' };
const SIGNED_OUT: Status = { available: true, authStatus: 'unauthenticated' };
const CHECK_FAILED: Status = { available: false, authStatus: 'unknown' };

function provider(id: ProviderId, status: Status): ProviderDescriptor {
  return {
    id,
    displayName: id,
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: true,
      mcp: true,
      modelSelection: true,
      permissionModes: ['default'],
    },
    health: { providerId: id, version: null, warnings: [], ...status },
    setup: null,
  };
}

const settings = (preferredProviderId: ProviderId | null) => ({
  ...DEFAULT_APP_SETTINGS,
  preferredProviderId,
});

describe('choosing the tutor', () => {
  it('takes the first that is ready, and what the learner chose before any', () => {
    // In the order of the server, which has OpenCode last.
    const providers = [provider('codex_cli', READY), provider('opencode', READY)];
    expect(resolveEffectiveProviderId({ providers, settings: settings(null) })).toBe('codex_cli');
    expect(resolveEffectiveProviderId({ providers, settings: settings('opencode') })).toBe(
      'opencode',
    );
    const out = [provider('codex_cli', SIGNED_OUT), provider('opencode', READY)];
    expect(resolveEffectiveProviderId({ providers: out, settings: settings(null) })).toBe(
      'opencode',
    );
  });

  it('neither takes nor passes over one that is still being checked', () => {
    const checking = provider('opencode', { available: true, authStatus: 'checking' });
    const providers = [checking, provider('claude_code', READY)];
    expect(resolveEffectiveProviderId({ providers, settings: settings(null) })).toBe('claude_code');
    expect(providerToAdopt({ providers, settings: settings(null) })).toBeNull();
  });

  it('lets no other one answer while the chosen one is still being checked', () => {
    const checking = provider('opencode', { available: true, authStatus: 'checking' });
    const providers = [provider('claude_code', READY), checking];
    const ai = { providerId: 'opencode', model: 'x/y', effort: null } as const;
    expect(resolveEffectiveProviderId({ providers, settings: settings('opencode') })).toBe(
      'opencode',
    );
    expect(resolveAi({ providers, settings: settings(null), chosen: ai })).toEqual(ai);
  });

  it('does not take one that is too old', () => {
    const providers = [provider('opencode', { available: true, authStatus: 'outdated' })];
    expect(resolveEffectiveProviderId({ providers, settings: settings('opencode') })).toBeNull();
  });

  it('keeps the first ready provider as the choice, and never replaces one', () => {
    const providers = [provider('claude_code', READY), provider('codex_cli', READY)];
    expect(providerToAdopt({ providers, settings: settings(null) })).toBe('claude_code');
    expect(providerToAdopt({ providers, settings: settings('codex_cli') })).toBeNull();
    expect(
      providerToAdopt({
        providers: [provider('claude_code', SIGNED_OUT)],
        settings: settings(null),
      }),
    ).toBeNull();
  });

  it('decides nothing while a check failed', () => {
    const providers = [provider('claude_code', CHECK_FAILED), provider('opencode', READY)];
    expect(providerToAdopt({ providers, settings: settings(null) })).toBeNull();
    // It still answers with what works.
    expect(resolveEffectiveProviderId({ providers, settings: settings(null) })).toBe('opencode');
  });
});

describe('who answers in a chat', () => {
  const providers = [provider('claude_code', READY), provider('codex_cli', READY)];
  const chosen: AiChoice = { providerId: 'codex_cli', model: 'gpt-b', effort: 'low' };
  const saved = {
    ...settings('claude_code'),
    preferredModels: { claude_code: 'opus' },
    preferredEfforts: { claude_code: 'high' },
  };

  it('is what was chosen for it, else what Settings say', () => {
    const usual = { providerId: 'claude_code', model: 'opus', effort: 'high' };
    const input = { providers, settings: saved };
    expect(resolveAi({ ...input, chosen })).toEqual(chosen);
    expect(resolveAi({ ...input, chosen: null })).toEqual(usual);
    // What Claude uses by itself, although Settings name a model.
    const plain = { providerId: 'claude_code', model: null, effort: null } as const;
    expect(resolveAi({ ...input, chosen: plain })).toEqual(plain);
  });

  it('is the one of Settings while the chosen one is not ready, and nobody without any', () => {
    const [claude] = providers;
    const out = [claude!, provider('codex_cli', SIGNED_OUT)];
    const input = { settings: saved, chosen };
    expect(resolveAi({ ...input, providers: out })?.providerId).toBe('claude_code');
    expect(resolveAi({ ...input, providers: [] })).toBeNull();
  });
});
