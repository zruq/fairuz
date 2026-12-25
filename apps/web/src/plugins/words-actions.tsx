import { useLingui } from '@lingui/react/macro';
import { useEffect, useRef } from 'react';
import { useTextMenu, type WordsRow } from '../state/text-menu.ts';
import { PassagePopover, usePassageRun } from './passage-actions.tsx';
import { usePassageButtons } from './use-plugins.ts';
import { openWordsView, passageOfWords, useWordsView } from './words-view.ts';

/**
 * What plugins do with words in a chat, a note or saved work: their rows in the menu of a
 * right click, and the small view that one of their buttons opened. `projectId` is what the words on
 * screen belong to, so there is none on a page over the whole window, such as the calendar.
 */
export function WordsActions({ projectId }: { projectId: string | undefined }) {
  const { t } = useLingui();
  const buttons = usePassageButtons();
  const opened = useWordsView((s) => s.opened);
  const runNow = usePassageRun();
  const run = useRef(runNow);
  run.current = runNow;

  useEffect(() => {
    if (!projectId) return;
    const forWords = buttons
      .filter(({ alsoIn }) => alsoIn.includes('menu'))
      .map(({ pluginId, name, label: words, done, action }): WordsRow => {
        const label = t(words);
        return {
          key: `${pluginId}/${name}`,
          label,
          done: done && t(done),
          run: async (selected, at) => {
            const passage = passageOfWords(selected, projectId);
            if ('run' in action) return run.current(pluginId, action.run, passage);
            openWordsView({ pluginId, label, passage, View: action.View }, at);
            return false;
          },
        };
      });
    useTextMenu.setState({ forWords });
    return () => useTextMenu.setState({ forWords: [] });
  }, [buttons, projectId, t]);

  // Not over another project: it would still save in the one it was opened in.
  useEffect(() => () => useWordsView.setState({ opened: null }), [projectId]);

  if (!opened) return null;
  const { id, at, view } = opened;
  return (
    <PassagePopover
      key={id}
      {...view}
      at={at}
      // A view may close itself late, once something is saved, when another is open.
      onClose={() => {
        if (useWordsView.getState().opened?.id === id) useWordsView.setState({ opened: null });
      }}
    />
  );
}
