import { Trans, useLingui } from '@lingui/react/macro';
import { dayOf, type MistakePoint } from '@fairuz/contracts';
import { useRef } from 'react';
import { useFormatters } from '../../../i18n/format.ts';
import { directionOfText } from '../../../lib/text-direction.ts';
import { Quote, Words } from './mistake-parts.tsx';

/** What was misunderstood about the idea: what they said, and one sentence on what holds instead. */
export function MistakePoints({
  points,
  flaggedAt,
  isCovered,
  onShow,
}: {
  points: readonly MistakePoint[];
  flaggedAt: string;
  /** Whether what holds instead is covered, so that they think of it themselves. */
  isCovered: (point: MistakePoint) => boolean;
  /** Not while they write: then it would only be copied. */
  onShow: ((id: string) => void) | null;
}) {
  return (
    <section className="mistake-row">
      <h2>
        <Trans comment="Heading over what the learner said, which was wrong">You said</Trans>
      </h2>
      <ul className="mistake-points">
        {points.map((point) => (
          <Point
            key={point.id}
            point={point}
            flaggedAt={flaggedAt}
            isCovered={isCovered(point)}
            onShow={onShow && (() => onShow(point.id))}
          />
        ))}
      </ul>
    </section>
  );
}

function Point({
  point: { said, right, clearedAt },
  flaggedAt,
  isCovered,
  onShow,
}: {
  point: MistakePoint;
  flaggedAt: string;
  isCovered: boolean;
  onShow: (() => void) | null;
}) {
  const { t } = useLingui();
  const format = useFormatters();
  const rightRef = useRef<HTMLParagraphElement>(null);
  /** The button goes with it, so the keyboard goes to what it covered. */
  const show = () => {
    rightRef.current?.focus({ preventScroll: true });
    onShow?.();
  };
  /** The day it was said, when that is not the one on the cover. */
  const dayText = (at: string) =>
    dayOf(new Date(at)) === dayOf(new Date(flaggedAt))
      ? null
      : format.date(at, { day: 'numeric', month: 'long' });
  const cleared = clearedAt ? (
    <Trans comment="Beside something the learner had wrong and has said right since">
      Cleared up
    </Trans>
  ) : null;
  return (
    <li data-cleared={clearedAt !== null || undefined}>
      {said.map(({ words, at }, i) => {
        const beside = (i === 0 && cleared) || dayText(at);
        return (
          <div key={words} dir={directionOfText(words)} className="mistake-point-said">
            <Quote>{words}</Quote>
            {beside ? (
              <i>
                <bdi>{beside}</bdi>
              </i>
            ) : null}
          </div>
        );
      })}
      <div dir={directionOfText(right)} className="mistake-point-said">
        <p
          ref={rightRef}
          tabIndex={-1}
          className="mistake-point-right"
          data-covered={isCovered || undefined}
        >
          <span aria-hidden={isCovered || undefined}>
            <Words text={right} />
          </span>
          {isCovered && onShow ? (
            <button type="button" aria-label={t`Show the explanation`} onClick={show}>
              <span>
                <Trans comment="Button over covered words: uncovers them">Show</Trans>
              </span>
            </button>
          ) : null}
        </p>
        {said.length === 0 && cleared ? (
          <i>
            <bdi>{cleared}</bdi>
          </i>
        ) : null}
      </div>
    </li>
  );
}
