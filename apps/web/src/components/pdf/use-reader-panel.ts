import { type RefObject, useEffect, useState } from 'react';
import { type ReaderPanelTab, useLayoutPreferences } from '../../state/layout-preferences.ts';

/** Narrower than this, the side panel goes under the text and the toolbar drops extras. */
const NARROW_PX = 680;

export interface OpenPanel {
  /** Not enough room for the panel beside the text. */
  narrow: boolean;
  /** Null when closed. */
  tab: ReaderPanelTab | null;
  show: (tab: ReaderPanelTab | null) => void;
  toggle: () => void;
  width: number;
  onWidth: (width: number) => void;
}

/** The reader's side panel: open or not, and as wide as the learner left it. */
export function useReaderPanel(root: RefObject<HTMLElement | null>): OpenPanel {
  const [rootWidth, setRootWidth] = useState(0);
  const narrow = rootWidth > 0 && rootWidth < NARROW_PX;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setRootWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [root]);

  // A narrow tab has room for one thing at a time, so there the panel stays closed until asked for.
  const savedTab = useLayoutPreferences((s) => s.readerPanel);
  const saveTab = useLayoutPreferences((s) => s.setReaderPanel);
  const width = useLayoutPreferences((s) => s.readerPanelWidth);
  const onWidth = useLayoutPreferences((s) => s.setReaderPanelWidth);
  const [narrowTab, setNarrowTab] = useState<ReaderPanelTab | null>(null);
  const [lastTab, setLastTab] = useState<ReaderPanelTab>(savedTab ?? 'contents');
  const tab = narrow ? narrowTab : savedTab;
  function show(next: ReaderPanelTab | null) {
    if (next) setLastTab(next);
    if (narrow) setNarrowTab(next);
    else saveTab(next);
  }
  return { narrow, tab, show, toggle: () => show(tab ? null : lastTab), width, onWidth };
}
