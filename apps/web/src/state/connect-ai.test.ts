import type { ProviderDescriptor, ProviderSetupState } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { type Connecting, type Look, nextStep } from './connect-ai.ts';

type AuthStatus = ProviderDescriptor['health']['authStatus'];

interface Told {
  look?: Look;
  operation?: Connecting['step'];
  /** When the setup it speaks of was, and this step was asked for at 10. */
  at?: number;
  canSignIn?: boolean;
}
const after = (
  step: Connecting['step'],
  phase: ProviderSetupState['phase'],
  authStatus: AuthStatus,
  { look = 'done', operation = step, at = 20, canSignIn = true }: Told = {},
) =>
  nextStep({
    connecting: { providerId: 'codex_cli', step, since: 10 },
    provider: {
      id: 'codex_cli',
      health: { available: authStatus !== 'missing_binary', authStatus },
      setup: { canInstall: true, canSignIn },
    } as ProviderDescriptor,
    setup: {
      providerId: 'codex_cli',
      operation,
      phase,
      startedAt: new Date(at).toISOString(),
      updatedAt: new Date(at).toISOString(),
    } as ProviderSetupState,
    look,
  });

it('goes from an install to signing in, and from there to an AI that answers', () => {
  expect(after('install', 'running', 'missing_binary')).toBe('wait');
  expect(after('install', 'succeeded', 'unauthenticated')).toBe('sign_in');
  expect(after('sign_in', 'running', 'unauthenticated')).toBe('wait');
  expect(after('sign_in', 'succeeded', 'ready')).toBe('connected');
});

it('needs no sign-in for an app that was signed in before', () => {
  expect(after('install', 'succeeded', 'ready')).toBe('connected');
});

it('leaves signing in to the learner where only a terminal can do it', () => {
  const told = { canSignIn: false };
  expect(after('install', 'succeeded', 'unauthenticated', told)).toBe('give_up');
  expect(after('install', 'succeeded', 'ready', told)).toBe('connected');
});

it('waits while it is still being found out what it led to', () => {
  expect(after('install', 'succeeded', 'checking', { canSignIn: false })).toBe('wait');
});

it('waits until the provider was looked at again, whatever was known before', () => {
  const look = 'awaited';
  expect(after('sign_in', 'succeeded', 'unauthenticated', { look })).toBe('wait');
  expect(after('install', 'succeeded', 'missing_binary', { look })).toBe('wait');
  // Still the end of the install, just as signing in begins.
  const install = { operation: 'install', at: 5 } as const;
  expect(after('sign_in', 'succeeded', 'unauthenticated', install)).toBe('wait');
});

it('waits for this try, whatever became of the one before', () => {
  expect(after('install', 'failed', 'missing_binary', { at: 5 })).toBe('wait');
  expect(after('install', 'succeeded', 'missing_binary', { at: 5 })).toBe('wait');
});

it('lets go when the learner has begun something else in Settings', () => {
  const later = { operation: 'sign_in', at: 30 } as const;
  expect(after('install', 'cancelled', 'unauthenticated', later)).toBe('give_up');
});

it('does not wait for good when that look failed', () => {
  expect(after('install', 'succeeded', 'missing_binary', { look: 'failed' })).toBe('give_up');
});

it('signs in to an app it just installed that cannot say whether it is', () => {
  expect(after('install', 'succeeded', 'unknown')).toBe('sign_in');
  expect(after('sign_in', 'succeeded', 'unknown')).toBe('connected');
});

it('stops where a step failed or was stopped, and does not ask to sign in twice', () => {
  expect(after('install', 'failed', 'missing_binary')).toBe('give_up');
  expect(after('sign_in', 'cancelled', 'unauthenticated')).toBe('give_up');
  expect(after('sign_in', 'succeeded', 'unauthenticated')).toBe('give_up');
});
