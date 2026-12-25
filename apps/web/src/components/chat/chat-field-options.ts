import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { isStandaloneNotePage } from '@fairuz/contracts';
import { useMemo } from 'react';
import { itemKind } from '../../plugins/plugins.ts';
import { useOpenItemsData } from '../../state/plugin-items.ts';
import { savedWorkLabel } from '../../lib/labels.ts';
import {
  useArtifactsData,
  useNotePagesData,
  useResourcesData,
} from '../../state/use-workbench-data.ts';
import type { StudyAid, StudyAids } from '../../state/use-study-aids.ts';
import { type BlockCommand, blockCommands } from '../notes/note-blocks.ts';
import { artifactIcon, studyAidIcon } from '../primitive-icons.ts';
import type { MentionOption } from '../rich-field/rich-field.tsx';
import { FileIcon } from '../ui/icons.tsx';

/** The sections of the `/` menu in chat, by their English ids. */
export const CHAT_SLASH_GROUPS: readonly string[] = ['Ask for', 'Add to message'];
/** Blocks for a message that are there for who types their name. */
const BY_NAME = ['inline-equation', 'quote', 'bullet', 'numbered', 'code'];

/** Text before the caret after which an `@` opens its menu. */
const MENTION_FITS = /(?:^|\s)$/u;

/** The `/` menu in chat: what can be made first, then what can be added to the message. */
export function useChatCommands({
  studyAids,
  onStudyAid,
  hasImages = false,
  hasMentions,
}: {
  studyAids?: StudyAids;
  onStudyAid?: (aid: StudyAid) => void;
  /** Images can be attached. */
  hasImages?: boolean;
  /** There is something to mention. */
  hasMentions: boolean;
}): BlockCommand[] {
  const { t } = useLingui();
  return useMemo(() => {
    const blocks = new Map(blockCommands([]).map((c) => [c.id, c]));
    const block = (id: string, isFoundByName = false): BlockCommand[] => {
      const found = blocks.get(id);
      return found ? [{ ...found, hint: '', group: 'Add to message', isFoundByName }] : [];
    };
    const mention: BlockCommand = {
      id: 'mention',
      label: t`File, note or other item`,
      hint: '',
      group: 'Add to message',
      keywords: 'mention link pdf reference page',
      icon: FileIcon,
      run: (editor) => {
        const { $from } = editor.state.selection;
        const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\uFFFC');
        const text = MENTION_FITS.test(before) ? '@' : ' @';
        editor.chain().focus().insertContent({ type: 'text', text }).run();
      },
    };
    return [
      ...(studyAids?.all ?? []).map((aid) => ({
        id: `study-aid:${aid.skillId}`,
        label: aid.label,
        hint: aid.from ?? '',
        group: 'Ask for',
        keywords: aid.keywords,
        icon: studyAidIcon(aid),
        isFoundByName: !studyAids?.suggested.includes(aid),
        run: () => onStudyAid?.(aid),
      })),
      ...(hasImages ? block('image') : []),
      ...(hasMentions ? [mention] : []),
      ...block('equation'),
      ...BY_NAME.flatMap((id) => block(id, true)),
    ];
  }, [studyAids, onStudyAid, hasImages, hasMentions, t]);
}

/** Everything in the project the `@` menu can mention, newest first within each kind. */
export function useMentionOptions(projectId: string | undefined): MentionOption[] {
  const { t } = useLingui();
  const { resources } = useResourcesData(projectId);
  const { items } = useOpenItemsData(projectId);
  const { notePages } = useNotePagesData(projectId);
  const { artifacts } = useArtifactsData(projectId);
  return useMemo(() => {
    const options: MentionOption[] = [];
    for (const res of resources) {
      const pageCount = res.pageCount;
      options.push({
        kind: 'pdf',
        id: res.id,
        label: res.title,
        // Listed under "PDFs" already: the length is what tells two apart.
        hint: pageCount
          ? t({ message: plural(pageCount, { one: '# page', other: '# pages' }) })
          : undefined,
      });
    }
    for (const item of items) {
      const kind = itemKind(item);
      if (item.inNote || !kind) continue;
      options.push({
        kind: 'plugin_item',
        id: item.id,
        label: item.title,
        icon: kind.icon,
        hint: t(kind.name),
        of: { key: `${item.pluginId}/${item.kind}`, plural: kind.plural },
      });
    }
    for (const page of notePages.filter(isStandaloneNotePage)) {
      options.push({
        kind: 'note',
        id: page.id,
        label: page.title,
        hint: t({ message: 'Note', context: 'mention kind' }),
      });
    }
    for (const art of artifacts) {
      options.push({
        kind: 'artifact',
        id: art.id,
        label: art.title,
        icon: artifactIcon(art),
        // "Notes" alone would read as one of the learner's note pages.
        hint: t(savedWorkLabel(art)),
      });
    }
    return options;
  }, [resources, items, notePages, artifacts, t]);
}
