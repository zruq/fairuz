import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { Crop } from '@fairuz/contracts';
import { usePluginName } from '../../plugins/use-plugins.ts';

type Marked = Pick<Crop, 'marginNote'>;

/** Whose a note in the margin is: the tutor's, or of an item of a plugin, which they can have written. */
export function useNoteLabel(): (mark: Marked) => string {
  const { t } = useLingui();
  const pluginName = usePluginName();
  return ({ marginNote }) =>
    marginNote?.pluginId
      ? t({
          message: `Comment from “${ph({ plugin: pluginName(marginNote.pluginId) })}”`,
          comment: 'A note in the margin of a page; {plugin} is a plugin, such as “Glossary”',
        })
      : t({ message: 'Comment from Fairuz', comment: 'In the margin of a page' });
}

/** What a screen reader says of a passage or an area the tutor marked; `text` is from the file. */
export function useTutorMarkLabel(): (text: string, mark: Marked) => string {
  const { t } = useLingui();
  const noteLabel = useNoteLabel();
  const pluginName = usePluginName();
  return (text, mark) =>
    mark.marginNote?.pluginId
      ? text
        ? t({
            message: `Comment from “${ph({ plugin: pluginName(mark.marginNote.pluginId) })}”: ${ph({ text })}`,
            comment:
              'Screen-reader label of a passage with a note; {plugin} is a plugin, such as “Glossary”, and the text is from the file',
          })
        : noteLabel(mark)
      : mark.marginNote
        ? text
          ? t({
              message: `Comment from Fairuz: ${ph({ text })}`,
              comment: 'Screen-reader label of a passage with a comment; the text is from the file',
            })
          : noteLabel(mark)
        : text
          ? t({
              message: `Marked by Fairuz: ${ph({ text })}`,
              comment:
                'Screen-reader label of a passage the tutor marked; the text is from the file',
            })
          : t({ message: 'Marked by Fairuz', comment: 'A passage the tutor marked in a file' });
}

/** The same of one the learner asked about, without highlighting it. */
export function useAskedLabel(): (text: string) => string {
  const { t } = useLingui();
  return (text) =>
    t({
      message: `Asked about: ${ph({ text })}`,
      comment:
        'Screen-reader label of a passage the learner asked about in a chat; the text is from the file',
    });
}
