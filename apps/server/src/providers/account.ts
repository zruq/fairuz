import type { ProviderAccount } from '@fairuz/contracts';

/** The account in a provider's health, when its CLI says anything about it. */
export function accountOf(
  email: string | null | undefined,
  plan: string | null | undefined,
): { account?: ProviderAccount } {
  return email || plan ? { account: { email: email || null, plan: plan || null } } : {};
}

const ADDRESS = /[^\s<>()"',;:]+@[^\s<>()"',;:]+\.[^\s<>()"',;:.]+/u;

/** The address in what a CLI says about its sign-in, where that is a sentence for people. */
export const addressIn = (words: string): string | null => ADDRESS.exec(words)?.[0] ?? null;
