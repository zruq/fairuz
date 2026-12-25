import type { Resource } from '@fairuz/contracts';
import { createContext, useContext } from 'react';
import type { Incoming } from '../lib/incoming-files.ts';

interface WorkbenchDialogsContextValue {
  /**
   * Opens the window that adds files to the project, with those dropped or chosen, if any. The first
   * one that was added opens in a tab, unless `onAdded` does something else with it.
   */
  openAddFiles: (incoming?: Promise<Incoming>, onAdded?: (first: Resource) => void) => void;
}

const WorkbenchDialogsContext = createContext<WorkbenchDialogsContextValue | null>(null);

export const WorkbenchDialogsProvider = WorkbenchDialogsContext.Provider;

export function useWorkbenchDialogs(): WorkbenchDialogsContextValue {
  const ctx = useContext(WorkbenchDialogsContext);
  if (!ctx) {
    throw new Error('useWorkbenchDialogs must be used inside WorkbenchDialogsProvider');
  }
  return ctx;
}
