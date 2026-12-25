import { create } from 'zustand';

/** The learner’s work is on its way to the tutor. One for all buttons that hand it in or finish. */
export const useIsTelling = create<{ isTelling: boolean }>()(() => ({ isTelling: false }));

/** Runs it unless one is still running: a second click would tell the tutor the same again. */
export async function tellOnce(tell: () => Promise<void>): Promise<void> {
  if (useIsTelling.getState().isTelling) return;
  useIsTelling.setState({ isTelling: true });
  try {
    await tell();
  } finally {
    useIsTelling.setState({ isTelling: false });
  }
}
