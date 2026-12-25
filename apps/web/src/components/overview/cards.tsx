import { Trans, useLingui } from '@lingui/react/macro';
import { type Resource, shownWebAddress } from '@fairuz/contracts';
import { useRef, useState } from 'react';
import { chaptersOf } from '../../lib/outline.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { usePagePreviewUrlBuilder } from '../../state/use-workbench-data.ts';
import { useFollowingFiles, followingInto } from '../../state/following-files.ts';
import { ResourceIcon } from '../resource-icon.tsx';
import { Button } from '../ui/button.tsx';
import { PlusIcon } from '../ui/icons.tsx';
import { Stone } from '../ui/stone.tsx';
import { useWorkbenchDialogs } from '../workbench-dialogs-context.tsx';
import { Card } from './card.tsx';
import { Passage } from './passage.tsx';
import {
  Marks,
  StandingMarks,
  ThingIcon,
  usePageOfFile,
  usePageText,
  useShortFact,
  useStanding,
} from './thing-parts.tsx';
import {
  type ChatThing,
  type HighlightThing,
  type MistakeThing,
  pageOf,
  partIn,
  type Thing,
} from './things.ts';
import { Tile } from './tile.tsx';
import { useFits } from './use-fits.ts';

interface CardProps<T extends Thing> {
  things: readonly T[];
  onOpen: (thing: Thing) => void;
  onAll: () => void;
}

/** The first page of a file, or its kind when that can't be shown. */
export function FileCover({ file }: { file: Resource }) {
  const [isMissing, setMissing] = useState(false);
  const url = usePagePreviewUrlBuilder()(file.id, 1);
  if (!url || isMissing) {
    return (
      <span aria-hidden className="ov-cover is-missing">
        <ResourceIcon kind={file.kind} size={20} />
      </span>
    );
  }
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setMissing(true)}
      className="ov-cover"
    />
  );
}

/** How wide a file is on the shelf, with the room after it. */
const ON_SHELF = 122;

