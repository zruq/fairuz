import { Trans, useLingui } from '@lingui/react/macro';
import { type Resource, shownWebAddress } from '@fairuz/contracts';
import { useRef } from 'react';
import { chaptersOf } from '../../lib/outline.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { directionOfFile, directionOfText } from '../../lib/text-direction.ts';
import { usePagePreviewUrlBuilder } from '../../state/use-workbench-data.ts';
import type { FollowingFile } from '../../state/following-files.ts';
import { MathLabel } from '../chat/tokens/math-label.tsx';
import { ResourceIcon } from '../resource-icon.tsx';
import { Button } from '../ui/button.tsx';
import { PlusIcon } from '../ui/icons.tsx';
import { Stone } from '../ui/stone.tsx';
import { useWorkbenchDialogs } from '../workbench-dialogs-context.tsx';
import { Card } from './card.tsx';
import { Progress } from './go-on.tsx';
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
import { usePicture } from '../../lib/use-picture.ts';
import { Tile } from './tile.tsx';
import { useFits } from './use-fits.ts';

interface CardProps<T extends Thing> {
  things: readonly T[];
  onOpen: (thing: Thing) => void;
  onAll: () => void;
}

/** The first page of a file, or its kind when that can't be shown. */
export function FileCover({ file }: { file: Resource }) {
  const url = usePagePreviewUrlBuilder()(file.id, 1);
  const { isMissing, img } = usePicture(url);
  if (!url || isMissing) {
    return (
      <span aria-hidden className="ov-cover is-missing">
        <ResourceIcon kind={file.kind} size={20} />
      </span>
    );
  }
  return <img src={url} alt="" draggable={false} className="ov-cover" {...img} />;
}

/** Up to so many are rows in a card like the others. With more there is a shelf over the whole width. */
export const FEW_FILES = 3;

interface FilesProps {
  /** Those that are being added. */
  following: readonly FollowingFile[];
  /** Those they were in last come first. */
  files: readonly Resource[];
  onOpen: (file: Resource) => void;
}

export function FilesCard({
  isSmall,
  onAll,
  ...props
}: FilesProps & { isSmall: boolean; onAll: () => void }) {
  const { t } = useLingui();
  const { openAddFiles } = useWorkbenchDialogs();
  return (
    <Card
      title={t({ message: 'Files', context: 'sidebar section' })}
      count={props.files.length}
      className={isSmall ? '' : 'is-full'}
      // In a small one they are all there.
      onAll={isSmall ? undefined : onAll}
      end={
        <Button variant="ghost" icon={<PlusIcon size={13} />} onClick={() => openAddFiles()}>
          <Trans>Add files</Trans>
        </Button>
      }
    >
      {isSmall ? <FileRows {...props} /> : <Shelf {...props} />}
    </Card>
  );
}

/** Each with its cover, and beside that how far they are in it. */
function FileRows({ following, files, onOpen }: FilesProps) {
  return (
    <ul
      className="ov-rows ov-few-files"
      data-many={following.length + files.length > 2 || undefined}
    >
      {following.map((item) => (
        <li key={item.id}>
          <span className="ov-row">
            <span className="ov-few-cover">
              <CoverToCome item={item} />
            </span>
            <span>
              <TitleToCome item={item} />
            </span>
          </span>
        </li>
      ))}
      {files.map((file) => (
        <li key={file.id}>
          <button
            type="button"
            dir={directionOfText(file.title)}
            className="ov-row"
            onClick={() => onOpen(file)}
          >
            <span className="ov-few-cover">
              <FileCover file={file} />
            </span>
            <span>
              <bdi className="ov-shelf-title">{file.title}</bdi>
              <WhereInFile file={file} />
              {file.lastPage === null ? null : (
                <Progress page={pageOf(file)} pageCount={file.pageCount} />
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** How wide a file is on the shelf, with the room after it. */
const ON_SHELF = 122;

function Shelf({ following, files, onOpen }: FilesProps) {
  const shelf = useRef<HTMLUListElement>(null);
  const fits = useFits(shelf, ON_SHELF);
  return (
    <ul
      ref={shelf}
      className="ov-shelf"
      style={{ gridTemplateColumns: `repeat(${fits}, minmax(0, 1fr))` }}
    >
      {following.slice(0, fits).map((item) => (
        <li key={item.id}>
          <span className="ov-shelf-cover">
            <CoverToCome item={item} />
          </span>
          <TitleToCome item={item} />
        </li>
      ))}
      {files.slice(0, Math.max(0, fits - following.length)).map((file) => (
        <li key={file.id}>
          <button type="button" dir={directionOfText(file.title)} onClick={() => onOpen(file)}>
            <span className="ov-shelf-cover">
              <FileCover file={file} />
            </span>
            <bdi className="ov-shelf-title">{file.title}</bdi>
            <WhereInFile file={file} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function WhereInFile({ file }: { file: Resource }) {
  const pageOfFile = usePageOfFile();
  return (
    <span className="ov-meta">
      {file.lastPage === null ? <Trans>Not opened yet</Trans> : pageOfFile(file, pageOf(file))}
    </span>
  );
}

const CoverToCome = ({ item }: { item: FollowingFile }) => (
  <span className="ov-cover is-missing">
    <ResourceIcon kind={item.kind} size={20} />
  </span>
);

const TitleToCome = ({ item }: { item: FollowingFile }) => (
  <>
    <bdi className="ov-shelf-title">
      {item.title || (item.kind === 'web' ? shownWebAddress(item.address) : '')}
    </bdi>
    <span className="ov-meta">
      <Stone />
      <Trans>Adding…</Trans>
    </span>
  </>
);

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
            <button
              type="button"
              dir={directionOfText(thing.title)}
              className="ov-row"
              onClick={() => onOpen(thing)}
            >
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
            <button
              type="button"
              dir={directionOfText(thing.title)}
              className="ov-row"
              onClick={() => onOpen(thing)}
            >
              <span className="ov-row-head">
                <bdi>{thing.title}</bdi>
                <span className="ov-meta">
                  <bdi>{shortFact(thing)}</bdi>
                </span>
              </span>
              <span className="ov-snippet" dir="auto">
                <MathLabel text={thing.lastWords} />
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
            <button
              type="button"
              dir={directionOfText(thing.title)}
              className="ov-row has-icon"
              onClick={() => onOpen(thing)}
            >
              <span className="ov-icon">
                <ThingIcon thing={thing} size={16} />
              </span>
              <span>
                <span className="ov-row-head">
                  <bdi>{thing.title}</bdi>
                </span>
                <span className="ov-snippet">
                  <bdi>{standing(thing)}</bdi>
                </span>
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
            <button
              type="button"
              dir={directionOfText(thing.title)}
              className="ov-line"
              onClick={() => onOpen(thing)}
            >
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
  const chapters = chaptersOf(file.toc, file.pageCount).filter(({ title }) => title !== null);
  return (
    <ul dir={directionOfFile(file, chapters.map(({ title }) => title).join(' '))}>
      {chapters.map(({ title, from, to }) => {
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
              <span>
                <bdi>{countIn?.(from, to)}</bdi>
              </span>
              <span className="ov-number">{pages.short(file.id, from)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
