import type { Resource } from '@fairuz/contracts';
import { useLingui } from '@lingui/react/macro';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { chatDisplayTitle } from '../../lib/side-chat.ts';
import { itemKind } from '../../plugins/plugins.ts';
import { useDayNow } from '../../state/use-day-now.ts';
import { overviewQueryOptions, projectCropsQueryOptions } from '../../state/query-options.ts';
import { useOpenItemsData, usePluginItemsData } from '../../state/plugin-items.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import {
  useArtifactsData,
  useGuidedReadings,
  useMistakesData,
  useNotePagesData,
  useResourcesData,
  useRpcReady,
  useThreadsData,
} from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { useStandings } from '../projects/standings.ts';
import { pageOf, type Thing, thingsOf } from './things.ts';

const NOTHING = { chats: [], quizzes: [], reading: [] };

/**
 * All that is in a project, for its pages and the sidebar. It is there at once, so that nothing moves
 * while it fills.
 */
export function useOverviewData(projectId: string) {
  const { i18n } = useLingui();
  const ready = useRpcReady();
  const queryClient = useQueryClient();
  const resources = useResourcesData(projectId);
  const threads = useThreadsData(projectId);
  const notes = useNotePagesData(projectId);
  const artifacts = useArtifactsData(projectId);
  const mistakes = useMistakesData(projectId);
  const items = usePluginItemsData(projectId);
  const { items: openItems } = useOpenItemsData(projectId);
  const readings = useGuidedReadings(projectId);
  const { standings, isSettled: hasStandings } = useStandings(useDayNow());
  // Read again each time the page is shown: much of it changes where no list says so.
  const crops = useQuery(projectCropsQueryOptions(projectId, ready));
  const overview = useQuery(overviewQueryOptions(projectId, ready));

  // A reply or a quiz that comes in while the page is shown.
  const lists = `${threads.query.dataUpdatedAt} ${artifacts.query.dataUpdatedAt}`;
  const known = useRef({ projectId, lists });
  useEffect(() => {
    const before = known.current;
    known.current = { projectId, lists };
    if (before.projectId !== projectId || before.lists === lists) return;
    // The sidebar and the page ask at the same time, and once is enough.
    void queryClient.invalidateQueries(
      { queryKey: queryKeys.overview(projectId) },
      { cancelRefetch: false },
    );
  }, [lists, projectId, queryClient]);

  // One that failed says so by itself, and the others are still of use.
  const isSettled =
    hasStandings &&
    [
      resources.query,
      threads.query,
      notes.query,
      artifacts.query,
      mistakes.query,
      items.query,
      crops,
      overview,
    ].every((query) => !query.isPending);

  const things = useMemo(
    () =>
      isSettled
        ? thingsOf({
            crops: crops.data ?? [],
            threads: threads.query.data ?? [],
            notePages: notes.notePages,
            items: openItems,
            artifacts: artifacts.query.data ?? [],
            mistakes: mistakes.query.data ?? [],
            readings,
            overview: overview.data ?? NOTHING,
            kindOf: itemKind,
            standingOf: ({ id }) => standings.find(({ key }) => key === id) ?? null,
            chatTitle: chatDisplayTitle,
          })
        : [],
    // Names of chats and items are in the language of the interface.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [
      isSettled,
      crops.data,
      threads.query.data,
      notes.notePages,
      openItems,
      artifacts.query.data,
      mistakes.query.data,
      readings,
      standings,
      overview.data,
      i18n.locale,
    ],
  );
  return {
    isSettled,
    files: resources.resources,
    things,
    reading: overview.data?.reading ?? NOTHING.reading,
  };
}

/** Where the things of the page lead. */
export function useOverviewActions() {
  const tabs = useTabActions();
  const openCrop = useReaderFocus((s) => s.openCrop);

  const openFile = useCallback(
    (file: Resource, page = pageOf(file)) => tabs.open({ kind: 'pdf', id: file.id }, { page }),
    [tabs],
  );
  const open = useCallback(
    (thing: Thing) => {
      switch (thing.kind) {
        case 'highlight':
          openCrop(thing.crop.id);
          tabs.open({ kind: 'pdf', id: thing.crop.resourceId }, { page: thing.crop.pageNum });
          return;
        case 'chat':
          tabs.openChat(thing.thread);
          return;
        case 'note':
          tabs.open({ kind: 'note', id: thing.note.id });
          return;
        case 'item':
          tabs.open({ kind: 'plugin_item', id: thing.item.id });
          return;
        default:
          tabs.open({ kind: 'artifact', id: thing.artifact.id });
      }
    },
    [tabs, openCrop],
  );
  return { open, openFile };
}
export type OverviewActions = ReturnType<typeof useOverviewActions>;
