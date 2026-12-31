import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Resource } from '@fairuz/contracts';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { usePageNames } from '../../lib/page-names.ts';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';
import { ArrowUpIcon, CloseIcon } from '../ui/icons.tsx';
import type { HighlightInUse } from './use-highlight-in-use.ts';

type InUse = Pick<
  HighlightInUse,
  'busy' | 'notice' | 'setNotice' | 'confirmRemove' | 'setConfirmRemove' | 'removeConfirmed'
>;

/**
 * What is around the text of a file, on its pages or not: the toolbar above, the side panel beside,
 * and what the reader has to say about the file, a highlight or the way back.
 */
export function ReaderFrame({
  resource,
  rootRef,
  onKeyDown,
  toolbar,
  panel,
  narrow,
  inUse,
  back,
  tip,
  children,
}: {
  resource: Resource;
  rootRef: RefObject<HTMLDivElement | null>;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  toolbar: ReactNode;
  panel: ReactNode;
  narrow: boolean;
  inUse: InUse;
  /** The page that a link was followed from. */
  back: { page: number; below: boolean; onGo: () => void; onDismiss: () => void } | null;
  /** Shown where the way back is not. */
  tip: ReactNode;
  /** The text itself, and what lies over it. */
  children: ReactNode;
}) {
  const { t } = useLingui();
  const pages = usePageNames();
  const { notice, setNotice } = inUse;
  return (
    <div
      ref={rootRef}
      data-pdf-reader
      onKeyDown={onKeyDown}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {toolbar}
      <div className={`flex min-h-0 flex-1 overflow-hidden ${narrow ? 'flex-col' : ''}`}>
        {panel}
        <div className="relative flex min-h-0 min-w-0 flex-1">
          {children}

          {back && !notice ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4">
              <p className="fairuz-message pointer-events-auto gap-0.5 ps-1">
                <Button
                  variant="ghost"
                  icon={<ArrowUpIcon size={16} className={back.below ? 'rotate-180' : undefined} />}
                  onClick={back.onGo}
                >
                  <Trans comment="Button that returns to the page a link in the PDF was followed from, or a search started from">
                    Back to p. {ph({ page: pages.name(resource.id, back.page) })}
                  </Trans>
                </Button>
                <Button
                  variant="ghost"
                  icon={<CloseIcon size={12} />}
                  aria-label={t`Dismiss`}
                  onClick={back.onDismiss}
                />
              </p>
            </div>
          ) : null}
          {!back && !notice ? tip : null}

          {notice ? (
            <div
              role="status"
              className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4"
            >
              <p className="fairuz-message pointer-events-auto min-w-0">
                <span dir="auto" className="truncate">
                  {notice.text}
                </span>
                <Button
                  onClick={() => {
                    setNotice(null);
                    notice.action.run();
                  }}
                >
                  {notice.action.label}
                </Button>
              </p>
            </div>
          ) : null}
        </div>
      </div>
      <RemoveDialog {...inUse} />
    </div>
  );
}

/** A highlight with a note is about to go: what about the note? */
function RemoveDialog({ confirmRemove, setConfirmRemove, removeConfirmed, busy }: InUse) {
  const { t } = useLingui();
  return (
    <DialogRoot
      open={confirmRemove !== null}
      onOpenChange={(next) => {
        if (!next) setConfirmRemove(null);
      }}
    >
      <DialogContent
        wide
        title={
          confirmRemove?.captureKind === 'crop' ? t`Remove this area?` : t`Remove this highlight?`
        }
        description={t`Keep its comment as a note, or remove both?`}
      >
        <DialogFooter>
          <DialogClose
            render={
              <Button variant="ghost">
                <Trans>Cancel</Trans>
              </Button>
            }
          />
          <Button variant="secondary" disabled={busy} onClick={() => removeConfirmed(true)}>
            <Trans context="when removing a highlight">Keep as a note</Trans>
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => removeConfirmed(false)}>
            <Trans>Remove both</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}

/** Tells who can't see it that something is tinted: what the tutor or a search shows. */
export function PassageStatus({ shown, isSearch }: { shown: boolean; isSearch: boolean }) {
  return (
    <p role="status" className="sr-only">
      {!shown ? null : isSearch ? (
        <Trans comment="Read out by screen readers when the learner opens a search result and the words that were searched for are highlighted on the page">
          Search matches are highlighted on this page
        </Trans>
      ) : (
        <Trans comment="Read out by screen readers when the tutor, or a link the learner followed, shows a passage on a page">
          A passage is highlighted on this page
        </Trans>
      )}
    </p>
  );
}
