import type { OpenedFile, Project, Resource } from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import type { IntakeItem } from '../lib/file-intake.ts';
import { tabLocation } from '../lib/tab-location.ts';
import { whyNotAdded } from './add-item.ts';
import { endSetup } from './end-setup.ts';
import { areInSteps, useNewProject } from './new-project.ts';
import {
  addToProject,
  distinct,
  endStart,
  findFile,
  type Found,
  type FoundPlaces,
  homeOf,
  incomingOf,
  isFound,
  isNothing,
  joinLeftOut,
  joinTaken,
  leftOutOf,
  type NotOpened,
  projectsToOffer,
  settleFiles,
  type Taken,
  takeFile,
  useWaitingFiles,
} from './opened-files.ts';
import { useShowsOnboarding } from './use-shows-onboarding.ts';
import { useStartNewProject } from './use-start-new-project.ts';
import { useProjectsData, useRpcReady } from './use-workbench-data.ts';
import {
  emptyProjectTabs,
  findTab,
  getProjectTabs,
  openTab,
  tabKey,
  type TabRef,
  useWorkbenchTabs,
} from './workbench-tabs.ts';

/** What the learner is asked about, or told that it cannot be opened. */
export interface AskedFiles {
  files: readonly OpenedFile[];
  /** What can be added. When it is nothing, there is no question. */
  items: IntakeItem[];
  /** Where some of them are already. */
  found: FoundPlaces[];
  leftOut: NotOpened;
  projects: Project[];
}

/** Our own is marked with `data-opened-files`. The cover over a server that stopped counts too. */
const isOtherWindowOpen = (): boolean =>
  [...document.querySelectorAll('.is-dialog, dialog[open]')].some(
    (dialog) => !dialog.querySelector('[data-opened-files]'),
  );

function watchWindows(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open'],
  });
  return () => observer.disconnect();
}
const watchNothing = () => () => {};

/**
 * Asks once for each file, however many come after it, and for one after the other: together they can
 * be more than there is memory for. Null as soon as nobody waits for the answers any more. They can
 * hold photos, and go once no file waits.
 */
function useOnce<T>(isAny: boolean, ask: (file: OpenedFile) => Promise<T>) {
  const answers = useRef(new Map<string, Promise<T>>());
  useEffect(() => {
    if (!isAny) answers.current.clear();
  }, [isAny]);
  return async (files: readonly OpenedFile[], isStillOn: () => boolean): Promise<T[] | null> => {
    const all: T[] = [];
    for (const file of files) {
      const answer = answers.current.get(file.id) ?? ask(file);
      answers.current.set(file.id, answer);
      all.push(await answer);
      if (!isStillOn()) return null;
    }
    return all;
  };
}

/**
 * Opens the files that wait where they are already, takes them into the steps of a new project, or
 * asks which project they are for. Those that come together are dealt with together.
 */
