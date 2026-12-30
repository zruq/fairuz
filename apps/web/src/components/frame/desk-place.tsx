import { useCallback, useLayoutEffect } from 'react';
import { create } from 'zustand';
import { useLayoutPreferences } from '../../state/layout-preferences.ts';

/**
 * Where something is worked on that needs the whole window, such as an answer that is drawn. It takes
 * the place of the sidebar and the tabs. The chat stays beside it when they want that.
 */
export const useDesk = create(() => ({
  place: null as HTMLElement | null,
  /** There is a chat beside the tabs. */
  hasPanel: false,
}));

/** The last cell in the grid of the window, over the others. */
export function DeskPlace({ hasPanel }: { hasPanel: boolean }) {
  const showsChat = useLayoutPreferences((s) => s.deskChat);
  const ref = useCallback((place: HTMLElement | null) => useDesk.setState({ place }), []);
  useLayoutEffect(() => useDesk.setState({ hasPanel }), [hasPanel]);
  return (
    <div
      ref={ref}
      style={{ gridColumn: `auto / ${hasPanel && showsChat ? -2 : 'auto'}` }}
      className="absolute inset-0 z-30 empty:hidden"
    />
  );
}

/** What the desk covers is out of reach of the keyboard as well, while something is on it. */
export function useCoversRest(): void {
  const { place, hasPanel } = useDesk();
  const showsChat = useLayoutPreferences((s) => s.deskChat);
  useLayoutEffect(() => {
    const rest = [...(place?.parentElement?.children ?? [])].filter((el) => el !== place);
    if (hasPanel && showsChat) rest.pop();
    for (const el of rest) el.toggleAttribute('inert', true);
    return () => {
      for (const el of rest) el.removeAttribute('inert');
    };
  }, [place, hasPanel, showsChat]);
}