export function FilesCard({
  projectId,
  files,
  onOpen,
  onAll,
}: {
  projectId: string;
  /** Those they were in last come first. */
  files: readonly Resource[];
  onOpen: (file: Resource) => void;
  onAll: () => void;
}) {
  const { t } = useLingui();
  const { openAddFiles } = useWorkbenchDialogs();
  const following = useFollowingFiles(followingInto(projectId));
  const pageOfFile = usePageOfFile();
  const shelf = useRef<HTMLUListElement>(null);
  const fits = useFits(shelf, ON_SHELF);
  const shown = files.slice(0, Math.max(0, fits - following.length));
  return (
    <Card
      title={t({ message: 'Files', context: 'sidebar section' })}
      count={files.length}
      className="is-full"
      onAll={onAll}
      end={
        <Button variant="ghost" icon={<PlusIcon size={13} />} onClick={() => openAddFiles()}>
          <Trans>Add files</Trans>
        </Button>
      }
    >
      <ul
        ref={shelf}
        className="ov-shelf"
        style={{ gridTemplateColumns: `repeat(${fits}, minmax(0, 1fr))` }}
      >
        {following.slice(0, fits).map((item) => (
          <li key={item.id}>
            <span className="ov-shelf-cover">
              <span className="ov-cover is-missing">
                <ResourceIcon kind={item.kind} size={20} />
              </span>
            </span>
            <bdi className="ov-shelf-title">
              {item.title || (item.kind === 'web' ? shownWebAddress(item.address) : '')}
            </bdi>
            <span className="ov-meta">
              <Stone />
              <Trans>Adding…</Trans>
            </span>
          </li>
        ))}
        {shown.map((file) => (
          <li key={file.id}>
            <button type="button" onClick={() => onOpen(file)}>
              <span className="ov-shelf-cover">
                <FileCover file={file} />
              </span>
              <bdi className="ov-shelf-title">{file.title}</bdi>
              <span className="ov-meta">
                {file.lastPage === null ? (
                  <Trans>Not opened yet</Trans>
                ) : (
                  pageOfFile(file, pageOf(file))
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function HighlightsCard({
  things,
  file,
  isWide,
  files,
  onOpen,
  onAll,
}: CardProps<HighlightThing> & {
  isWide: boolean;
  files: readonly Resource[];
  /** The only one there is: then the part of it says more than its name. */
  file: Resource | null;
}) {
  const { t } = useLingui();
  const pageText = usePageText();
  const placeOf = ({ fileId, page }: HighlightThing) =>
    file
      ? (partIn(file, page ?? 1)?.title ?? file.title)
      : files.find(({ id }) => id === fileId)?.title;
  return (
    <Card
      title={t({ message: 'Highlights', context: 'PDF highlights list' })}
      count={things.length}
      className={isWide ? 'is-wide' : ''}
      onAll={things.length > 3 ? onAll : undefined}
    >
      <ul className="ov-rows">
        {things.slice(0, 3).map((thing) => (
          <li key={thing.key}>
            <button type="button" className="ov-row" onClick={() => onOpen(thing)}>
              <Passage thing={thing} />
              <span className="ov-meta">
                <bdi>{placeOf(thing)}</bdi>
                {thing.fileId && thing.page ? (
                  <span>{pageText(thing.fileId, thing.page)}</span>
                ) : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ChatsCard({ things, onOpen, onAll }: CardProps<ChatThing>) {
  const { t } = useLingui();
  const shortFact = useShortFact();
  return (
    <Card title={t`Chats`} count={things.length} onAll={things.length > 5 ? onAll : undefined}>
      <ul className="ov-rows">
        {things.slice(0, 5).map((thing) => (
          <li key={thing.key}>
            <button type="button" className="ov-row" onClick={() => onOpen(thing)}>
              <span className="ov-row-head">
                <bdi>{thing.title}</bdi>
                <span className="ov-meta">{shortFact(thing)}</span>
              </span>
              <span className="ov-snippet" dir="auto">
                {thing.lastWords}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function AidsCard({ things, onOpen, onAll }: CardProps<Thing>) {
  const { t } = useLingui();
  const standing = useStanding();
  return (
    <Card
      title={t({ message: 'Study aids', context: 'section of a project' })}
      count={things.length}
      onAll={things.length > 4 ? onAll : undefined}
    >
      <ul className="ov-rows">
        {things.slice(0, 4).map((thing) => (
          <li key={thing.key}>
            <button type="button" className="ov-row has-icon" onClick={() => onOpen(thing)}>
              <span className="ov-icon">
                <ThingIcon thing={thing} size={16} />
              </span>
              <span>
                <span className="ov-row-head">
                  <bdi>{thing.title}</bdi>
                </span>
                <span className="ov-snippet">{standing(thing)}</span>
                {thing.kind === 'quiz' && thing.marks ? <Marks marks={thing.marks} /> : null}
                {thing.kind === 'item' ? <StandingMarks dots={thing.standing?.dots} /> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function NotesCard({
  title,
  things,
  isWide,
  onOpen,
  onAll,
}: CardProps<Thing> & { title: string; isWide: boolean }) {
  const most = isWide ? 4 : 2;
  return (
    <Card
      title={title}
      count={things.length}
      className={isWide ? 'is-wide' : ''}
      onAll={things.length > most ? onAll : undefined}
    >
      <div className="ov-tiles" data-few="">
        {things.slice(0, most).map((thing) => (
          <Tile key={thing.key} thing={thing} onOpen={onOpen} />
        ))}
      </div>
    </Card>
  );
}

export function MistakesCard({
  things,
  onOpen,
  onAll,
  onGoOver,
}: CardProps<MistakeThing> & { onGoOver: () => void }) {
  const { t } = useLingui();
  const pageText = usePageText();
  return (
    <Card title={t`Mistakes`} count={things.length} onAll={onAll}>
      <ul className="ov-lines">
        {things.slice(0, 4).map((thing) => (
          <li key={thing.key}>
            <button type="button" className="ov-line" onClick={() => onOpen(thing)}>
              <bdi>{thing.title}</bdi>
              {thing.fileId && thing.page ? (
                <span>{pageText(thing.fileId, thing.page)}</span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
      <GoOver onClick={onGoOver} className="ov-card-action" />
    </Card>
  );
}

export function GoOver({
  onClick,
  variant = 'secondary',
  className,
}: {
  onClick: () => void;
  variant?: 'primary' | 'secondary';
  className?: string;
}) {
  return (
    <Button variant={variant} onClick={onClick} className={className}>
      <Trans comment="Button: starts a chat with the tutor about the mistakes they made">
        Go over them with Fairuz
      </Trans>
    </Button>
  );
}

/** The chapters of the one file there is, or that was chosen. */
export function ContentsCard({
  file,
  onOpen,
}: {
  file: Resource;
  onOpen: (file: Resource, page: number) => void;
}) {
  const { t } = useLingui();
  return (
    <Card
      title={t({ message: 'Contents', context: 'PDF table of contents' })}
      className="ov-contents"
    >
      <ChapterList file={file} onOpen={onOpen} />
    </Card>
  );
}

export function ChapterList({
  file,
  onOpen,
  countIn,
}: {
  file: Resource;
  onOpen: (file: Resource, page: number) => void;
  /** Said of each chapter, such as how much they left in it. */
  countIn?: (from: number, to: number) => string | null;
}) {
  const pages = usePageNames();
  const at = file.lastPage === null ? null : pageOf(file);
  return (
    <ul>
      {chaptersOf(file.toc, file.pageCount)
        .filter(({ title }) => title !== null)
        .map(({ title, from, to }) => {
          const isHere = at !== null && at >= from && at <= to;
          return (
            <li key={`${from} ${title}`}>
              <button
                type="button"
                className="ov-line"
                aria-current={isHere || undefined}
                onClick={() => onOpen(file, isHere ? at : from)}
              >
                <bdi>{title}</bdi>
                <span>{countIn?.(from, to)}</span>
                <span className="ov-number">{pages.short(file.id, from)}</span>
              </button>
            </li>
          );
        })}
    </ul>
  );
}
