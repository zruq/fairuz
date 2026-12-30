import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { Crop, NormalizedBBox, TextPlace, TextPoint } from '@fairuz/contracts';
import type { TextCrop } from '../pdf/capture.ts';
import { type ReactNode, useLayoutEffect, useState } from 'react';
import type { Span } from '../../lib/text-index.ts';
import { boxesOf, startOf } from '../../lib/text-marks.ts';
import type { ItemOnPage, ItemsInReader } from '../../state/items-about.ts';
import type { GuidedInReader } from '../guided/guided-in-reader.ts';
import { PART_END_SIZE, PartEndMark } from '../guided/part-end-mark.tsx';
import {
  AreaCorners,
  type MarkTone,
  placed,
  Stone,
  StoneButtons,
  TutorMark,
} from '../pdf/page-marks.tsx';
import { stonesBefore, withStones } from '../pdf/stones.ts';
import { inMarginFrom, ItemSign, MarginSign } from '../pdf/margin-sign.tsx';
import { useAskedLabel, useTutorMarkLabel } from '../pdf/passage-labels.ts';
import type { OpenPart } from './use-text-column.ts';

/** Where something read together ends: with a letter, or with a page of the text. */
export type EndInPart = { part: number } & (
  | { letter: number }
  /** `to` is where the page after it begins, or null when that is in another part. */
  | { from: TextPoint; to: TextPoint | null }
);

/** Where in a part an item of a plugin has its sign. */
export interface ItemInPart {
  about: ItemOnPage;
  at: TextPlace | TextPoint;
}

interface Laid {
  crops: {
    crop: TextCrop;
    box: NormalizedBBox;
    /** Around a picture. */
    frame: NormalizedBBox | null;
    /** Whether what is framed is in right-to-left text. */
    rtl: boolean;
    /** Where the tutor's stone goes, for a mark of its own. */
    start: ReturnType<typeof startOf>;
  }[];
  /** The frame around a picture that is selected, and not saved. */
  pending: NormalizedBBox | null;
  printed: { label: string; y: number }[];
  items: { about: ItemOnPage; y: number }[];
  beside: { bbox: NormalizedBBox; lastLine: NormalizedBBox | undefined } | null;
  /** The frames around pictures that the tutor or a search shows. */
  shown: NormalizedBBox[];
  /** Beside what is read together until here. */
  partEnd: { x: number; y: number; height: number; side: 'left' | 'right' } | null;
}

function Margin({
  room = { left: 0, width: 0 },
  viewWidth,
  children,
}: Pick<Parameters<typeof PartOverlay>[0], 'room' | 'viewWidth'> & { children: ReactNode }) {
  if (viewWidth !== undefined) {
    return (
      <div className="pointer-events-none absolute inset-0">
        <div style={{ width: viewWidth }} className="sticky left-0 h-full *:pointer-events-auto">
          {children}
        </div>
      </div>
    );
  }
  return (
    <div
      style={{ left: room.left, width: room.width || '100%' }}
      className="pointer-events-none absolute inset-y-0 *:pointer-events-auto"
    >
      {children}
    </div>
  );
}

