import { msg } from '@lingui/core/macro';
import type { MessageDescriptor } from '@lingui/core';
import { Trans, useLingui } from '@lingui/react/macro';
import type { MarkedText, ReadingDay, Resource } from '@fairuz/contracts';
import { useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { chaptersOf } from '../../lib/outline.ts';
import type { OverviewSection } from '../../lib/workbench-search.ts';
import { useItemKinds } from '../../plugins/use-plugins.ts';
import { followingInto, useFollowingFiles } from '../../state/following-files.ts';
import { highlightSentencesQueryOptions } from '../../state/query-options.ts';
import { useRpcReady } from '../../state/use-workbench-data.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { Button } from '../ui/button.tsx';
import { ChatIcon, PlusIcon } from '../ui/icons.tsx';
import { useWorkbenchDialogs } from '../workbench-dialogs-context.tsx';
import { AboutPage } from './about-page.tsx';
import {
  AidsCard,
  ChatsCard,
  ContentsCard,
  FEW_FILES,
  FilesCard,
  HighlightsCard,
  MistakesCard,
  NotesCard,
} from './cards.tsx';
import { inColumns, type CardId } from './columns.ts';
import { DayList } from './days.tsx';
import { GoOn } from './go-on.tsx';
import { ChatList, FileList, MistakeList, Notebook, TileList } from './lists.tsx';
import './overview.css';
import { PROJECT_PAGES } from './project-pages.ts';
import {
  begunIn,
  byLastUse,
  type ChatThing,
  fileInUse,
  type HighlightThing,
  inSection,
  isAbout,
  type MistakeThing,
  sectionOfKind,
  type Thing,
  type ThingSection,
} from './things.ts';
import { Today, useTodaysWork } from './today.tsx';
import { type OverviewActions, useOverviewActions, useOverviewData } from './use-overview.ts';

/** Where each page was scrolled to, for the way back to it. */
const scrolls = new Map<string, number>();

/** A page of the project itself, in a tab: all there is in it, or all of one kind. */
export function ProjectPage({ page }: { page: OverviewSection }) {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  if (!projectId) return null;
  if (page !== 'about') return <PageOf key={projectId} projectId={projectId} page={page} />;
  return (
    <div className="ov">
      <div className="ov-page">
        <AboutPage key={projectId} projectId={projectId} />
      </div>
    </div>
  );
}

const NO_SENTENCES: readonly MarkedText[] = [];

/** One with what is in the project. */
type ListingPage = Exclude<OverviewSection, 'about'>;

function PageOf({ projectId, page }: { projectId: string; page: ListingPage }) {
  const onlyFile = useSearch({ from: '__root__', select: (s) => s.onlyFile });
  const onlyType = useSearch({ from: '__root__', select: (s) => s.onlyType });
  const overview = useOverviewData(projectId);
  const { files, things, reading } = overview;
  const sentences = useQuery({
    ...highlightSentencesQueryOptions(projectId, useRpcReady()),
    enabled: page === 'highlights',
  });
  // Without them the page would move when they come. When they can't be read, it is there all the same.
  const isSettled = overview.isSettled && (page !== 'highlights' || !sentences.isPending);
  const scroller = useRef<HTMLDivElement>(null);
  const place = [projectId, page, onlyFile, onlyType].join(' ');

  const scrollBack = useCallback(() => {
    if (scroller.current) scroller.current.scrollTop = scrolls.get(place) ?? 0;
  }, [place]);
  // After what is in it: the scroller is not there yet when its contents are.
  useLayoutEffect(scrollBack, [scrollBack, isSettled]);

  return (
    <div
      ref={scroller}
      className="ov"
      onScroll={({ currentTarget }) => {
        if (isSettled) scrolls.set(place, currentTarget.scrollTop);
      }}
    >
      <div className="ov-page">
        {isSettled ? (
          <Contents
            projectId={projectId}
            page={page}
            only={files.find(({ id }) => id === onlyFile) ?? null}
            files={files}
            things={things}
            sentences={sentences.data ?? NO_SENTENCES}
            reading={reading}
          />
        ) : null}
      </div>
    </div>
  );
}

function Contents({
  projectId,
  page,
  only,
  files: allFiles,
  things: allThings,
  sentences,
  reading: allReading,
}: {
  projectId: string;
  page: ListingPage;
  /** One file, whose things alone are shown. */
  only: Resource | null;
  files: readonly Resource[];
  things: readonly Thing[];
  /** What highlights stand in. */
  sentences: readonly MarkedText[];
  reading: readonly ReadingDay[];
}) {
  const { t } = useLingui();
  const actions = useOverviewActions();
  const requestNewChat = useWorkbenchStore((s) => s.requestNewChat);
  const { newChat, openPage } = useTabActions();
  const files = useMemo(() => (only ? [only] : byLastUse(allFiles)), [allFiles, only]);
  const things = useMemo(
    () => (only ? allThings.filter((thing) => isAbout(thing, only.id)) : allThings),
    [allThings, only],
  );
  const reading = useMemo(
    () => (only ? allReading.filter(({ resourceId }) => resourceId === only.id) : allReading),
    [allReading, only],
  );
  const of = {
    chats: inSection(things, 'chats') as ChatThing[],
    highlights: inSection(things, 'highlights') as HighlightThing[],
    notes: inSection(things, 'notes'),
    aids: inSection(things, 'aids'),
    mistakes: inSection(things, 'mistakes') as MistakeThing[],
  } satisfies Record<ThingSection, Thing[]>;
  const goOver = () => {
    requestNewChat({
      kind: 'ask',
      projectId,
      question: t({
        message: 'Can we go over the mistakes I made?',
        comment: 'What the learner asks the tutor, about the list of mistakes of their project',
      }),
    });
    newChat();
  };

  switch (page) {
    case 'overview':
      return (
        <Cards
          projectId={projectId}
          files={files}
          things={things}
          of={of}
          isWhole={only === null}
          actions={actions}
          onSection={(id) => openPage(id, only?.id)}
          onGoOver={goOver}
        />
      );
    case 'days':
      return things.length + reading.length > 0 ? (
        <DayList files={files} things={things} reading={reading} actions={actions} />
      ) : (
        <Nothing page={page} />
      );
    case 'files':
      return files.length > 0 ? (
        <FileList files={files} things={things} onOpen={actions.openFile} />
      ) : (
        <NothingToRead isAlone />
      );
    case 'mistakes': {
      const over = things.filter(
        (one): one is MistakeThing => one.kind === 'mistake' && one.isOver,
      );
      return of.mistakes.length + over.length > 0 ? (
        <MistakeList things={of.mistakes} over={over} onOpen={actions.open} onGoOver={goOver} />
      ) : (
        <Nothing page={page} />
      );
    }
    default:
      if (of[page].length === 0) return <Nothing page={page} />;
      return page === 'chats' ? (
        <ChatList things={of.chats} files={files} onOpen={actions.open} />
      ) : page === 'highlights' ? (
        <Notebook
          things={of.highlights}
          sentences={sentences}
          files={files}
          onOpen={actions.open}
        />
      ) : (
        <TileList things={of[page]} onOpen={actions.open} />
      );
  }
}

/** How things come to be on a page. */
const HOW: Record<Exclude<ListingPage, 'overview' | 'files'>, MessageDescriptor> = {
  days: msg`What you read, mark and make appears here, day by day.`,
  chats: msg`Ask about a passage, or start a chat about the whole project.`,
  highlights: msg`Mark a passage in a file to find it here again.`,
  notes: msg`Write notes with math, diagrams, tables, and citations.`,
  aids: msg`Saved quizzes appear here.`,
  mistakes: msg`Fairuz notes here what trips you up, and comes back to it with you.`,
};

/** A page with nothing on it: also one of a single file, which has none of these. */
function Nothing({ page }: { page: keyof typeof HOW }) {
  const { t } = useLingui();
  const { Icon } = PROJECT_PAGES[page];
  // What plugins have there says for itself what it is good for.
  const kinds = useItemKinds().filter(({ is }) => is.about && sectionOfKind(is) === page);
  return (
    <section className="ov-card ov-nothing is-full">
      <Icon size={22} />
      <h2>
        <Trans comment="Title on a page of a project, such as its highlights, without any">
          Nothing here yet
        </Trans>
      </h2>
      <p>{t(HOW[page])}</p>
      {kinds.length > 0 ? (
        <dl>
          {kinds.map(({ pluginId, kind, is }) => (
            <div key={`${pluginId}/${kind}`}>
              <dt>
                <is.icon size={15} />
                {t(is.plural)}
              </dt>
              <dd>{t(is.about!)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

function Cards({
  projectId,
  files,
  things,
  of,
  isWhole,
  actions,
  onSection,
  onGoOver,
}: {
  projectId: string;
  files: readonly Resource[];
  things: readonly Thing[];
  of: {
    chats: ChatThing[];
    highlights: HighlightThing[];
    notes: Thing[];
    aids: Thing[];
    mistakes: MistakeThing[];
  };
  /** Not narrowed to one file. */
  isWhole: boolean;
  actions: OverviewActions;
  onSection: (section: OverviewSection) => void;
  onGoOver: () => void;
}) {
  const { t } = useLingui();
  const today = useTodaysWork(projectId);
  const following = useFollowingFiles(followingInto(projectId));
  const begun = useMemo(() => begunIn(things), [things]);
  const file = fileInUse(files);
  const waiting = begun.question ? [begun.question, ...begun.others] : begun.others;
  // The work of a day is about the whole project.
  const hasToday = isWhole && (today.work.length > 0 || waiting.length > 0);
  const hasContents =
    file !== null &&
    chaptersOf(file.toc, file.pageCount).filter(({ title }) => title !== null).length > 1;
  const filled = (['highlights', 'chats', 'aids', 'notes', 'mistakes'] as const).filter(
    (id) => of[id].length > 0,
  );
  const isFull = filled.length === 5;
  const filesHere = files.length + following.length;
  const hasFiles = files.length > 1 || following.length > 0;
  // A few are a card among the others, and would leave most of a row of their own empty.
  const areFew = hasFiles && filesHere <= FEW_FILES && filled.length > 0;
  const shared = { onOpen: actions.open };
  const cards: Record<CardId, ReactNode> = {
    files: (
      <FilesCard
        key="files"
        isSmall={areFew}
        following={following}
        files={files}
        onOpen={actions.openFile}
        onAll={() => onSection('files')}
      />
    ),
    highlights: (
      <HighlightsCard
        key="highlights"
        {...shared}
        things={of.highlights}
        files={files}
        file={files.length === 1 ? (files[0] ?? null) : null}
        isWide={!isFull}
        onAll={() => onSection('highlights')}
      />
    ),
    chats: <ChatsCard key="chats" {...shared} things={of.chats} onAll={() => onSection('chats')} />,
    aids: <AidsCard key="aids" {...shared} things={of.aids} onAll={() => onSection('aids')} />,
    notes: (
      <NotesCard
        key="notes"
        {...shared}
        title={t(PROJECT_PAGES.notes.name)}
        things={of.notes}
        isWide={isFull && !areFew}
        onAll={() => onSection('notes')}
      />
    ),
    mistakes: (
      <MistakesCard
        key="mistakes"
        {...shared}
        things={of.mistakes}
        onAll={() => onSection('mistakes')}
        onGoOver={onGoOver}
      />
    ),
  };
  const small: CardId[] = areFew ? ['files', ...filled] : filled;
  const { wide, narrow } = inColumns(
    small.map((id) => ({ id, count: id === 'files' ? filesHere : of[id].length })),
  );
  return (
    <div className="ov-cards">
      {file ? (
        <GoOn
          file={file}
          things={things}
          waiting={hasToday ? waiting : []}
          isAlone={!hasToday && !hasContents}
          actions={actions}
        />
      ) : following.length === 0 ? (
        <NothingToRead isAlone={!hasToday} />
      ) : null}
      {hasToday ? (
        <Today today={today} begun={begun} actions={actions} />
      ) : file && hasContents ? (
        <ContentsCard file={file} onOpen={actions.openFile} />
      ) : null}
      {hasFiles && !areFew ? cards.files : null}
      {isFull ? (
        small.map((id) => cards[id])
      ) : (
        // With fewer they are of all heights, and would leave holes in rows.
        <>
          {wide.length > 0 ? (
            <div className={`ov-stack ${narrow.length > 0 ? 'is-wide' : 'is-full'}`}>
              {wide.map((id) => cards[id])}
            </div>
          ) : null}
          {narrow.length > 0 ? (
            <div className="ov-stack">{narrow.map((id) => cards[id])}</div>
          ) : null}
        </>
      )}
    </div>
  );
}

/** A project without a file. */
function NothingToRead({ isAlone }: { isAlone: boolean }) {
  const { openAddFiles } = useWorkbenchDialogs();
  const { newChat } = useTabActions();
  return (
    <section className={`ov-card ov-no-files ${isAlone ? 'is-full' : 'is-wide'}`}>
      <h2>
        <Trans comment="Title on the page of a project without files">Nothing to read yet</Trans>
      </h2>
      <p>
        <Trans>Add a book, slides, a web page or your own notes. Or start with a question.</Trans>
      </p>
      <div>
        <Button variant="primary" icon={<PlusIcon size={13} />} onClick={() => openAddFiles()}>
          <Trans>Add files</Trans>
        </Button>
        <Button icon={<ChatIcon size={14} />} onClick={newChat}>
          <Trans>New chat</Trans>
        </Button>
      </div>
    </section>
  );
}
