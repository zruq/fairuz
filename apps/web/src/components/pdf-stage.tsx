import { Trans } from '@lingui/react/macro';
import { hasOwnText, type Resource } from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { threadDisplayTitle } from '../lib/default-titles.ts';
import type { PageRange } from '../lib/page-layout.ts';
import { saveLater } from '../state/autosave.ts';
import { queryKeys } from '../state/query-keys.ts';
import { useReaderFocus } from '../state/reader-focus.ts';
import { useReadingTime } from '../state/reading-time.ts';
import {
  useCreateCropMutation,
  useNotePagesData,
  usePdfFileData,
  useReadingTextData,
  useResourceCropsData,
  useResourcesData,
  useCoveredWords,
  useShownPassage,
  useThreadsData,
  useWaitingPassages,
} from '../state/use-workbench-data.ts';
import { useWorkbenchStore, workbenchStore } from '../state/workbench-store.ts';
import { useGuidedInReader, usePartStart } from './guided/guided-in-reader.ts';
import { isBeingRead, useProjectTabs } from '../state/workbench-tabs.ts';
import { useReaderDrawings } from '../state/tutor-drawings.ts';
import { useItemsOnPages } from '../state/items-about.ts';
import { useTabActions } from '../state/use-workbench-tabs.ts';
import { HighlightNote } from './pdf/highlight-note.tsx';
import type { CaptureSubmission, Selected } from './pdf/capture.ts';
import { PdfReader, type ReaderProps } from './pdf/pdf-reader.tsx';
import { useHighlightActions } from './pdf/use-highlight-actions.ts';
import { TextReader } from './reading/text-reader.tsx';
import { Button } from './ui/button.tsx';
import { Opening } from './ui/opening.tsx';

/** Pages passed through faster than this are not where the learner stopped reading. */
const VIEW_RECORD_DELAY_MS = 1000;

interface PdfStageProps {
  resourceId: string;
  page: number;
  onClose: () => void;
  onPageChange: (page: number, options?: { replace?: boolean }) => void;
}

