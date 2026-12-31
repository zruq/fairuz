import type { ResourceKind } from '@fairuz/contracts';
import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';
import { type Look, lookAt } from '../../lib/covers.ts';
import type { IntakeItem } from '../../lib/file-intake.ts';
import { ResourceIcon } from '../resource-icon.tsx';

const A4 = 0.707;
const SLIDE = 16 / 9;
/** Of a pile of photos: enough to see that it is one. */
const PILE = 3;

/** Null until it was looked at, which waits until `seen` is on screen: a zip can hold hundreds. */
export function useLook(
  file: File | null,
  kind: ResourceKind,
  seen: RefObject<HTMLElement | null>,
): Look | null {
  const [look, setLook] = useState<{ of: File; look: Look } | null>(null);
  useEffect(() => {
    const element = seen.current;
    if (!file || !element) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void lookAt(file, kind, controller.signal).then((found) => {
        if (found && !controller.signal.aborted) setLook({ of: file, look: found });
      });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [file, kind, seen]);
  return look && look.of === file ? look.look : null;
}

/** The first page of what is about to be added; of photos, the first few in a pile. */
export function FileLook({ item, look }: { item: IntakeItem; look: Look | null }) {
  if (item.kind !== 'images') return <Sheet kind={item.kind} look={look} />;
  const pile = item.pictures.slice(0, PILE);
  return pile
    .map((picture, i) => (
      <Photo
        key={picture.id}
        file={picture.file}
        turns={picture.turns}
        place={pile.length > 1 ? i - (pile.length - 1) / 2 : 0}
      />
    ))
    .toReversed();
}

function Photo({ file, turns, place }: { file: File; turns: number; place: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const look = useLook(file, 'images', ref);
  return <Sheet ref={ref} kind="images" look={look} turns={turns} place={place} />;
}

/** Bare paper until it is known what is on it, and its kind for one that shows nothing. */
export function Sheet({
  ref,
  kind,
  look,
  turns = 0,
  place = 0,
}: {
  ref?: RefObject<HTMLSpanElement | null>;
  kind: ResourceKind;
  look: Look | null;
  turns?: number;
  place?: number;
}) {
  const cover = look?.cover;
  const style = {
    '--aspect': cover?.aspect ?? (kind === 'slides' ? SLIDE : A4),
    '--i': place,
    '--turns': turns,
  };
  return (
    <span ref={ref} aria-hidden className="add-sheet" style={style as CSSProperties}>
      {cover ? (
        <img src={cover.src} alt="" draggable={false} />
      ) : look?.begins ? (
        <span dir="auto" className="add-begins">
          {look.begins}
        </span>
      ) : look || kind === 'web' ? (
        <ResourceIcon kind={kind} />
      ) : null}
    </span>
  );
}
