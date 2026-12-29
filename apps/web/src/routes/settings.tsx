import type { QueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { SettingsPage } from '../components/settings/settings-page.tsx';
import { atMost } from '../state/load-project.ts';
import { backupQueryOptions } from '../state/query-options.ts';
import { interfaceSizeQueryOptions } from '../state/use-interface-size.ts';
import { learnerNote } from '../state/use-learner-note.ts';
import { spellingLanguagesQueryOptions } from '../state/use-spelling.ts';
import { workbenchStore } from '../state/workbench-store.ts';

export const Route = createFileRoute('/settings')({
  loader: ({ context }) => atMost(loadSettings(context.queryClient)),
  shouldReload: false,
  component: SettingsPage,
});

/**
 * What decides which rows there are and how high the cards. Without it the page moves once it is
 * there. What fails is said where it is shown. Not LibreOffice: to look for it takes half a second.
 */
function loadSettings(queryClient: QueryClient): Promise<unknown> {
  const shell = window.fairuz;
  const isConnected = workbenchStore.getState().connection.status === 'connected';
  return Promise.allSettled([
    learnerNote.store.getState().text === null ? learnerNote.refresh() : null,
    shell?.interfaceSize ? queryClient.query(interfaceSizeQueryOptions()) : null,
    shell?.spelling ? queryClient.query(spellingLanguagesQueryOptions()) : null,
    isConnected ? queryClient.query({ ...backupQueryOptions(true), staleTime: 'static' }) : null,
  ]);
}
