import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { NormalizedBBox } from '@fairuz/contracts';
import { type RefObject, useEffect, useRef } from 'react';
import { siteIn } from '../../lib/link-check.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { usePlaceBeside } from './use-place-beside.ts';
import { Button } from '../ui/button.tsx';

/** A web address with the site it leads to in bold. */
function Address({ url }: { url: string }) {
  const [before, site, after] = siteIn(url);
  return (
    <bdi dir="ltr">
      {before}
      <b className="font-semibold">{site}</b>
      {after}
    </bdi>
  );
}

/** In the corner, as in a browser: where the link under the pointer or in focus leads. */
export function PointedLink({
  resourceId,
  ...target
}: { resourceId: string } & ({ url: string } | { page: number })) {
  const { t } = useLingui();
  const pages = usePageNames();
  return (
    <p
      aria-hidden
      dir="auto"
      className="pointer-events-none absolute start-0 bottom-0 z-30 max-w-[80%] truncate rounded-se-md border border-stone-200 bg-white px-2 py-1 text-xs text-stone-700"
    >
      {'url' in target ? (
        <Address url={target.url} />
      ) : (
        t`Go to page ${ph({ page: pages.name(resourceId, target.page) })}`
      )}
    </p>
  );
}

/** Where a link of the PDF leads, before it opens in the browser. */
export function LinkCard({
  url,
  box,
  viewport,
  onOpen,
}: {
  url: string;
  box: NormalizedBBox;
  viewport: RefObject<HTMLElement | null>;
  onOpen: () => void;
}) {
  const { t } = useLingui();
  const { ref, style } = usePlaceBeside(box, undefined, viewport);
  const button = useRef<HTMLButtonElement | null>(null);
  // Once it is in place: until then it is hidden, and can't take the focus.
  const ready = style.visibility === 'visible';
  useEffect(() => {
    if (ready) button.current?.focus({ preventScroll: true });
  }, [ready]);
  return (
    <div
      ref={ref}
      role="group"
      aria-label={t({
        message: 'Link',
        comment: 'Screen-reader name of the box that shows where a link in the PDF leads',
      })}
      style={style}
      className="fairuz-sheet absolute z-20 flex w-max items-center gap-3 p-1 ps-3.5 text-sm"
    >
      <span className="max-h-24 max-w-96 min-w-0 overflow-y-auto py-1 break-all">
        <Address url={url} />
      </span>
      <Button ref={button} onClick={onOpen}>
        <Trans>Open link</Trans>
      </Button>
    </div>
  );
}