/** One PDF tab: the reader for `resourceId`, at `page`. */
export function PdfStage({ resourceId, page, onClose, onPageChange }: PdfStageProps) {
  const navigate = useNavigate();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const threadId = useSearch({ from: '__root__', select: (s) => s.threadId });
  const draftThread = useSearch({ from: '__root__', select: (s) => s.draftThread });

  const connection = useWorkbenchStore((s) => s.connection);
  const { resources, isReady, query } = useResourcesData(projectId);
  const activeResource = resources.find((r) => r.id === resourceId) ?? null;

  // Kept on the server so the tutor can say, and reopen, where the learner left off.
  const rpcClient = useWorkbenchStore((s) =>
    s.connection.status === 'connected' ? s.rpcClient : null,
  );
  const viewable = activeResource !== null;
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!rpcClient || !viewable || !projectId) return;
    // A failure is harmless; the next page view catches up.
    return saveLater(async () => {
      if (!(await rpcClient.recordResourceView(resourceId, page))) return;
      // The project's own page goes on from here.
      const seen = { lastPage: page, lastViewedAt: new Date().toISOString() };
      queryClient.setQueryData<Resource[]>(queryKeys.resources(projectId), (all) =>
        all?.map((file) => (file.id === resourceId ? { ...file, ...seen } : file)),
      );
    }, VIEW_RECORD_DELAY_MS);
  }, [rpcClient, viewable, projectId, resourceId, page, queryClient]);
  const isRead = isBeingRead(useProjectTabs(projectId), resourceId);
  useReadingTime(viewable && isRead ? rpcClient : null, resourceId, page, (id) =>
    queryClient.invalidateQueries({ queryKey: queryKeys.openedPages(id) }),
  );

  const isText = activeResource !== null && hasOwnText(activeResource.kind);
  const { text, isLost } = useReadingTextData(isText ? activeResource : null);
  const { pdfBytes, loadingPdf, pdfError } = usePdfFileData(isText ? null : activeResource);
  const [visiblePages, setVisiblePages] = useState<PageRange | null>(null);
  const { shown: shownPassage, spots: passageSpots } = useShownPassage(
    activeResource,
    visiblePages,
  );
  const drawings = useReaderDrawings(activeResource, shownPassage);
  const covered = useCoveredWords(activeResource);
  const itemsOnPages = useItemsOnPages(projectId, activeResource, visiblePages);
  const { openBeside } = useTabActions();
  const endPassage = useReaderFocus((s) => s.endPassage);
  const guided = useGuidedInReader(resourceId);
  const partStart = usePartStart(resourceId);
  const partShown = useReaderFocus((s) => s.partShown);
  const { crops: resourceCrops } = useResourceCropsData(projectId, resourceId);
  const { notePages } = useNotePagesData(projectId);
  const { threads } = useThreadsData(projectId);
  const waiting = useWaitingPassages(threadId);

  const attachedNoteByCropId = useMemo(() => {
    const map = new Map<string, (typeof notePages)[number]>();
    for (const page of notePages) {
      if (page.anchor && page.anchor.resourceId === resourceId) {
        map.set(page.anchor.cropId, page);
      }
    }
    return map;
  }, [notePages, resourceId]);
  const threadsById = useMemo(() => new Map(threads.map((t) => [t.id, t])), [threads]);
  const openThread = useCallback(
    (nextThreadId: string) => {
      void navigate({
        to: '.',
        search: (prev) => ({ ...prev, threadId: nextThreadId, draftThread: false }),
      });
    },
    [navigate],
  );

  const actions = useHighlightActions({
    projectId,
    resource: activeResource,
    noteOf: (crop) => attachedNoteByCropId.get(crop.id) ?? null,
    activeThreadId: threadId,
    onOpenThread: openThread,
  });

  const createCrop = useCreateCropMutation();

  const handleSelectionChange = useCallback(
    (selection: Selected | null) => {
      if (selection && activeResource) {
        workbenchStore.getState().setActivePdfSelection({
          resourceId: activeResource.id,
          pageNum: selection.pageNum,
          captureKind: selection.captureKind,
          spot: selection.spot,
          extractedText: selection.extractedText,
          needsPicture: selection.attachPng,
        });
      } else {
        workbenchStore.getState().setActivePdfSelection(null);
      }
    },
    [activeResource],
  );

  async function handleCapture(submission: CaptureSubmission) {
    if (!activeResource || !projectId) return undefined;
    const result = await createCrop.mutateAsync({
      projectId,
      resource: activeResource,
      activeThreadId: threadId,
      submission,
    });
    if (result.threadId) {
      const nextThreadId = result.threadId;
      void navigate({
        to: '.',
        search: (prev) => ({
          ...prev,
          threadId: nextThreadId,
          draftThread: false,
        }),
        replace: draftThread,
      });
    }
    return result;
  }

  // A link in a chat or a study plan can still point at a file that was removed.
  if (!activeResource && isReady && !query.isFetching) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xs text-stone-600">
          <Trans>This file is no longer in the project.</Trans>
        </p>
        <Button variant="secondary" onClick={onClose}>
          <Trans>Close tab</Trans>
        </Button>
      </div>
    );
  }

  // Nothing to read yet, or ever.
  if (!activeResource || (isText && !text)) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center">
        <p className="max-w-md text-xs text-stone-600">
          {isLost ? (
            <Trans>
              This file is missing or damaged. Add the same file to the project again, and it opens
              here with your highlights and comments. Don’t remove this one before that: they would
              be deleted.
            </Trans>
          ) : (
            <Opening />
          )}
        </p>
      </div>
    );
  }

  const shared: ReaderProps = {
    resource: activeResource,
    pageNum: page,
    onPageChange: (nextPage, options) => {
      if (nextPage !== page) onPageChange(nextPage, options);
    },
    crops: resourceCrops,
    activeThreadId: threadId ?? null,
    waiting,
    onCapture: handleCapture,
    actions,
    chatTitleOf: (crop) => {
      const thread = crop.threadId ? threadsById.get(crop.threadId) : undefined;
      return thread ? threadDisplayTitle(thread) : null;
    },
    attachedNoteByCropId,
    renderNote: (crop, request) => (
      <HighlightNote
        key={crop.id}
        crop={crop}
        attachedNote={attachedNoteByCropId.get(crop.id) ?? null}
        resource={activeResource}
        {...request}
        onJumpToPage={(nextPage, targetResourceId) => {
          if (targetResourceId && targetResourceId !== resourceId) {
            void navigate({
              to: '/',
              search: (prev) => ({ ...prev, resourceId: targetResourceId, page: nextPage }),
            });
          } else {
            onPageChange(nextPage);
          }
        }}
      />
    ),
    onVisiblePages: setVisiblePages,
    passagePage: shownPassage?.page ?? null,
    passageIsSearch: shownPassage !== null && 'query' in shownPassage.text,
    passageIsLifted: shownPassage?.isLifted ?? false,
    covered,
    passageFades: shownPassage?.isBrief ?? false,
    passageSpots,
    passageRequest: shownPassage?.request ?? 0,
    drawings,
    onEndPassage: () => endPassage(resourceId),
    guided,
    partStart,
    onAtPart: partShown,
    itemsOnPages,
    onOpenItem: ({ id }) =>
      openBeside({ kind: 'plugin_item', id }, { kind: 'pdf', id: resourceId }),
  };

  // Mounted anew for each file: it starts from that file's place.
  return text && connection.status === 'connected' ? (
    <TextReader
      key={activeResource.id}
      {...shared}
      text={text}
      httpUrl={connection.bootstrap.httpUrl}
      onSelectionChange={handleSelectionChange}
    />
  ) : (
    <PdfReader
      key={activeResource.id}
      {...shared}
      pdfBytes={pdfBytes}
      loadingPdf={loadingPdf}
      pdfError={pdfError}
      onSelectionChange={handleSelectionChange}
    />
  );
}
