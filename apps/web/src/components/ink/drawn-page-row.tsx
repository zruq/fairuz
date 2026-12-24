import { Trans } from '@lingui/react/macro';
import type { InkStroke } from '@fairuz/contracts';
import { useEffect, useRef, useState } from 'react';
import { drawStroke } from '../../lib/ink/draw.ts';
import type { FileInk } from '../../state/ink.ts';
import { usePagePreviewUrlBuilder } from '../../state/use-workbench-data.ts';

const WIDTH = 64;
/** A new picture of running text is asked for once the hand has rested this long. */
const REST_MS = 1200;

/** A page that was drawn on, in the list of highlights: a small picture of it, with the ink. */
export function DrawnPageRow({
  resourceId,
  pageNum,
  ink,
  onOpen,
}: {
  resourceId: string;
  pageNum: number;
  ink: FileInk;
  onOpen: () => void;
}) {
  const strokes = ink.onPage(pageNum);
  const isInText = strokes.some(({ on }) => on !== null);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-start hover:bg-stone-50"
    >
      <span
        style={{ width: WIDTH }}
        className="relative block min-h-10 shrink-0 overflow-hidden rounded-xs bg-white ring-1 ring-stone-300"
      >
        {isInText ? (
          <PieceOfText resourceId={resourceId} pageNum={pageNum} ink={ink} />
        ) : (
          <Page resourceId={resourceId} pageNum={pageNum} strokes={strokes} />
        )}
      </span>
      <span className="text-sm text-stone-800">
        <Trans comment="In the list of highlights: a page that the learner drew on">Drawing</Trans>
      </span>
    </button>
  );
}

interface PictureProps {
  resourceId: string;
  pageNum: number;
  strokes: readonly InkStroke[];
}

/** A page that keeps its shape: the ink is drawn over its picture here, as soon as there is some. */
function Page({ resourceId, pageNum, strokes }: PictureProps) {
  const src = usePagePreviewUrlBuilder()(resourceId, pageNum);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The height of the page by its width, once its picture is there. */
  const [aspect, setAspect] = useState<number | null>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || aspect === null) return;
    const width = Math.round(WIDTH * Math.max(1.5, window.devicePixelRatio || 1));
    ctx.canvas.width = width;
    ctx.canvas.height = Math.round(width * aspect);
    for (const stroke of strokes) drawStroke(ctx, stroke, { width, aspect });
  }, [strokes, aspect]);
  return (
    <>
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
            setAspect(naturalHeight / naturalWidth)
          }
          className="block w-full"
        />
      ) : null}
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />
    </>
  );
}

/** A page of running text: only its chapter as a whole says where the ink lies, so it comes with it. */
function PieceOfText({
  resourceId,
  pageNum,
  ink,
}: Pick<PictureProps, 'resourceId' | 'pageNum'> & { ink: FileInk }) {
  // Ink can reach in from the page before or after it, and a tidied stroke has the id it had.
  const strokes = [pageNum - 1, pageNum, pageNum + 1].flatMap((page) => ink.onPage(page));
  const tidied = strokes.filter(({ kind }) => kind !== 'free').length;
  const now = [strokes.length, tidied, strokes.at(-1)?.id].join('-');
  const [shown, setShown] = useState(now);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(now), REST_MS);
    return () => window.clearTimeout(timer);
  }, [now]);
  const src = usePagePreviewUrlBuilder()(resourceId, pageNum, shown);
  return src ? (
    <img src={src} alt="" loading="lazy" className="mx-auto block max-h-28 max-w-full" />
  ) : null;
}
