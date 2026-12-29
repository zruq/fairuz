import { ph, plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { QuizMark, Resource } from '@fairuz/contracts';
import type { Standing } from 'fairuz/next';
import { MENTION_KIND_LABELS, workLabel } from '../../lib/labels.ts';
import { usePageNames } from '../../lib/page-names.ts';
import { useAgo } from '../../lib/use-ago.ts';
import { useNow } from '../../lib/use-now.ts';
import { useToday } from '../../lib/day-format.ts';
import { artifactIcon } from '../primitive-icons.ts';
import { ChatIcon, HighlightIcon, NoteIcon, SideChatIcon } from '../ui/icons.tsx';
import type { Thing } from './things.ts';

export function ThingIcon({ thing, size = 14 }: { thing: Thing; size?: number }) {
  const Icon = iconOf(thing);
  return <Icon size={size} />;
}

function iconOf(thing: Thing) {
  switch (thing.kind) {
    case 'highlight':
      return HighlightIcon;
    case 'chat':
      return thing.thread.parentMessageId ? SideChatIcon : ChatIcon;
    case 'note':
      return NoteIcon;
    case 'item':
      return thing.is.icon;
    default:
      return artifactIcon(thing.artifact);
  }
}

/** “p. 187”. */
export function usePageText(): (fileId: string, page: number) => string {
  const { t } = useLingui();
  const pages = usePageNames();
  return (fileId, page) =>
    t({
      message: `p. ${ph({ page: pages.name(fileId, page) })}`,
      comment: 'Short page reference on a citation button',
    });
}

/** “Page 187 of 412”, for where they are in a file. */
export function usePageOfFile(): (
  file: Pick<Resource, 'id' | 'pageCount'>,
  page: number,
) => string {
  const { t } = useLingui();
  const pages = usePageNames();
  return ({ id, pageCount }, page) =>
    pageCount
      ? t({
          message: `Page ${ph({ page: pages.short(id, page) })} of ${ph({ total: pageCount })}`,
          comment: 'Where somebody is in a file, e.g. “Page 187 of 412”',
        })
      : t`Page ${ph({ page: pages.name(id, page) })}`;
}

export function useWhen(): (at: string) => string {
  const ago = useAgo();
  const seen = { now: useNow(), today: useToday() };
  return (at) => ago(at, seen);
}

/** Where it is, or how far along: what stands at the end of its line. */
export function useShortFact(): (thing: Thing) => string | null {
  const { t } = useLingui();
  const pageText = usePageText();
  return (thing) => {
    if (thing.kind === 'chat' && thing.reading && thing.reading.stage !== 'done') {
      const { at, parts } = thing.reading;
      return t({
        message: `${ph({ part: at + 1 })} of ${ph({ total: parts.length })}`,
        comment:
          'At the end of the row of a chat in which a chapter is read together: the part they are at, e.g. “3 of 5”',
      });
    }
    return thing.fileId && thing.page ? pageText(thing.fileId, thing.page) : null;
  };
}

/** What it is: “Quiz”, “Chat”, “Whiteboard”. */
export function useNameOfType(): (thing: Thing) => string {
  const { t } = useLingui();
  return (thing) => {
    switch (thing.kind) {
      case 'item':
        return t(thing.is.name);
      case 'quiz':
      case 'mistake':
        return t(workLabel(thing.artifact));
      case 'chat':
      case 'note':
        return t(MENTION_KIND_LABELS[thing.kind]);
      case 'highlight':
        return t({ message: 'Highlight', context: 'noun' });
    }
  };
}

/** How a study aid stands, or else what it is. */
export function useStanding(): (thing: Thing) => string {
  const { t } = useLingui();
  const nameOfType = useNameOfType();
  return (thing) => {
    switch (thing.kind) {
      case 'quiz': {
        const { marks, isSubmitted, questions: total } = thing;
        if (!marks) {
          return t({ message: plural(total, { one: '# question', other: '# questions' }) });
        }
        if (isSubmitted) {
          const right = marks.filter((mark) => mark === 'right').length;
          return t({
            message: `${ph({ right })} of ${ph({ total })} right`,
            comment: 'How a quiz went, e.g. “9 of 12 right”',
          });
        }
        const left = marks.filter((mark) => mark === 'open').length;
        return t({
          message: plural(left, { one: '# question left', other: '# questions left' }),
          comment: 'Of a quiz that was begun',
        });
      }
      case 'item':
        // “Topics 2 of 7 solid”, as on Projects Home.
        return thing.standing ? `${thing.standing.of} ${thing.standing.text}` : nameOfType(thing);
      default:
        return nameOfType(thing);
    }
  };
}

/** One mark for each question of a quiz, as it stands. */
export function Marks({ marks }: { marks: readonly QuizMark[] }) {
  return (
    <span aria-hidden className="ov-marks">
      {marks.map((mark, i) => (
        <i key={i} data-mark={mark} />
      ))}
    </span>
  );
}

/** Of more there is nothing to see in the width of a tile. */
const MOST_MARKS = 20;
const FILLS = ['full', 'some', 'none'] as const;

/**
 * One mark for each thing that somebody can know, such as the topics of a plan: those known best come
 * first. Many of them become one bar, so that they always stay on a line.
 */
export function StandingMarks({ dots = [] }: { dots?: Standing['dots'] }) {
  if (dots.length === 0) return null;
  const byFill = FILLS.map((fill) => ({ fill, of: dots.filter((dot) => dot.fill === fill) }));
  return (
    <span aria-hidden className="ov-marks" data-many={dots.length > MOST_MARKS || undefined}>
      {byFill.flatMap(({ fill, of }) =>
        dots.length > MOST_MARKS
          ? of.length > 0
            ? [<i key={fill} data-fill={fill} style={{ flexGrow: of.length }} />]
            : []
          : of.map((_, i) => <i key={`${fill}${i}`} data-fill={fill} />),
      )}
    </span>
  );
}
