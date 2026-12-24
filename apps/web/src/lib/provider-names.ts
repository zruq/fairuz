import { msg } from '@lingui/core/macro';
import type { ProviderId, ProviderModelOption } from '@fairuz/contracts';
import { i18n } from '../i18n/i18n.ts';

/**
 * The short name shown wherever the learner sees who is answering (header, composer). It names
 * the service, never the transport or command (`agy acp`, `HTTPS`).
 */
export function providerShortName(providerId: ProviderId): string {
  switch (providerId) {
    case 'antigravity_cli':
      return 'Gemini';
    case 'claude_code':
      return 'Claude';
    case 'codex_cli':
      return 'ChatGPT';
    case 'opencode':
      return 'OpenCode';
  }
}

export function formatModelLabel(
  modelId: string | null,
  models?: readonly ProviderModelOption[],
  cachedLabels?: Readonly<Record<string, string>>,
): string {
  if (!modelId) return i18n._(msg`Default model`);
  const match = models?.find((m) => m.id === modelId);
  if (match) return match.label;
  if (cachedLabels?.[modelId]) return cachedLabels[modelId];
  return modelId;
}
