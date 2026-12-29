import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Resource } from '@fairuz/contracts';
import { isolate } from '../../lib/isolate.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { Button } from '../ui/button.tsx';
import { PageLook } from './page-look.tsx';
import { usePageOfFile, ThingIcon } from './thing-parts.tsx';
import { type HighlightThing, pageOf, partIn, type Thing } from './things.ts';
import type { OverviewActions } from './use-overview.ts';

/** How large the words of a page get at most, by the width of that page. */
const WIDEST_PAGE = 580;

/** The one place to look first: the page they were on, near enough to read on from. */
export function GoOn({
  file,
  things,
  waiting,
  isAlone,
  actions,
}: {
  file: Resource;
  things: readonly Thing[];
  /** Those that stand in the card beside it already. */
  waiting: readonly Thing[];
  isAlone: boolean;
  actions: OverviewActions;
}) {
  const { t } = useLingui();
  const pageOfFile = usePageOfFile();
  const page = pageOf(file);
  const isNew = file.lastPage === null;
  const pageCount = file.pageCount;
  const part = isNew ? null : partIn(file, page);
  const here = things.filter((thing) => thing.fileId === file.id && thing.page === page);
  const marks = here
    .filter((thing): thing is HighlightThing => thing.kind === 'highlight')
    .toReversed();
  const others = here.filter((thing) => thing.kind !== 'highlight' && !waiting.includes(thing));
  const go = () => actions.openFile(file, page);
  return (
    <section className={`ov-card ov-go-on ${isAlone ? 'is-alone' : 'is-wide'}`}>
      <div className="ov-go-on-words" dir={directionOfText(part?.title ?? file.title)}>
        {part ? (
          <p className="ov-go-on-file">
            <bdi>{file.title}</bdi>
          </p>
        ) : null}
        <h2>
          <bdi>{part?.title ?? file.title}</bdi>
        </h2>
        <p className="ov-ahead">
          <bdi>
            {isNew ? (
              <Trans>Not opened yet</Trans>
            ) : (
              <Ahead
                left={(part?.to ?? pageCount) - page}
                next={part?.next ?? null}
                isPart={part !== null}
              />
            )}
          </bdi>
        </p>
        {others.length > 0 ? (
          <ul>
            {others.slice(0, 2).map((thing) => (
              <li key={thing.key}>
                <button type="button" className="ov-line" onClick={() => actions.open(thing)}>
                  <ThingIcon thing={thing} />
                  <bdi>{thing.title}</bdi>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="ov-go-on-foot">
          {isNew ? null : (
            <>
              <span className="ov-meta">{pageOfFile(file, page)}</span>
              <Progress page={page} pageCount={file.pageCount} />
            </>
          )}
          <Button variant="primary" onClick={go}>
            {isNew ? (
              <Trans comment="Button that opens a file for the first time">Start reading</Trans>
            ) : (
              <Trans comment="Button that opens a file on the page where they stopped">
                Go on reading
              </Trans>
            )}
          </Button>
        </div>
      </div>
      <button
        type="button"
        // The button beside it does the same.
        tabIndex={-1}
        aria-label={t`Go to page ${ph({ page })}`}
        className="ov-go-on-page"
        onClick={go}
      >
        <PageLook
          key={`${file.id} ${page}`}
          file={file}
          page={page}
          marks={marks}
          most={WIDEST_PAGE}
        />
      </button>
    </section>
  );
}

/** “7 pages left in this part. Then comes “Work of the heart”.” */
function Ahead({ left, next, isPart }: { left: number; next: string | null; isPart: boolean }) {
  const { t } = useLingui();
  const pages = isPart
    ? left > 0
      ? t({
          message: plural(left, {
            one: '# page left in this part.',
            other: '# pages left in this part.',
          }),
          comment: 'How far it is to the end of the chapter or section they are reading',
        })
      : t({ message: 'The last page of this part.', comment: 'Of a chapter or section' })
    : left > 0
      ? t({
          message: plural(left, { one: '# page left.', other: '# pages left.' }),
          comment: 'How far it is to the end of the file they are reading',
        })
      : t({ message: 'The last page.', comment: 'Of the file they are reading' });
  return (
    <>
      {pages}
      {next ? (
        <>
          {' '}
          {t({
            message: `Then comes “${ph({ title: isolate(next) })}”.`,
            comment: 'The next chapter or section; use your language’s quotation marks',
          })}
        </>
      ) : null}
    </>
  );
}

export function Progress({ page, pageCount }: { page: number; pageCount: number }) {
  if (!pageCount) return null;
  return (
    <span aria-hidden className="ov-bar">
      <i style={{ width: `${(page / pageCount) * 100}%` }} />
    </span>
  );
}
