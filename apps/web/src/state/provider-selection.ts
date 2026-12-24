import type { AiChoice, AppSettings, ProviderDescriptor, ProviderId } from '@fairuz/contracts';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  preferredProviderId: null,
  preferredModels: {},
  preferredEfforts: {},
  favoriteModels: [],
  theme: 'system',
  locale: 'system',
  spelling: null,
  onboarding: 'new',
  plugins: {},
};

export interface ResolveEffectiveProviderInput {
  providers: ProviderDescriptor[];
  settings: AppSettings;
}

/** Installed, signed in (as far as a passive probe can tell) and able to take a turn. */
export function isProviderReady(provider: ProviderDescriptor): boolean {
  return (
    provider.health.available &&
    provider.health.authStatus !== 'unauthenticated' &&
    provider.health.authStatus !== 'missing_binary' &&
    provider.health.authStatus !== 'outdated' &&
    provider.health.authStatus !== 'checking'
  );
}

/** For one the learner chose, which was ready then: another one never answers while it is looked at. */
const mayAnswer = (provider: ProviderDescriptor): boolean =>
  isProviderReady(provider) || provider.health.authStatus === 'checking';

/**
 * Resolves the active AI provider:
 * - Uses `settings.preferredProviderId` when it is healthy, or is still being looked at.
 * - Otherwise picks the first provider passing a passive health check. The server lists OpenCode
 *   last: what is connected to it can bill for every message.
 * - Otherwise returns `null` so the UI prompts the learner to configure a provider.
 */
export function resolveEffectiveProviderId({
  providers,
  settings,
}: ResolveEffectiveProviderInput): ProviderId | null {
  if (settings.preferredProviderId) {
    const preferred = providers.find((p) => p.id === settings.preferredProviderId);
    if (preferred && mayAnswer(preferred)) {
      return preferred.id;
    }
  }

  return providers.find(isProviderReady)?.id ?? null;
}

/**
 * The provider to save as the learner's choice when they have not made one. None while a check
 * failed or goes on: the provider behind it could be the one they use.
 */
export function providerToAdopt(input: ResolveEffectiveProviderInput): ProviderId | null {
  if (input.settings.preferredProviderId) return null;
  const isUnsure = input.providers.some(
    ({ health }) =>
      health.authStatus === 'checking' || (!health.available && health.authStatus === 'unknown'),
  );
  return isUnsure ? null : resolveEffectiveProviderId(input);
}

export function resolveEffectiveModelId({
  providerId,
  settings,
}: {
  providerId: ProviderId;
  settings: AppSettings;
}): string | null {
  return settings.preferredModels[providerId]?.trim() || null;
}

/**
 * Who answers: what was chosen, for as long as it is ready, else what Settings lead to. The button of
 * a chat shows it, and exactly that goes along with a message.
 */
export function resolveAi({
  chosen,
  providers,
  settings,
}: ResolveEffectiveProviderInput & {
  /** For one chat. Null for none. */
  chosen: AiChoice | null;
}): AiChoice | null {
  const own = chosen && providers.find(({ id }) => id === chosen.providerId);
  if (chosen && own && mayAnswer(own)) return chosen;
  const providerId = resolveEffectiveProviderId({ providers, settings });
  return (
    providerId && {
      providerId,
      model: resolveEffectiveModelId({ providerId, settings }),
      effort: settings.preferredEfforts[providerId] ?? null,
    }
  );
}
