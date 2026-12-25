import { type NormalizedBBox, pageOfPlace, type Resource, startOfPlace } from '@fairuz/contracts';
import { useLayoutEffect, useRef, useState } from 'react';
import { usePageToReadUrlBuilder, useReadingTextData } from '../../state/use-workbench-data.ts';
import { AreaCorners, TextStrips } from '../pdf/page-marks.tsx';
import { ResourceIcon } from '../resource-icon.tsx';
import type { HighlightThing } from './things.ts';

/** Shown a little larger than its box, since pages have margins that say nothing. */
const LARGER = 1.08;
/** The words that were marked lie this far down in the box, with what they belong to over them. */
const MARK_AT = 0.82;

/**
 * A page near enough to read, with its highlights, moved up so far that one of them is in
 * view. It has the size of its box, whatever is in it, and comes up once it stands where it belongs.
 */
export function PageLook({
  file,
  page,
  marks,
  about,
  most = Number.POSITIVE_INFINITY,
  isSmall = false,
}: {
  file: Resource;
  page: number;
  /** Those of the page. */
  marks: readonly HighlightThing[];
  /** The one to have in view; the last one on the page by default. */
  about?: HighlightThing | undefined;
  /** No wider than this, in CSS pixels: the words are not to be larger than in the reader. */
  most?: number;
  /** To know it by, and not to read. There can be hundreds of these. */
  isSmall?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  /** Height for a width of 1, once the picture is there. */
  const [aspect, setAspect] = useState<number | null>(null);
  const [isMissing, setMissing] = useState(false);
  const urlOf = usePageToReadUrlBuilder();
  const src = urlOf(file, page, marks.map(({ key }) => key).join(' '), isSmall);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const read = () =>
      setRoom((was) => {
        const { clientWidth: width, clientHeight: height } = element;
        return was.width === width && was.height === height ? was : { width, height };
      });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const mark = about ?? marks.at(-1);
  const markEnd = useEndOnPage(file, page, mark);
  // A slide is seen whole.
  const isWide = aspect !== null && aspect < 1;
  const width = Math.min(most, room.width * (isWide ? 1 : LARGER));
  const height = width * (aspect ?? 0);
  const hidden = Math.max(0, height - room.height);
  const up =
    markEnd === null ? 0 : Math.min(hidden, Math.max(0, markEnd * height - room.height * MARK_AT));

  if (isMissing || !src) {
    return (
      <span aria-hidden className="ov-look is-missing">
        <ResourceIcon kind={file.kind} size={28} />
      </span>
    );
  }
  return (
    <span
      ref={box}
      aria-hidden
      className="ov-look"
      data-wide={isWide || undefined}
      data-cut-above={up > 4 || undefined}
      data-cut-below={hidden - up > 4 || undefined}
    >
      <span
        className="ov-look-page"
        data-shown={(aspect !== null && room.width > 0) || undefined}
        style={{ width, transform: `translate(${(room.width - width) / 2}px, ${-up}px)` }}
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          draggable={false}
          onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
            setAspect(naturalHeight / Math.max(1, naturalWidth))
          }
          onError={() => setMissing(true)}
        />
        {marks.map(({ key, crop }) =>
          // In a text they are in the picture: only the server knows where its lines are.
          crop.spot.in !== 'page' ? null : crop.captureKind === 'crop' ? (
            <AreaCorners key={key} box={crop.spot.bbox} tone="saved" />
          ) : (
            <TextStrips key={key} boxes={crop.spot.boxes} tone="saved" />
          ),
        )}
      </span>
    </span>
  );
}

const endOf = ({ y, height }: NormalizedBBox) => y + height;

/** How far down its page a highlight ends, as a share of it. Null without one. */
function useEndOnPage(file: Resource, page: number, mark: HighlightThing | undefined) {
  const spot = mark?.crop.spot;
  // About where in a text, by the letters before it: its lines are laid out anew each time.
  const { text } = useReadingTextData(spot?.in === 'text' ? file : null);
  if (!spot) return null;
  if (spot.in === 'page') return endOf(spot.bbox);
  const start = text?.pageStarts[page - 1];
  if (!text || !start || pageOfPlace(text.pageStarts, startOfPlace(spot)) !== page) return null;
  const next = text.pageStarts[page];
  const end = next?.part === start.part ? next.at : (text.parts[start.part]?.length ?? start.at);
  return end > start.at ? Math.min(1, (spot.end - start.at) / (end - start.at)) : null;
}
