import { createFileRoute } from '@tanstack/react-router';
import { learnerNote } from '../state/use-learner-note.ts';
import { SettingsPage } from '../components/settings/settings-page.tsx';

export const Route = createFileRoute('/settings')({
  // Its text sets the height of a card. What fails is said where it is shown.
  loader: async () => {
    if (learnerNote.store.getState().text === null) await learnerNote.refresh().catch(() => {});
  },
  shouldReload: false,
  component: SettingsPage,
});
