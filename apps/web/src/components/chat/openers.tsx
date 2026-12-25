import { MARK_CUTS } from '@fairuz/brand';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Opener } from '../../lib/openers.ts';
import './replies.css';
import './openers.css';

/** Where the tutor looks: at the document on one side of the chat, or ahead when there is none. */
export type Look = 'start' | 'end' | 'ahead';

/**
 * Before anything is said: the tutor, looking at what the learner looks at. Large where the
 * chat has a page of its own.
 */
export function LookingMark({ look, isLarge }: { look: Look; isLarge: boolean }) {
  const { arc, nuqta } = MARK_CUTS[isLarge ? 'display' : 'text'];
  const size = isLarge ? 48 : 30;
  return (
    <span aria-hidden data-look={look} className="looking-mark text-stone-900">
      <svg viewBox="0 0 24 24" width={size} height={size} className="block overflow-visible">
        <path fill="currentColor" d={arc} />
        <polygon fill="var(--color-nuqta)" points={nuqta} />
      </svg>
    </span>
  );
}

/** What can be said with one click. */
export function Openers({
  openers,
  setup,
  isAway,
  onPick,
}: {
  openers: readonly Opener[];
  /** Offers to set the project up, when nobody has. */
  setup?: () => void;
  /** Something is being written or sent. */
  isAway: boolean;
  onPick: (opener: Opener) => void;
}) {
  const { t } = useLingui();
  if (openers.length === 0 && !setup) return null;
  return (
    <div
      // Others come in together. The same ones stay as they are while pages are turned.
      key={openers.map(({ message }) => message).join('\n')}
      role="group"
      aria-label={t`What you can do next`}
      inert={isAway}
      className="chat-replies openers"
    >
      {setup ? (
        <button type="button" data-main onClick={setup} className="chat-bubble chat-reply">
          <span className="min-w-0">
            <strong>
              <Trans>Set this project up with me</Trans>
            </strong>
            <small>
              <Trans comment="Under “Set this project up with me”: how long it takes and what follows">
                Two minutes, then we start
              </Trans>
            </small>
          </span>
        </button>
      ) : null}
      {openers.slice(0, setup ? 2 : undefined).map((opener) => (
        <button
          key={opener.message}
          type="button"
          onClick={() => onPick(opener)}
          className="chat-bubble chat-reply"
        >
          <span dir="auto" className="min-w-0">
            {opener.message}
          </span>
        </button>
      ))}
    </div>
  );
}
