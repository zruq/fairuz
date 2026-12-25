import { MARK_CUTS } from '@fairuz/brand';
import { useLingui } from '@lingui/react/macro';
import type { ResourceKind } from '@fairuz/contracts';
import { type CSSProperties, useEffect, useLayoutEffect, useRef } from 'react';
import { type Cover, COVERS_MAX } from '../../lib/covers.ts';
import { useNewProject } from '../../state/new-project.ts';
import { endReaction, useReactions } from '../../state/reactions.ts';
import { ReactingMark } from '../brand/reacting-mark.tsx';
import { ResourceIcon } from '../resource-icon.tsx';

/** How far the nuqta can go under the arc. Any further, and its corners meet the arc. */
const REACH = { side: 2.9, up: 0.7, down: 2.4 };
/** The arc leans after it by this many degrees, like an eyebrow. */
const TILT = 4;
const { arc, nuqta } = MARK_CUTS.display;
/** Before it reacts, the pages make way and the nuqta comes back under the arc. */
const CLEAR = { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' };
const HOME = { transform: 'none', scale: '1' };
/** Under reduced motion nothing moves out of the way: the still takes the place of all of it. */
const clearMs = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : CLEAR.duration;

/** What the nuqta, which is the tutor, is doing. */
export type NuqtaMode = 'looking' | 'waiting' | 'busy' | 'reading';

/**
 * The Fairuz mark, large, and the one thing on screen from the first step to the last. What is
 * studied goes under its arc; its nuqta looks around, waits beside the file, swings while something
 * is under way, then reads. When the tutor reacts to what is said, all of it does.
 */
export function Ring({
  mode,
  dragging,
  onChoose,
}: {
  mode: NuqtaMode;
  dragging: boolean;
  onChoose: () => void;
}) {
  const { t } = useLingui();
  const root = useRef<HTMLButtonElement>(null);
  const files = useNewProject((s) => s.files);
  const opening = useNewProject((s) => s.opening);
  const threadId = useNewProject((s) => s.threadId);
  const reacting = useReactions((s) => (threadId && !opening ? s[threadId] : undefined));

  // Wherever it is, on a page or swinging, and back there afterwards.
  useLayoutEffect(() => {
    if (!reacting || clearMs() === 0) return;
    const parts = [
      ...(root.current?.querySelectorAll('.onboarding-look, .onboarding-size, .fairuz-nuqta') ??
        []),
    ];
    const home = parts.map((part) =>
      part.animate([{ ...HOME, offset: 1 }], { ...CLEAR, fill: 'forwards' }),
    );
    return () => {
      home.forEach((way) => way.cancel());
      for (const part of parts) part.animate([{ ...HOME, offset: 0 }], CLEAR);
    };
  }, [reacting]);

  useEffect(() => {
    if (mode !== 'looking') return;
    const look = (e: MouseEvent) => {
      const box = root.current?.getBoundingClientRect();
      if (!box) return;
      const x = e.clientX - (box.left + box.width / 2);
      const y = e.clientY - (box.top + box.height / 2);
      const far = Math.hypot(x, y) + box.width * 0.2;
      const down = (y / far) * (y < 0 ? REACH.up : REACH.down);
      root.current?.style.setProperty('--x', `${(x / far) * REACH.side}px`);
      root.current?.style.setProperty('--y', `${down}px`);
      root.current?.style.setProperty('--tilt', `${(x / far) * TILT}deg`);
    };
    window.addEventListener('pointermove', look);
    // The pointer says nothing while a file is dragged.
    window.addEventListener('dragover', look);
    return () => {
      window.removeEventListener('pointermove', look);
      window.removeEventListener('dragover', look);
    };
  }, [mode]);

  const shown = files
    .flatMap(({ item, covers }) =>
      (covers.length > 0 ? covers : [null]).map((cover) => ({
        key: cover?.id ?? item.id,
        kind: item.kind,
        cover,
      })),
    )
    .slice(-COVERS_MAX);
  return (
    <button
      ref={root}
      type="button"
      aria-label={files.length > 0 ? t`Add another file` : t`Choose files`}
      disabled={opening}
      onClick={onChoose}
      data-mode={mode}
      data-dragging={dragging || undefined}
      data-reacting={reacting ? true : undefined}
      className="onboarding-ring"
    >
      <svg viewBox="0 0 24 24" aria-hidden>
        <path className="onboarding-arc" fill="currentColor" d={arc} />
      </svg>
      <span className="onboarding-held">
        {shown.map(({ key, ...page }, i) => (
          <FirstPage key={key} {...page} place={i - (shown.length - 1) / 2} />
        ))}
      </span>
      <svg
        viewBox="0 0 24 24"
        aria-hidden
        className={mode === 'busy' ? 'fairuz-mark-working' : undefined}
      >
        <g className="onboarding-look">
          <g className="onboarding-size">
            <polygon className="fairuz-nuqta" points={nuqta} />
          </g>
        </g>
      </svg>
      {threadId && reacting ? (
        <ReactingMark
          cut="display"
          reaction={reacting.reaction}
          startsAt={reacting.at + clearMs()}
          onEnd={() => endReaction(threadId, reacting.turnId)}
        />
      ) : null}
    </button>
  );
}

const A4 = 0.707;
const SLIDE = 16 / 9;

/** Paper with its kind on it, for a file without a picture. `place` counts from the middle one. */
function FirstPage({
  kind,
  cover,
  place,
}: {
  kind: ResourceKind;
  cover: Cover | null;
  place: number;
}) {
  const aspect = cover?.aspect ?? (kind === 'slides' ? SLIDE : A4);
  // As much paper for every shape: a slide is wider than a page, not larger.
  const style = { '--i': place, aspectRatio: aspect, width: `${36.5 * Math.sqrt(aspect)}%` };
  return (
    <span aria-hidden className="onboarding-page" style={style as CSSProperties}>
      {cover ? <img src={cover.src} alt="" draggable={false} /> : <ResourceIcon kind={kind} />}
    </span>
  );
}
