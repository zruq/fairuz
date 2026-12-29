import { isByHeart } from '@fairuz/contracts';
import { quizProgress } from '../components/artifacts/quiz/quiz-logic.ts';
import { i18n } from '../i18n/i18n.ts';
import { isLong, pageTopic, type Topic } from '../lib/openers.ts';
import { usePageNames } from '../lib/page-names.ts';
import { itemKind } from '../plugins/plugins.ts';
import { useOpenItemsData } from './plugin-items.ts';
import { firstPageOpeners, projectOpeners, useSkillsInUse } from './use-study-aids.ts';
import {
  useArtifactsData,
  useNotePagesData,
  useQuizRunData,
  useResourcesData,
} from './use-workbench-data.ts';
import {
  pdfBeside,
  type ProjectTabs,
  shownDocumentTab,
  TAB_KINDS,
  type WorkbenchTab,
} from './workbench-tabs.ts';

const NONE: Topic = { kind: 'none' };

type Viewed = Pick<WorkbenchTab, 'kind' | 'id' | 'page'>;

function fromKey(key: string): Viewed | null {
  const at = key.indexOf(':');
  const kind = TAB_KINDS.find((one) => one === key.slice(0, at));
  return kind ? { kind, id: key.slice(at + 1) } : null;
}

/**
 * What a new chat will be about, for what to say about it: what is in its message box, by its
 * `tabKey`, or else what is on screen beside it.
 */
export function useTopic(
  projectId: string | undefined,
  tabs: ProjectTabs,
  aboutKey: string | null = null,
): Topic {
  const { resources, isReady } = useResourcesData(projectId);
  const { artifacts } = useArtifactsData(projectId);
  const { notePages } = useNotePagesData(projectId);
  const { items: pluginItems } = useOpenItemsData(projectId);
  const skills = useSkillsInUse();
  const pages = usePageNames();
  const beside = shownDocumentTab(tabs);
  const shown: Viewed | null = aboutKey === null ? beside : fromKey(aboutKey);
  const item = shown?.kind === 'artifact' ? artifacts.find((a) => a.id === shown.id) : undefined;
  const quiz = item?.primitive === 'assessment' ? item : undefined;
  const { result } = useQuizRunData(quiz ? projectId : undefined, quiz?.id);
  if (!projectId || !isReady) return NONE;

  const pluginItem =
    shown?.kind === 'plugin_item' ? pluginItems.find(({ id }) => id === shown.id) : undefined;
  // There is nothing to say about an empty note, or an item that was never changed: what is open
  // beside it is what it will be about.
  const isEmpty =
    (shown?.kind === 'note' && !notePages.find((n) => n.id === shown.id)?.excerpt.trim()) ||
    pluginItem?.dataVersion === null;
  const viewed = beside && isEmpty && aboutKey === null ? pdfBeside(tabs, beside) : shown;

  if (!viewed) {
    if (resources.length === 0) return NONE;
    const hasDays = pluginItems.some((one) => itemKind(one)?.next?.days);
    return { kind: 'project', hasDays, toMake: projectOpeners(skills, pluginItems) };
  }
  switch (viewed.kind) {
    case 'pdf': {
      const file = resources.find((r) => r.id === viewed.id);
      return file
        ? pageTopic(
            file,
            viewed.page ?? 1,
            pages.labels(file.id),
            firstPageOpeners(skills, isLong(file)),
          )
        : NONE;
    }
    case 'note':
      return { kind: 'note' };
    case 'plugin_item': {
      // One of a plugin that is off is not there, for the tutor either.
      const kind = pluginItem && itemKind(pluginItem);
      if (!kind) return NONE;
      const openers = (kind.openers ?? []).map((opener) => ({
        ...opener,
        message: i18n._(opener.message),
      }));
      return { kind: 'plugin_item', openers };
    }
    case 'artifact':
      if (quiz) {
        if (!result) return NONE;
        const progress = quizProgress(quiz.payload, result);
        if (progress.stage === 'new') return { kind: 'quiz', state: 'new' };
        if (progress.stage !== 'done') return NONE;
        const isPerfect = progress.correct === progress.total;
        return { kind: 'quiz', state: isPerfect ? 'perfect' : 'missed' };
      }
      if (item?.primitive === 'mistake') {
        return { kind: 'mistake', isByHeart: item.payload.points.some(isByHeart) };
      }
      return NONE;
    // Neither is ever what is viewed.
    case 'chat':
    case 'page':
      return NONE;
  }
}
