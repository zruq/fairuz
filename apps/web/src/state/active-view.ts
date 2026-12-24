import type { ActiveViewContext, PluginReport } from '@fairuz/contracts';
import { IN_SIGHT, workbenchStore } from './workbench-store.ts';
import {
  activeDocumentTab,
  getProjectTabs,
  pdfBeside,
  shownDocumentTab,
  tabKey,
  visibleTabKeys,
} from './workbench-tabs.ts';

/**
 * The [Active View] a message goes out with: the PDF page (and matching selection), saved item,
 * note or item of a plugin in the focused tab, or in the one beside a chat tab. A note or an item
 * comes with the page open beside it, and what a chat covers says so. Sends, retries,
 * edits and regenerations
 * all use it, so a re-run turn sees what is in front of the learner now.
 */
export function resolveActiveView(projectId: string): ActiveViewContext | undefined {
  const projectTabs = getProjectTabs(projectId);
  const viewed = projectTabs ? activeDocumentTab(projectTabs) : null;
  if (!projectTabs || !viewed) return undefined;
  const covered = shownDocumentTab(projectTabs) ? {} : { isCovered: true };
  if (viewed.kind === 'artifact') return { kind: 'artifact', artifactId: viewed.id, ...covered };
  if (viewed.kind === 'note' || viewed.kind === 'plugin_item') {
    const pdf = pdfBeside(projectTabs, viewed);
    const beside = pdf ? { resourceId: pdf.id, pageNum: pdf.page ?? 1 } : undefined;
    return viewed.kind === 'note'
      ? { kind: 'note', notePageId: viewed.id, beside, ...covered }
      : { kind: 'plugin_item', itemId: viewed.id, beside, ...covered };
  }
  if (viewed.kind !== 'pdf') return undefined;

  const activePdfSelection = workbenchStore.getState().activePdfSelection;
  const currentPageNum = viewed.page ?? 1;
  const matchingSelection =
    activePdfSelection && activePdfSelection.resourceId === viewed.id
      ? {
          captureKind: activePdfSelection.captureKind,
          spot: activePdfSelection.spot,
          needsPicture: activePdfSelection.needsPicture,
          ...(activePdfSelection.extractedText
            ? { extractedText: activePdfSelection.extractedText.slice(0, 2000) }
            : {}),
        }
      : undefined;
  return {
    kind: 'pdf',
    resourceId: viewed.id,
    // The selection can be on a neighbour of the page being read: two pages share the screen.
    pageNum: matchingSelection ? activePdfSelection!.pageNum : currentPageNum,
    ...(matchingSelection ? { selection: matchingSelection } : {}),
    ...covered,
  };
}

/** What plugins say is on screen now in the items the learner can see. */
export function reportsOnScreen(projectId: string): PluginReport[] {
  const tabs = getProjectTabs(projectId);
  const visible = tabs ? visibleTabKeys(tabs) : [];
  return Object.entries(workbenchStore.getState().itemsOnScreen)
    .filter(([, { tab }]) => visible.includes(tabKey(tab)))
    .slice(-IN_SIGHT)
    .map(([itemId, { pluginId, text }]) => ({
      id: crypto.randomUUID(),
      pluginId,
      itemId,
      about: 'screen',
      text,
    }));
}

/**
 * News for the tutor: what plugins said had happened and nobody told it yet. It is in no
 * message box, so whatever is sent brings it: what waits in this chat, and what happened in an item
 * the learner has in front of them, whichever chat was open then.
 */
export function newsWaiting(chatKey: string, projectId: string): PluginReport[] {
  const tabs = getProjectTabs(projectId);
  const visible = tabs ? visibleTabKeys(tabs) : [];
  const { composerReports, itemsOnScreen } = workbenchStore.getState();
  // One that is open in a note says itself where it is.
  const isInSight = (id: string | null) =>
    id !== null && visible.includes(tabKey(itemsOnScreen[id]?.tab ?? { kind: 'plugin_item', id }));
  return Object.entries(composerReports).flatMap(([key, waiting]) =>
    waiting.filter(
      ({ about, itemId }) => about === 'happened' && (key === chatKey || isInSight(itemId)),
    ),
  );
}
