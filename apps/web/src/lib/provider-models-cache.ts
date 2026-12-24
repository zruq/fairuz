import {
  ProviderIdSchema,
  type ProviderId,
  type ProviderModelsResult,
  ProviderModelsResultSchema,
} from '@fairuz/contracts';

/**
 * The last model list each provider gave, so the composer can name the chosen model and the picker
 * can open filled in before the provider's CLI has been asked again.
 */
const STORAGE_KEY = 'fairuz.providerModelsCache.v1';

type ProviderModelsCache = Partial<Record<ProviderId, ProviderModelsResult>>;

export function readCachedProviderModels(): ProviderModelsCache {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as unknown;
    if (typeof stored !== 'object' || stored === null) return {};
    const cache: ProviderModelsCache = {};
    for (const [key, entry] of Object.entries(stored)) {
      const id = ProviderIdSchema.safeParse(key);
      if (!id.success) continue;
      const result = ProviderModelsResultSchema.safeParse({ ...entry, providerId: id.data });
      if (result.success && result.data.models.length > 0) cache[id.data] = result.data;
    }
    return cache;
  } catch {
    return {};
  }
}

export function cacheProviderModels(result: ProviderModelsResult): void {
  if (result.models.length === 0) return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...readCachedProviderModels(), [result.providerId]: result }),
    );
  } catch {
    // Storage quota or privacy mode: the list is fetched again next time.
  }
}