export function useOpenedFiles() {
  const waiting = useWaitingFiles((s) => s.waiting);
  const isAny = waiting.length > 0;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const openId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const isConnected = useRpcReady();
  const { projects, isReady } = useProjectsData();
  const showsSteps = useShowsOnboarding();
  const isOpening = useNewProject((s) => s.opening);
  const startNewProject = useStartNewProject();
  const [asked, setAsked] = useState<AskedFiles | null>(null);
  const [adding, setAdding] = useState<{ current: number; total: number } | null>(null);
  /** Why the last try to add them did not work at all. */
  const [error, setError] = useState<string | null>(null);
  const run = useRef<AbortController | null>(null);
  const findAll = useOnce<Found>(isAny, findFile);
  const takeAll = useOnce<Taken>(isAny, takeFile);
  // What is in another window would be lost, or go to another project, if this went on under it.
  const isBehind = useSyncExternalStore(
    isAny ? watchWindows : watchNothing,
    () => isAny && isOtherWindowOpen(),
  );
  const mayGoOn =
    isAny && isConnected && isReady && showsSteps !== null && !isOpening && !isBehind && !adding;

  function openIn(projectId: string, files: readonly Resource[]): void {
    const { update } = useWorkbenchTabs.getState();
    const [first] = files.map((file) => {
      const ref: TabRef = { kind: 'pdf', id: file.id };
      const tabs = getProjectTabs(projectId) ?? emptyProjectTabs();
      const page = findTab(tabs, tabKey(ref))?.tab.page ?? file.lastPage ?? 1;
      update(projectId, (s) => openTab(s, ref, { preview: false, page }));
      return tabLocation({ ...ref, page });
    });
    // A formula, a caption and a name are saved when their field loses the focus, as by a click.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    void navigate({
      to: first?.to ?? '/',
      search: (prev) => {
        const here = prev.projectId === projectId ? prev : { projectId };
        return first ? first.search(here) : here;
      },
    }).then(endStart);
  }

  /** The steps of a new project take them as if they had been dropped there. */
  function toSteps(items: readonly IntakeItem[]): void {
    startNewProject();
    void useNewProject.getState().add(incomingOf(items));
    endStart();
  }

  const place = useEffectEvent(async (isStillOn: () => boolean) => {
    const all = await findAll(waiting, isStillOn);
    if (!all) return;
    const found = all.filter(isFound);
    const files = found.map(({ file }) => file);
    const { projectId: made } = useNewProject.getState();
    const offered = projectsToOffer(projects, showsSteps ? made : openId);

    const home = homeOf(found, offered);
    // The steps of a new project are not over, and the files are in them.
    if ((home && home.id === made) || areInSteps(found.map(({ sha256 }) => sha256))) {
      settleFiles(files);
      startNewProject();
      endStart();
      return;
    }
    if (home) {
      settleFiles(files);
      const isInIt = ({ projectId }: Resource) => projectId === home.id;
      openIn(
        home.id,
        found.flatMap(({ places }) => places.find(isInIt) ?? []),
      );
      return;
    }

    const taken = await takeAll(
      distinct(found).map(({ file }) => file),
      isStillOn,
    );
    if (!taken) return;
    const { items, leftOut } = joinTaken(taken);
    // The first step of a new project waits for files, and without a project it is all there is.
    if (items.length > 0 && !made && (showsSteps || projects.length === 0)) {
      settleFiles(files);
      toSteps(items);
      return;
    }
    const notOpened = joinLeftOut(leftOutOf(all), leftOut);
    endStart();
    // There was only a backup, which has a window of its own by now.
    if (isNothing({ items, leftOut: notOpened })) return;
    setAsked({ files: waiting, items, found, leftOut: notOpened, projects: offered });
  });
  useEffect(() => {
    if (!mayGoOn) return;
    let isOver = false;
    void place(() => !isOver);
    return () => {
      isOver = true;
    };
  }, [waiting, mayGoOn]);

  function close(): void {
    if (asked) settleFiles(asked.files);
    setAsked(null);
    setError(null);
  }

  async function addTo({ id: projectId }: Project): Promise<void> {
    if (!asked || adding) return;
    if (projectId === useNewProject.getState().projectId) {
      close();
      toSteps(asked.items);
      return;
    }
    const controller = new AbortController();
    run.current = controller;
    setAdding({ current: 1, total: 1 });
    setError(null);
    try {
      const files = await addToProject(queryClient, projectId, asked.items, {
        found: asked.found,
        signal: controller.signal,
        onProgress: setAdding,
      });
      close();
      openIn(projectId, files);
    } catch (err) {
      console.error('[fairuz] could not add files that were opened:', err);
      setError(whyNotAdded(err));
    } finally {
      setAdding(null);
    }
  }

  return {
    asked,
    /** Null when nothing is being added. */
    adding,
    error,
    /** Names of files that wait for another window to be closed. */
    behind: isBehind && isConnected && !asked ? waiting.map(({ name }) => name) : null,
    addTo: (project: Project) => void addTo(project),
    startProject: () => {
      if (!asked) return;
      close();
      endSetup(queryClient);
      toSteps(asked.items);
    },
    /** After the file being added now. */
    stop: () => run.current?.abort(),
    close,
  };
}
