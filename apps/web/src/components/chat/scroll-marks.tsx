import {
  attachmentsAsLabels,
  markdownParts,
  messageText,
  type ThreadMessage,
} from '@fairuz/contracts';
import { useLingui } from '@lingui/react/macro';
import { type ComponentType, type CSSProperties, useState } from 'react';
import { linksAsWords } from '../../lib/rich-text.ts';
import { moveFocus } from './questions/focus.ts';
import { MathLabel } from './tokens/math-label.tsx';

/** A question of the learner's, as a mark shows it. */
export interface Mark {
  /** Of its exchange. */
  id: string;
  asked: ThreadMessage;
  reply: ThreadMessage | null;
  /** What the tutor made in its reply. */
  made: { title: string; icon: ComponentType<{ size?: number; className?: string }> } | null;
}

/** With fewer there is nothing to find one's way in. */
const FEWEST = 3;
/** From here on the marks stand too close for an icon. */
const MANY = 28;

const wordsOf = (message: ThreadMessage) => attachmentsAsLabels(messageText(message));

/**
 * A line for each question in the margin of a chat: where the learner is in it, and the way
 * to the others. Pointing at one shows the question and how the reply begins.
 */
export function ScrollMarks({
  marks,
  current,
  onGo,
}: {
  marks: readonly Mark[];
  /** The mark of what is being read. */
  current: string | null;
  onGo: (id: string) => void;
}) {
  const { t } = useLingui();
  const [over, setOver] = useState<number | null>(null);
  /** Gone to: its card is out of the way of the text it led to. */
  const [isThere, setIsThere] = useState(false);
  if (marks.length < FEWEST) return null;
  const pointAt = (index: number) => {
    setOver(index);
    setIsThere(false);
  };
  const shown = over === null || isThere ? undefined : marks[over];
  const at = marks.findIndex((mark) => mark.id === current);
  return (
    <nav
      aria-label={t`Your messages in this chat`}
      className="chat-marks"
      style={{ '--count': marks.length, '--over': over ?? 0 } as CSSProperties}
      onPointerLeave={() => setOver(null)}
      onBlur={() => setOver(null)}
    >
      <ol onKeyDown={(e) => moveFocus(e, 'button')}>
        {marks.map((mark, i) => {
          const Icon = marks.length <= MANY ? mark.made?.icon : undefined;
          return (
            <li key={mark.id}>
              <button
                type="button"
                aria-label={wordsOf(mark.asked).slice(0, 200)}
                aria-current={i === at ? 'true' : undefined}
                // One stop on the way to the message box; the arrow keys go through them.
                tabIndex={i === (over ?? Math.max(at, 0)) ? 0 : -1}
                data-near={over === null ? undefined : Math.min(3, Math.abs(i - over))}
                data-made={mark.made ? '' : undefined}
                onPointerEnter={() => pointAt(i)}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) pointAt(i);
                }}
                onClick={() => {
                  setIsThere(true);
                  onGo(mark.id);
                }}
              >
                {Icon ? <Icon size={14} /> : <span className="chat-mark-line" />}
              </button>
            </li>
          );
        })}
      </ol>
      {shown ? <MarkCard mark={shown} /> : null}
    </nav>
  );
}

function MarkCard({ mark: { asked, reply, made } }: { mark: Mark }) {
  return (
    <div aria-hidden className="chat-mark-card fairuz-sheet">
      <p dir="auto" className="line-clamp-2 font-medium text-stone-950">
        <MathLabel text={wordsOf(asked).slice(0, 300)} />
      </p>
      {reply && messageText(reply) ? (
        <p dir="auto" className="mt-1 line-clamp-3 text-stone-600">
          <MathLabel text={beginningOf(messageText(reply))} />
        </p>
      ) : null}
      {made ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-tint-words">
          <made.icon size={13} className="shrink-0 text-indigo-600" />
          <span className="min-w-0 flex-1">
            <bdi className="fairuz-title-line">{made.title}</bdi>
          </span>
        </p>
      ) : null}
    </div>
  );
}

const LONGEST = 280;

/** How a reply begins, cut between two words outside its formulas. */
export function beginningOf(reply: string): string {
  // A formula on lines of its own would not fit.
  const oneLine = markdownParts(linksAsWords(reply))
    .map((part) => {
      if (part.kind === 'text') return part.raw;
      return part.kind === 'formula' && part.isDisplay ? ' ' : part.raw.replace(/\s+/g, ' ');
    })
    .join('')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (oneLine.length <= LONGEST) return oneLine;
  /** As long as the beginning, with nothing in its formulas to cut at. */
  let solid = '';
  let codeEnd = '';
  for (const { kind, raw } of markdownParts(oneLine)) {
    if (solid.length + raw.length <= LONGEST) {
      solid += kind === 'formula' ? '$'.repeat(raw.length) : raw;
      continue;
    }
    if (kind !== 'formula') {
      const from = solid.length;
      solid = (solid + raw).slice(0, LONGEST).replace(/\s\S*$/, '');
      // Half of a code is still code, and may end in a backtick of its own.
      if (kind === 'code' && solid.length > from) codeEnd = ` ${/^`*/.exec(raw)![0]}`;
    }
    break;
  }
  // Nor inside the brackets of a page, `[p. 63]`.
  return oneLine.slice(0, solid.replace(/\[p\.$/i, '').length).trimEnd() + codeEnd;
}