/** What lies over one part of a text: marks in the margin, frames around pictures, and a bar. */
export function PartOverlay({
  open,
  layout,
  height,
  crops,
  noteOf,
  toneOf,
  openCropId,
  pending,
  printedPages,
  items,
  beside,
  shown,
  partEnd,
  isPage,
  room,
  viewWidth,
  guided,
  onOpen,
  onOpenNote,
  onPointCrop,
  onOpenChat,
  onOpenItem,
  children,
}: {
  open: OpenPart;
  /** Another one each time the text is laid out anew. */
  layout: unknown;
  height: number;
  crops: readonly TextCrop[];
  noteOf: (crop: Crop) => string;
  /** Null for one that is not tinted. */
  toneOf: (crop: Crop) => MarkTone | null;
  openCropId: string | null;
  pending: TextPlace | null;
  printedPages: readonly (TextPoint & { label: string })[];
  /** Items of plugins, each with its passage or with where its page begins. */
  items: readonly ItemInPart[];
  /** What `children` are about. */
  beside: Span | null;
  /** What the tutor or a search shows, in this part or another. */
  shown: readonly TextPlace[];
  partEnd: EndInPart | null;
  /** A page of a fixed size: light in both themes. */
  isPage: boolean;
  /** Where the view is over this, for what stands in its margin. All of it, if left out. */
  room?: { left: number; width: number };
  /** For one that is wider than the view: the margin stays in sight when it scrolls to the side. */
  viewWidth?: number;
  guided: GuidedInReader | null;
  onOpen: (crop: Crop) => void;
  onOpenNote: (crop: Crop) => void;
  /** The passage whose sign in the margin is under the pointer or in focus, or null. */
  onPointCrop: (cropId: string | null) => void;
  onOpenChat: (threadId: string) => void;
  onOpenItem: ItemsInReader['onOpenItem'];
  /** Drawn beside that, once it is known where it is. */
  children: ((at: NonNullable<Laid['beside']>) => ReactNode) | null;
}) {
  const { t } = useLingui();
  const tutorMarkLabel = useTutorMarkLabel();
  const askedLabel = useAskedLabel();
  const [laid, setLaid] = useState<Laid | null>(null);
  const { start: from, end: to, picture } = beside ?? {};
  useLayoutEffect(() => {
    const { document, index, part, scale } = open;
    const root = document.documentElement.getBoundingClientRect();
    const frameOf = (place: Span): NormalizedBBox | null => {
      const box = index.pictureAt(place)?.element.getBoundingClientRect();
      if (!box || box.width === 0 || root.height === 0) return null;
      return {
        x: box.left / root.width,
        y: box.top / root.height,
        width: box.width / root.width,
        height: box.height / root.height,
      };
    };
    const isRtl = (element: Element) => getComputedStyle(element).direction === 'rtl';
    const topOf = ({ at, picture }: TextPoint): number | undefined => {
      const drawn = index.pictures[picture];
      const box =
        drawn?.at === at
          ? drawn.element.getBoundingClientRect()
          : index.rangeOf({ start: at, end: at + 1 })?.getBoundingClientRect();
      return box && box.top * scale;
    };
    const letterEnd = (letter: number): Laid['partEnd'] => {
      const at = startOf(document, index, { start: letter, end: letter + 1 });
      return at && { x: at.end, y: at.y, height: at.height, side: at.rtl ? 'left' : 'right' };
    };
    const endOf = (end: EndInPart): Laid['partEnd'] => {
      if ('letter' in end) return letterEnd(end.letter);
      const room = PART_END_SIZE / height;
      if (isPage) return { x: 1, y: 1 - room, height: room, side: 'right' };
      const { from, to } = end;
      const letters = to?.at ?? index.length;
      const last = letters > from.at ? letterEnd(letters - 1) : null;
      const picture = (to?.picture ?? index.pictures.length) - 1;
      const frame = picture >= from.picture ? frameOf({ start: 0, end: 0, picture }) : null;
      const foot = frame ? frame.y + frame.height : 0;
      if (!frame || (last && last.y + last.height >= foot)) return last;
      const rtl = isRtl(index.pictures[picture]!.element);
      const x = rtl ? frame.x : frame.x + frame.width;
      return { x, y: foot - room, height: room, side: rtl ? 'left' : 'right' };
    };
    setLaid({
      crops: crops.flatMap((crop) => {
        const box = boxesOf(document, index, crop.spot)?.bbox;
        const start = crop.byTutor ? startOf(document, index, crop.spot) : null;
        const framed = index.pictureAt(crop.spot);
        const rtl = framed !== undefined && isRtl(framed.element);
        return box ? { crop, box, frame: frameOf(crop.spot), rtl, start } : [];
      }),
      pending: pending && frameOf(pending),
      shown: shown.flatMap((place) => (place.part === part && frameOf(place)) || []),
      printed: printedPages.flatMap((page) => {
        const y = topOf(page);
        return y === undefined ? [] : { label: page.label, y };
      }),
      items: items.flatMap(({ about, at }) => {
        const y = 'start' in at ? boxesOf(document, index, at)?.bbox.y : topOf(at);
        if (y === undefined) return [];
        // Of a page it is in pixels, as the numbers beside the text are.
        return { about, y: 'start' in at ? y : y / height };
      }),
      beside:
        from !== undefined && to !== undefined
          ? boxesOf(document, index, { start: from, end: to, picture })
          : null,
      partEnd: partEnd && endOf(partEnd),
    });
  }, [
    open,
    layout,
    height,
    crops,
    pending,
    printedPages,
    items,
    from,
    to,
    picture,
    shown,
    partEnd,
    isPage,
  ]);
  if (!laid) return null;

  const inMargin = inMarginFrom(height, [
    ...laid.crops
      .filter(({ crop }) => noteOf(crop) || (crop.threadId && !crop.marginNote))
      .map(({ crop, box }) => ({ crop, note: noteOf(crop), y: box.y })),
    ...laid.items,
  ]);
  const withStone = new Set(withStones(laid.crops.filter(({ crop }) => crop.byTutor)));
  const stones = laid.crops.flatMap((one) => {
    const { crop, start } = one;
    return start && withStone.has(one) ? { id: crop.id, crop, at: start, start } : [];
  });
  const before = stonesBefore(stones);

  return (
    <>
      <div className="pointer-events-none absolute inset-0">
        {laid.crops.map((one) => {
          const { crop, box, frame, rtl, start } = one;
          const tone = toneOf(crop);
          const text = crop.extractedText.slice(0, 80);
          return (
            <div key={crop.id}>
              {!frame || !tone ? null : crop.byTutor ? (
                <TutorMark
                  createdAt={crop.createdAt}
                  area={frame}
                  boxes={[]}
                  start={{ x: rtl ? frame.x + frame.width : frame.x, rtl }}
                  before={withStone.has(one) ? 0 : null}
                  open={crop.id === openCropId}
                />
              ) : (
                <AreaCorners box={frame} tone={tone} />
              )}
              {start && !frame && before.has(crop.id) ? (
                <Stone
                  at={start}
                  start={start}
                  before={before.get(crop.id)}
                  className={isPage ? 'text-[#017e99]' : 'text-nuqta'}
                />
              ) : null}
              {/* Clicks go to the text; this is for the keyboard and screen readers. */}
              <button
                type="button"
                aria-label={
                  crop.byTutor
                    ? tutorMarkLabel(text, crop)
                    : crop.onlyAsked && text
                      ? askedLabel(text)
                      : crop.captureKind === 'crop'
                        ? t({
                            message: `Area: ${ph({ text })}`,
                            comment:
                              'Screen-reader label of a selected area; the text is from the PDF',
                          })
                        : t({
                            message: `Highlight: ${ph({ text })}`,
                            comment: 'Screen-reader label of a highlight; the text is from the PDF',
                          })
                }
                aria-expanded={openCropId === crop.id}
                onClick={() => onOpen(crop)}
                style={placed(box)}
                className="absolute rounded-xs outline-offset-4 outline-[#017e99]"
              />
            </div>
          );
        })}
        {laid.shown.map((box, i) => (
          <AreaCorners key={i} box={box} tone="open" />
        ))}
        {laid.pending ? <AreaCorners box={laid.pending} tone="pending" /> : null}
      </div>
      <StoneButtons
        stones={stones
          .filter(({ crop }) => crop.marginNote && crop.byTutor)
          .map((place) => ({ ...place, before: before.get(place.id) }))}
        openId={openCropId}
        onOpen={({ crop }) => onOpen(crop)}
      />
      {guided && laid.partEnd ? (
        <PartEndMark guided={guided} {...laid.partEnd} onPaper={isPage} />
      ) : null}
      <Margin room={room} viewWidth={viewWidth}>
        {laid.printed.map(({ label, y }) => (
          <span
            key={`${label}-${y}`}
            style={{ top: y }}
            className="pointer-events-none! absolute start-1.5 text-2xs text-stone-500 tabular-nums"
          >
            {label}
          </span>
        ))}
        {inMargin.map((sign) =>
          'about' in sign ? (
            <ItemSign
              key={sign.about.id}
              about={sign.about}
              top={sign.top}
              onPaper={isPage}
              onOpen={onOpenItem}
            />
          ) : (
            <MarginSign
              key={sign.crop.id}
              crop={sign.crop}
              note={sign.note}
              top={sign.top}
              isOpen={sign.crop.id === openCropId}
              onPaper={isPage}
              onPoint={onPointCrop}
              onOpenNote={onOpenNote}
              onOpenChat={onOpenChat}
            />
          ),
        )}
      </Margin>
      {children && laid.beside ? (
        <div dir={document.documentElement.dir} className="contents">
          {children(laid.beside)}
        </div>
      ) : null}
    </>
  );
}
